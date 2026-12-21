import type { DecodeRecord, ProbeRecord } from '@litz-sim/litz';
import type { EditorLinkStatus } from '../editorLink.ts';
import type { SimStateDelta, SimStatePayload } from './types.ts';
import { loadPartCache } from '../cache.ts';
import { analyzeCircuitHealth } from '../health.ts';
import { listPartPackageSummaries } from '../partPackages.ts';
import {
	boardManager,
	buildNamedControls,
	buildProbeCandidates,
	buildStorageParts,
	captureDisplayFrame,
	engineState,
	flushPendingAudioBase64,
	readDebugSnapshot,
} from './state.ts';
import { TOPIC_SIM_STATE } from './types.ts';

export function publishState(
	status: string,
	error = false,
	serialChunk?: string,
	serialBoardId?: string,
	serialChunks?: Record<string, string>,
	cliStatus: EditorLinkStatus = { state: 'disconnected', url: '' },
): void {
	const mappedList = engineState.currentMapping?.mapped ?? [];
	const ledsMeta = mappedList.filter(m => m.litzType === 'litz-led');
	const buttonsMeta = mappedList.filter(m => m.litzType === 'litz-pushbutton');
	const potsMeta = mappedList.filter(m => m.litzType === 'litz-potentiometer');

	const leds = ledsMeta.map((l) => {
		const part = engineState.session?.part(l.litzId) as { state?: string } | null;
		return { id: l.litzId, designator: l.designator, on: part?.state === 'on' };
	});

	const scope = engineState.session
		? engineState.session.scope()
		: { ms: 0, probes: [] as ProbeRecord[], decodes: [] as DecodeRecord[] };

	// Avoid running heavy fidelityOp() DC solver on every 33ms hot loop tick while running;
	// compute it on first tick, when paused, or when explicitly triggered via run-health.
	if (engineState.session && (!engineState.running || !engineState.lastHealthReport)) {
		if (!engineState.running || Date.now() - engineState.lastHealthAt > 2000) {
			engineState.lastHealthAt = Date.now();
			engineState.lastHealthReport = analyzeCircuitHealth(engineState.session, engineState.currentMapping, scope.probes);
		}
	}

	const boards = engineState.session
		? engineState.session.boards().map(b => ({ index: b.index, id: b.id, name: b.name }))
		: [];

	const audioChunkBase64 = flushPendingAudioBase64();

	const payload: SimStatePayload = {
		status,
		error,
		running: engineState.running,
		profilerEnabled: engineState.profilerEnabled,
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
		mapped: mappedList,
		unmapped: engineState.currentMapping?.unmapped ?? [],
		customParts: Object.values(loadPartCache()).sort((a, b) => b.updatedAt - a.updatedAt),
		partPackages: listPartPackageSummaries(),
		health: engineState.lastHealthReport,
		debug: engineState.running
			? {
					available: false,
					boardId: engineState.debugBoardId,
					pc: null,
					registers: [],
					disassembly: '',
					breakpoints: [],
					memoryAddr: engineState.debugMemoryAddr,
					memoryHex: '',
					stopWord: engineState.lastDebugStop,
				}
			: readDebugSnapshot(),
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
		cliStatus,
		...(engineState.lastCliUrl ? { lastCliUrl: engineState.lastCliUrl } : {}),
		...(engineState.cachedCliProjects ? { cliProjects: engineState.cachedCliProjects } : {}),
		serialChunk,
		...(serialChunks ? { serialChunks } : {}),
		serialBoardId,
	};
	eda.sys_MessageBus.publish(TOPIC_SIM_STATE, payload);
}

export function publishStateDelta(
	status: string,
	serialChunk?: string,
	serialBoardId?: string,
	serialChunks?: Record<string, string>,
): void {
	const session = engineState.session;
	const scope = session ? session.scope() : { ms: 0, probes: [] as ProbeRecord[], decodes: [] as DecodeRecord[] };
	const mappedList = engineState.currentMapping?.mapped ?? [];
	const leds = mappedList
		.filter(m => m.litzType === 'litz-led')
		.map((l) => {
			const part = session?.part(l.litzId) as { state?: string } | null;
			return { id: l.litzId, designator: l.designator, on: part?.state === 'on' };
		});
	const audioChunkBase64 = flushPendingAudioBase64();
	const delta: SimStateDelta = {
		delta: true,
		status,
		running: engineState.running,
		profilerEnabled: engineState.profilerEnabled,
		error: false,
		ms: scope.ms,
		chipName: session ? session.chip().name : 'Litz',
		stopWord: session ? session.stop : 'idle',
		fault: session ? session.fault : null,
		heap: session ? session.heap() : null,
		leds,
		probes: scope.probes,
		decodes: scope.decodes,
		displayFrame: captureDisplayFrame(),
		audioActive: engineState.audioActive,
		audioSampleRate: engineState.audioSampleRate,
		audioChannels: engineState.audioChannels,
		...(audioChunkBase64 ? { audioChunkBase64 } : {}),
		...(serialChunk ? { serialChunk } : {}),
		...(serialChunks ? { serialChunks } : {}),
		...(serialBoardId ? { serialBoardId } : {}),
	};
	eda.sys_MessageBus.publish(TOPIC_SIM_STATE, delta);
}
