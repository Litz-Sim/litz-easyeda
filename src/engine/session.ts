import type { DecodeRecord, ProbeRecord } from '@litz-sim/litz';
import type { FirmwareImageKind } from '../boardManager.ts';
import type { HealthReport } from '../health.ts';
import type { SimStatePayload } from './types.ts';
import { loadPartCache } from '../cache.ts';
import { EditorLinkClient } from '../editorLink.ts';
import { analyzeCircuitHealth } from '../health.ts';
import { mapSchematicToLitz } from '../mapper.ts';
import { dispatchMcpTool } from '../mcpBridge.ts';
import { collectPackageManifests, collectPackageSpiceMap, listPartPackageSummaries } from '../partPackages.ts';
import { afterStaging, rawPaste, storageBootstrap } from '../python.ts';
import { extractActiveSchematic } from '../schematic.ts';
import { bindVendorModelsToSession } from '../spice.ts';
import { highlightVoltageHotspots } from '../writeback.ts';
import { buildEffectiveDiagram, selectAutoSolverMode } from './schematicSync.ts';
import {
	boardManager,
	buildNamedControls,
	buildProbeCandidates,
	buildStorageParts,
	captureDisplayFrame,
	drainAudioIfActive,
	emitLog,
	engineState,
	ensureLitz,
	flushPendingAudioBase64,
	hydrateStudioPrefsOnce,
	readDebugSnapshot,
	readExtBytesCached,
	stopLoop,
} from './state.ts';
import { TOPIC_SIM_STATE } from './types.ts';

function filterBoardOutput(boardId: string, chunk: string): string {
	const plan = engineState.pythonPlans.get(boardId);
	if (!plan || !plan.quiet)
		return chunk;
	const simMs = engineState.session?.ms ?? 0;
	if (simMs > plan.quietUntil && plan.quietUntil > 0) {
		plan.quiet = false;
		return chunk;
	}
	plan.quietText = (plan.quietText + chunk).slice(-1000);
	const after = afterStaging(plan.quietText);
	if (after === null)
		return '';
	plan.quiet = false;
	plan.quietText = '';
	return after;
}

function advancePython(boardId: string, chunk: string): void {
	const plan = engineState.pythonPlans.get(boardId);
	if (!plan || !engineState.session || plan.phase === 'done' || plan.phase === 'error')
		return;
	plan.console = (plan.console + chunk).slice(-800);
	if (plan.phase === 'wait') {
		if (plan.console.includes('>>>')) {
			plan.phase = 'paste';
			plan.console = '';
			plan.quiet = true;
		}
		else {
			const now = Date.now();
			if (plan.runtime === 'circuitpython' && now - plan.lastNudge > 400) {
				engineState.session.serial.writeBoard(boardId, '\x03');
				plan.lastNudge = now;
			}
			if ((engineState.session.ms ?? 0) - plan.startedMs > 15_000) {
				plan.phase = 'error';
				emitLog(`${boardId}: 等待 Python REPL 提示符超时`);
			}
			return;
		}
	}
	const now = Date.now();
	if (now - plan.lastSend < 16)
		return;
	plan.lastSend = now;
	const next = plan.payload.slice(plan.offset, plan.offset + 16).join('');
	if (next) {
		engineState.session.serial.writeBoard(boardId, next);
		plan.offset += 16;
	}
	if (plan.offset >= plan.payload.length) {
		plan.phase = 'done';
		plan.quietUntil = (engineState.session.ms ?? 0) + 1500;
		emitLog(`${boardId}: 已自动写入并启动 ${plan.entry}`);
	}
}

export function drainSerialChannels(): { merged: string; byBoard: Record<string, string>; hasByBoard: boolean } {
	if (!engineState.session)
		return { merged: '', byBoard: {}, hasByBoard: false };
	const boards = engineState.session.boards();
	if (boards.length <= 1) {
		const singleId = boards[0]?.id ?? 'esp';
		const raw = boards.length === 1 ? engineState.session.serial.takeBoard(singleId) : engineState.session.serial.take();
		advancePython(singleId, raw);
		// eslint-disable-next-line no-control-regex
		const visible = filterBoardOutput(singleId, raw).replace(/[\x00-\x08\v\f\x0E-\x1A\x1C-\x1F]/g, '');
		return {
			merged: visible,
			byBoard: visible ? { [singleId]: visible } : {},
			hasByBoard: Boolean(visible),
		};
	}
	let merged = '';
	const byBoard: Record<string, string> = {};
	let hasByBoard = false;
	for (const b of boards) {
		const chunk = engineState.session.serial.takeBoard(b.id);
		advancePython(b.id, chunk);
		// eslint-disable-next-line no-control-regex
		const visible = filterBoardOutput(b.id, chunk).replace(/[\x00-\x08\v\f\x0E-\x1A\x1C-\x1F]/g, '');
		if (!visible)
			continue;
		byBoard[b.id] = visible;
		hasByBoard = true;
		const prefixed = visible
			.split('\n')
			.map(line => (line ? `[${b.id}] ${line}` : ''))
			.join('\n');
		merged += prefixed;
	}
	return { merged, byBoard, hasByBoard };
}

export const editorLink = new EditorLinkClient({
	onStatus: (cliStatus) => {
		emitLog(`CLI bridge: ${cliStatus.state}${cliStatus.project ? ` (${cliStatus.project})` : ''}`);
		publishState(engineState.session ? `${engineState.session.chip().name} · ${Math.round(engineState.session.ms)} ms` : '就绪');
	},
	onLog: (chunk) => {
		emitLog(`[CLI] ${chunk.trimEnd()}`);
	},
	onArtifact: (artifact) => {
		if (artifact.bytes) {
			const target = boardManager.setFirmware(artifact.board, 'app', artifact.name, artifact.bytes);
			engineState.firmwareName = boardManager.getSummaries().map(s => `${s.boardId}:${s.appName || '-'}`).join(' + ');
			emitLog(`CLI pushed firmware -> ${target ?? 'default'}: ${artifact.name} (${artifact.bytes.byteLength} B)`);
			void startOrRestartSession();
		}
	},
	onMcpRequest: async (_id, method, params) => {
		return dispatchMcpTool(method, params, {
			getSchematicSnapshot: async () => {
				engineState.currentSnapshot = await extractActiveSchematic();
				return engineState.currentSnapshot;
			},
			getCurrentMapping: () => engineState.currentMapping,
			syncSchematic: async () => {
				await syncFromActiveSchematic();
				return engineState.currentMapping;
			},
			pushFirmware: async (name, bytes, boardId) => {
				boardManager.setFirmware(boardId, 'app', name, bytes);
				engineState.firmwareName = boardManager.getSummaries().map(s => `${s.boardId}:${s.appName || '-'}`).join(' + ');
				await startOrRestartSession();
			},
			runSimulation: async (opts) => {
				if (opts.analog !== undefined)
					engineState.analog = opts.analog;
				if (opts.reset || !engineState.session)
					await startOrRestartSession();
				if (engineState.session && opts.steps && opts.steps > 0)
					engineState.session.run(opts.steps);
				else if (engineState.session && opts.durationMs && opts.durationMs > 0)
					engineState.session.advance(opts.durationMs);
				const serial = drainSerialChannels();
				publishState(
					engineState.session ? `${engineState.session.chip().name} · ${Math.round(engineState.session.ms)} ms` : '就绪',
					false,
					serial.merged || undefined,
					undefined,
					serial.hasByBoard ? serial.byBoard : undefined,
				);
				return { ms: engineState.session?.ms ?? 0, running: engineState.running, serial: serial.merged };
			},
			probeSignals: async (points) => {
				for (const pt of points) {
					if (!engineState.probes.some(p => p.point === pt)) {
						engineState.probes.push({ name: pt, point: pt });
						try {
							engineState.session?.probe.add(pt, pt);
						}
						catch {
							// ignore
						}
					}
				}
				const scope = engineState.session?.scope() ?? { ms: 0, probes: [] };
				return { ms: scope.ms, probes: scope.probes };
			},
			decodeBus: async (specs) => {
				for (const spec of specs) {
					if (!engineState.decoderSpecs.includes(spec)) {
						engineState.decoderSpecs.push(spec);
						try {
							engineState.session?.decode.add(spec);
						}
						catch {
							// ignore
						}
					}
				}
				const scope = engineState.session?.scope() ?? { decodes: [] };
				return { decodes: scope.decodes };
			},
			getHealthReport: () => {
				if (!engineState.session)
					return null;
				const scope = engineState.session.scope();
				engineState.lastHealthReport = analyzeCircuitHealth(engineState.session, engineState.currentMapping, scope.probes);
				return engineState.lastHealthReport;
			},
		});
	},
});

export function publishState(
	status: string,
	error = false,
	serialChunk?: string,
	serialBoardId?: string,
	serialChunks?: Record<string, string>,
): void {
	const ledsMeta = engineState.currentMapping?.mapped.filter(m => m.litzType === 'litz-led') ?? [];
	const buttonsMeta = engineState.currentMapping?.mapped.filter(m => m.litzType === 'litz-pushbutton') ?? [];
	const potsMeta = engineState.currentMapping?.mapped.filter(m => m.litzType === 'litz-potentiometer') ?? [];

	const leds = ledsMeta.map((l) => {
		const part = engineState.session?.part(l.litzId) as { state?: string } | null;
		return { id: l.litzId, designator: l.designator, on: part?.state === 'on' };
	});

	const scope = engineState.session
		? engineState.session.scope()
		: { ms: 0, probes: [] as ProbeRecord[], decodes: [] as DecodeRecord[] };

	if (engineState.session && Date.now() - engineState.lastHealthAt > 1200) {
		engineState.lastHealthAt = Date.now();
		engineState.lastHealthReport = analyzeCircuitHealth(engineState.session, engineState.currentMapping, scope.probes);
	}

	const boards = engineState.session
		? engineState.session.boards().map(b => ({ index: b.index, id: b.id, name: b.name }))
		: [];

	const audioChunkBase64 = flushPendingAudioBase64();

	const payload: SimStatePayload = {
		status,
		error,
		running: engineState.running,
		analog: engineState.analog,
		solverMode: engineState.solverMode,
		parasiticsEnabled: engineState.parasiticsEnabled,
		injectedParasitics: engineState.currentInjectedParasitics,
		speedMultiplier: engineState.speedMultiplier,
		firmwareName: engineState.firmwareName || undefined,
		ms: scope.ms,
		chipName: engineState.session ? engineState.session.chip().name : 'Litz',
		stopWord: engineState.session ? engineState.session.stop : 'idle',
		fault: engineState.session ? engineState.session.fault : null,
		heap: engineState.session ? engineState.session.heap() : null,
		boards,
		boardSlots: boardManager.getSummaries(),
		selectedBoardId: boardManager.getSelectedBoardId(),
		leds,
		buttons: buttonsMeta.map(b => ({ id: b.litzId, designator: b.designator })),
		pots: potsMeta.map(p => ({ id: p.litzId, designator: p.designator, value: engineState.potValues.get(p.litzId) ?? 500 })),
		namedControls: buildNamedControls(),
		probes: scope.probes,
		probeCandidates: buildProbeCandidates(),
		decodes: scope.decodes,
		mapped: engineState.currentMapping?.mapped ?? [],
		unmapped: engineState.currentMapping?.unmapped ?? [],
		customParts: Object.values(loadPartCache()).sort((a, b) => b.updatedAt - a.updatedAt),
		partPackages: listPartPackageSummaries(),
		health: engineState.lastHealthReport,
		debug: readDebugSnapshot(),
		...(engineState.cachedSpiceDeck ? { spiceDeck: engineState.cachedSpiceDeck } : {}),
		...(engineState.cachedAcSweep ? { acSweep: engineState.cachedAcSweep } : {}),
		...(engineState.cachedParametricAc ? { parametricAc: engineState.cachedParametricAc } : {}),
		...(engineState.cachedDcOp ? { dcOp: engineState.cachedDcOp } : {}),
		...(engineState.cachedScopeFft ? { scopeFft: engineState.cachedScopeFft } : {}),
		...(engineState.cachedScopeMath ? { scopeMath: engineState.cachedScopeMath } : {}),
		...(engineState.cachedMonteCarlo ? { monteCarlo: engineState.cachedMonteCarlo } : {}),
		storageParts: buildStorageParts(),
		displayFrame: captureDisplayFrame(),
		hasTouch: engineState.hasTouchPanel,
		audioActive: engineState.audioActive,
		audioSampleRate: engineState.audioSampleRate,
		audioChannels: engineState.audioChannels,
		...(audioChunkBase64 ? { audioChunkBase64 } : {}),
		cliStatus: editorLink.getStatus(),
		...(engineState.lastCliUrl ? { lastCliUrl: engineState.lastCliUrl } : {}),
		...(engineState.cachedCliProjects ? { cliProjects: engineState.cachedCliProjects } : {}),
		serialChunk,
		...(serialChunks ? { serialChunks } : {}),
		serialBoardId,
	};
	eda.sys_MessageBus.publish(TOPIC_SIM_STATE, payload);
}

export function startLoop(): void {
	stopLoop();
	engineState.lastTick = Date.now();
	engineState.tickTimer = setInterval(() => {
		if (!engineState.session || !engineState.running)
			return;
		const now = Date.now();
		const wallElapsed = Math.min(Math.max(now - engineState.lastTick, 1), 40);
		engineState.lastTick = now;
		const simElapsed = engineState.speedMultiplier >= 100
			? 40
			: Math.max(0.02, wallElapsed * engineState.speedMultiplier);
		try {
			engineState.session.advance(simElapsed);
			drainAudioIfActive();
			const serialNow = drainSerialChannels();
			if (engineState.session.stop === 'breakpoint') {
				engineState.running = false;
				stopLoop();
			}
			publishState(
				`${engineState.session.chip().name} · ${engineState.session.ms.toFixed(1)} ms`,
				false,
				serialNow.merged || undefined,
				undefined,
				serialNow.hasByBoard ? serialNow.byBoard : undefined,
			);
		}
		catch (err) {
			engineState.running = false;
			stopLoop();
			const msg = err instanceof Error ? err.message : String(err);
			emitLog(`advance error: ${msg}`);
			publishState(msg, true);
		}
	}, 33);
}

export async function startOrRestartSession(): Promise<void> {
	hydrateStudioPrefsOnce();
	const engine = await ensureLitz();
	if (!engineState.currentDiagram)
		return;

	const images = await boardManager.buildSessionImagesAsync(engine, readExtBytesCached);
	if (images.asmErrors.length > 0) {
		engineState.running = false;
		stopLoop();
		const msg = `汇编错误: ${images.asmErrors.join('; ')}`;
		emitLog(msg);
		publishState(msg, true);
		return;
	}

	const boardCount = boardManager.getSummaries().length;
	if (boardCount > 0 && images.missingBoards.length > 0) {
		engineState.running = false;
		stopLoop();
		publishState(`请为以下板卡导入固件: ${images.missingBoards.join(', ')}`);
		return;
	}

	try {
		stopLoop();
		engineState.session?.close();
		engineState.pythonPlans.clear();
		engineState.lastDisplayVersion = -1;
		engineState.hasTouchPanel = false;
		engineState.audioPcmChunks = [];
		engineState.pendingLiveAudioChunks = [];
		engineState.lastHealthReport = null;
		engineState.cachedSpiceDeck = '';
		engineState.cachedAcSweep = null;
		engineState.cachedParametricAc = null;
		engineState.cachedDcOp = null;

		const effectiveDiagram = await buildEffectiveDiagram();
		const manifests = collectPackageManifests();
		const storage: Record<string, Array<{ path: string; data: Uint8Array }>> = {};
		for (const [partId, files] of engineState.stagedStorageFiles.entries()) {
			if (files.length > 0) {
				storage[partId] = files.map(f => ({ path: f.path, data: f.bytes }));
			}
		}

		engineState.session = engine.createSession({
			diagram: effectiveDiagram,
			...(manifests.length > 0 ? { manifests: manifests as unknown as string[] } : {}),
			...(Object.keys(storage).length > 0 ? { storage } : {}),
			...(images.boardImages
				? { boardImages: images.boardImages }
				: images.app
					? {
							app: images.app,
							rom: images.rom ?? null,
							boot: images.boot ?? null,
							ptable: images.ptable ?? null,
							mac: images.mac ?? null,
							flashSize: images.flashSize ?? null,
						}
					: {}),
			analog: engineState.analog,
		});

		for (const pb of images.pythonBoards) {
			const bootstrap = storageBootstrap(pb.runtime, pb.files, pb.entry);
			engineState.pythonPlans.set(pb.boardId, {
				runtime: pb.runtime,
				entry: pb.entry,
				payload: Array.from(rawPaste(pb.runtime, bootstrap, pb.chipType, pb.entry)),
				phase: 'wait',
				offset: 0,
				startedMs: 0,
				lastNudge: 0,
				lastSend: 0,
				console: '',
				quiet: false,
				quietText: '',
				quietUntil: 0,
			});
		}

		const bootedBoards = engineState.session.boards();
		if (!engineState.debugBoardId || !bootedBoards.some(b => b.id === engineState.debugBoardId)) {
			engineState.debugBoardId = bootedBoards[0]?.id ?? '';
		}
		for (const b of bootedBoards) {
			const bps = engineState.boardBreakpoints.get(b.id);
			if (bps?.length && engineState.session.debug.available(b.id)) {
				engineState.session.debug.setBreakpoints(b.id, bps);
			}
		}

		const pkgSpiceMap = collectPackageSpiceMap();
		const extraTargets = (engineState.currentMapping?.mapped ?? [])
			.filter(m => pkgSpiceMap[m.litzType] && !engineState.currentMapping?.vendorTargets.some(v => v.litzId === m.litzId))
			.map(m => ({ litzId: m.litzId, binding: pkgSpiceMap[m.litzType] }));
		const allVendorTargets = [...(engineState.currentMapping?.vendorTargets ?? []), ...extraTargets];
		if (allVendorTargets.length) {
			const res = bindVendorModelsToSession(engineState.session, allVendorTargets);
			if (res.bound.length)
				emitLog(`bound vendor SPICE: ${res.bound.join(', ')}`);
			if (res.errors.length)
				emitLog(`vendor SPICE errors: ${res.errors.join('; ')}`);
		}

		for (const [key, val] of engineState.namedControlValues.entries()) {
			const idx = key.lastIndexOf(':');
			if (idx > 0) {
				const partId = key.slice(0, idx);
				const ctrl = key.slice(idx + 1);
				try {
					engineState.session.setNamedControl(partId, ctrl, val);
				}
				catch {
					// ignore if unsupported by part
				}
			}
		}

		for (const p of engineState.probes) {
			try {
				engineState.session.probe.add(p.name, p.point);
			}
			catch {
				// Ignore unresolvable probe point
			}
		}
		for (const spec of engineState.decoderSpecs) {
			try {
				engineState.session.decode.add(spec);
			}
			catch {
				// Ignore unresolvable decoder
			}
		}

		engineState.hasTouchPanel = Boolean(engineState.session.display());

		if (engineState.audioActive) {
			try {
				engineState.session.startAudioCapture();
				engineState.audioSampleRate = engineState.session.audioRate();
				engineState.audioChannels = engineState.session.audioChannels();
			}
			catch {
				engineState.audioActive = false;
			}
		}

		engineState.session.trace.start();
		engineState.running = true;
		startLoop();
		const serialNow = drainSerialChannels();
		publishState(
			`${engineState.session.chip().name} · ${Math.round(engineState.session.ms)} ms`,
			false,
			serialNow.merged || undefined,
			undefined,
			serialNow.hasByBoard ? serialNow.byBoard : undefined,
		);
		emitLog(`session started: ${bootedBoards.map(b => `${b.id}(${b.name})`).join(' + ') || engineState.session.chip().name}`);
	}
	catch (err) {
		engineState.running = false;
		stopLoop();
		const msg = err instanceof Error ? err.message : String(err);
		emitLog(`createSession error: ${msg}`);
		publishState(msg, true);
	}
}

export async function syncFromActiveSchematic(loadAllPages = false): Promise<void> {
	try {
		const snapshot = await extractActiveSchematic({ loadAllPages });
		engineState.currentSnapshot = snapshot;
		const mapped = mapSchematicToLitz(snapshot);
		if (mapped.mapped.length === 0) {
			emitLog('schematic has 0 mapped parts, keeping current/demo circuit');
			return;
		}
		engineState.currentMapping = mapped;
		engineState.currentDiagram = mapped.diagramJson;
		boardManager.syncBoards(mapped.mapped.filter(m => m.kind === 'mcu'));
		engineState.probes = mapped.defaultProbes;
		selectAutoSolverMode(mapped, mapped.diagramJson);
		emitLog(`schematic synced: ${mapped.mapped.length} mapped, ${mapped.unmapped.length} unmapped, ${mapped.boardIds.length} boards, solver=${engineState.solverMode}`);
		await startOrRestartSession();
	}
	catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		emitLog(`schematic sync skipped: ${msg}`);
	}
}

export function setHostFirmware(name: string, bytes: Uint8Array, boardId?: string, kind: FirmwareImageKind = 'app'): void {
	const target = boardManager.setFirmware(boardId, kind, name, bytes);
	engineState.firmwareName = boardManager.getSummaries().map(s => `${s.boardId}:${s.appName || '-'}`).join(' + ') || name;
	emitLog(`firmware loaded -> ${target ?? 'default'} (${kind}): ${name} (${bytes.byteLength} B)`);
	void startOrRestartSession();
}

export function runHealthCheckOnCanvas(): HealthReport | null {
	if (!engineState.session)
		return null;
	const scope = engineState.session.scope();
	const report = analyzeCircuitHealth(engineState.session, engineState.currentMapping, scope.probes);
	engineState.lastHealthReport = report;
	const markers = report.diagnostics
		.filter(d => typeof d.x === 'number' && typeof d.y === 'number')
		.map(d => ({
			x: d.x!,
			y: d.y!,
			severity: d.severity === 'error' ? 'error' as const : 'warn' as const,
		}));
	if (markers.length > 0) {
		void highlightVoltageHotspots(markers);
	}
	publishState(`${engineState.session.chip().name} · ${Math.round(engineState.session.ms)} ms`);
	return report;
}

export function connectCliBridge(attachInput: string, fallbackToken = ''): void {
	editorLink.connect(attachInput, fallbackToken);
}
