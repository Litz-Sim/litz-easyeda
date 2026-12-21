import type { FirmwareImageKind } from '../boardManager.ts';
import type { HealthReport } from '../health.ts';
import { EditorLinkClient } from '../editorLink.ts';
import { analyzeCircuitHealth } from '../health.ts';
import { mapSchematicToLitz } from '../mapper.ts';
import { dispatchMcpTool } from '../mcpBridge.ts';
import { collectPackageManifests, collectPackageSpiceMap } from '../partPackages.ts';
import { rawPaste, storageBootstrap } from '../python.ts';
import { extractActiveSchematic } from '../schematic.ts';
import { bindVendorModelsToSession } from '../spice.ts';
import { highlightVoltageHotspots } from '../writeback.ts';
import { drainSerialChannels } from './pythonRunner.ts';
import { buildEffectiveDiagram, selectAutoSolverMode } from './schematicSync.ts';
import {
	boardManager,
	drainAudioIfActive,
	emitLog,
	engineState,
	ensureLitz,
	hydrateStudioPrefsOnce,
	readExtBytesCached,
	stopLoop,
} from './state.ts';
import { publishStateDelta, publishState as publishStateWithCli } from './statePublisher.ts';

export { drainSerialChannels };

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
	publishStateWithCli(status, error, serialChunk, serialBoardId, serialChunks, editorLink.getStatus());
}

let pendingSerialChunk = '';
const pendingSerialChunks: Record<string, string> = {};
let profilerStartedAt = 0;
let profilerTicks = 0;
let profilerSlowTicks = 0;
let profilerQuantumGapTotal = 0;
let profilerBatchGapTotal = 0;
let profilerBatchMsTotal = 0;
let profilerBatches = 0;
let profilerAdvanceTotal = 0;
let profilerSerialTotal = 0;
let profilerPublishTotal = 0;
let profilerMaxAdvance = 0;
let profilerMaxPublish = 0;
let lastProfilerSimStep = 0;
let lastProfilerQuantumAt = 0;
let lastProfilerBatchAt = 0;

function resetProfiler(): void {
	profilerStartedAt = Date.now();
	profilerTicks = 0;
	profilerSlowTicks = 0;
	profilerQuantumGapTotal = 0;
	profilerBatchGapTotal = 0;
	profilerBatchMsTotal = 0;
	profilerBatches = 0;
	profilerAdvanceTotal = 0;
	lastProfilerQuantumAt = performance.now();
	lastProfilerBatchAt = Date.now();
	profilerSerialTotal = 0;
	profilerPublishTotal = 0;
	profilerMaxAdvance = 0;
	profilerMaxPublish = 0;
}

function reportProfilerIfDue(): void {
	if (!engineState.profilerEnabled)
		return;
	const elapsed = Date.now() - profilerStartedAt;
	if (elapsed < 2000)
		return;
	const ticks = Math.max(1, profilerTicks);
	const batches = Math.max(1, profilerBatches);
	emitLog(`[profiler] quantum=${profilerTicks} slow=${profilerSlowTicks} quantumGap=${(profilerQuantumGapTotal / ticks).toFixed(1)}ms batchGap=${(profilerBatchGapTotal / batches).toFixed(1)}ms batchMs=${(profilerBatchMsTotal / batches).toFixed(1)}ms advance=${(profilerAdvanceTotal / ticks).toFixed(2)}ms maxAdvance=${profilerMaxAdvance.toFixed(2)}ms serial=${(profilerSerialTotal / ticks).toFixed(2)}ms publish=${(profilerPublishTotal / ticks).toFixed(2)}ms maxPublish=${profilerMaxPublish.toFixed(2)}ms simStep=${lastProfilerSimStep.toFixed(2)}ms speed=${engineState.speedMultiplier} analog=${engineState.analog} probes=${engineState.probes.length}`);
	resetProfiler();
}

function publishLoopState(status: string, serialNow: ReturnType<typeof drainSerialChannels>): void {
	if (serialNow.merged)
		pendingSerialChunk += serialNow.merged;
	if (serialNow.hasByBoard) {
		for (const [boardId, chunk] of Object.entries(serialNow.byBoard))
			pendingSerialChunks[boardId] = (pendingSerialChunks[boardId] ?? '') + chunk;
	}

	const serialChunk = pendingSerialChunk;
	const serialChunks = Object.keys(pendingSerialChunks).length > 0 ? { ...pendingSerialChunks } : undefined;
	pendingSerialChunk = '';
	for (const boardId of Object.keys(pendingSerialChunks))
		delete pendingSerialChunks[boardId];
	publishStateDelta(status, serialChunk || undefined, undefined, serialChunks);
}

const SIMULATION_QUANTUM_MS = 1;
let loopGeneration = 0;

function yieldToHost(): Promise<void> {
	return new Promise(resolve => setTimeout(resolve, 0));
}

function resetPendingSerial(): void {
	pendingSerialChunk = '';
	for (const boardId of Object.keys(pendingSerialChunks))
		delete pendingSerialChunks[boardId];
}

function runSimulationQuantum(simElapsed: number): boolean {
	if (!engineState.session || !engineState.running)
		return false;

	lastProfilerSimStep = simElapsed;
	try {
		const quantumStarted = performance.now();
		const quantumGap = quantumStarted - lastProfilerQuantumAt;
		const advanceStarted = engineState.profilerEnabled ? performance.now() : 0;
		engineState.session.advance(simElapsed);
		const advanceMs = engineState.profilerEnabled ? performance.now() - advanceStarted : 0;
		const serialStarted = engineState.profilerEnabled ? performance.now() : 0;
		drainAudioIfActive();
		const serialNow = drainSerialChannels();
		const serialMs = engineState.profilerEnabled ? performance.now() - serialStarted : 0;
		if (engineState.session.stop === 'breakpoint')
			engineState.running = false;

		const publishStarted = engineState.profilerEnabled ? performance.now() : 0;
		publishLoopState(
			`${engineState.session.chip().name} · ${engineState.session.ms.toFixed(1)} ms`,
			serialNow,
		);
		if (engineState.profilerEnabled) {
			const publishMs = performance.now() - publishStarted;
			profilerTicks++;
			profilerQuantumGapTotal += quantumGap;
			profilerAdvanceTotal += advanceMs;
			profilerSerialTotal += serialMs;
			profilerPublishTotal += publishMs;
			profilerMaxAdvance = Math.max(profilerMaxAdvance, advanceMs);
			profilerMaxPublish = Math.max(profilerMaxPublish, publishMs);
			lastProfilerQuantumAt = performance.now();
		}
		return true;
	}
	catch (err) {
		engineState.running = false;
		const msg = err instanceof Error ? err.message : String(err);
		emitLog(`advance error: ${msg}`);
		publishState(msg, true);
		return false;
	}
}

async function simulationLoop(generation: number): Promise<void> {
	engineState.lastTick = Date.now();
	resetProfiler();
	try {
		while (true) {
			if (!engineState.running || generation !== loopGeneration)
				break;
			const now = Date.now();
			const wallGap = now - engineState.lastTick;
			engineState.lastTick = now;
			const batchStarted = performance.now();
			const batchGap = now - lastProfilerBatchAt;
			lastProfilerBatchAt = now;
			let remaining = engineState.speedMultiplier >= 100
				? 40
				: Math.max(0.02, Math.min(wallGap, 40) * engineState.speedMultiplier);

			while (remaining > 0) {
				if (!engineState.running || generation !== loopGeneration)
					break;
				const quantum = Math.min(SIMULATION_QUANTUM_MS, remaining);
				if (!runSimulationQuantum(quantum))
					break;
				remaining -= quantum;
				if (remaining > 0)
					await yieldToHost();
			}
			if (engineState.profilerEnabled) {
				profilerBatches++;
				profilerBatchGapTotal += batchGap;
				profilerBatchMsTotal += performance.now() - batchStarted;
				profilerSlowTicks += batchGap > 50 ? 1 : 0;
				reportProfilerIfDue();
			}
			if (engineState.running && generation === loopGeneration)
				await yieldToHost();
		}
	}
	catch (err) {
		engineState.running = false;
		const msg = err instanceof Error ? err.message : String(err);
		emitLog(`simulation loop error: ${msg}`);
		publishState(msg, true);
	}
}

export function startLoop(): void {
	stopLoop();
	resetPendingSerial();
	loopGeneration++;
	void simulationLoop(loopGeneration);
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
