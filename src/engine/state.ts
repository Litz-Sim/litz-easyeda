import type { FidelityAc, Litz, Session, StopWord } from '@litz-sim/litz';
import type { EditorLinkProject } from '../editorLink.ts';
import type { HealthReport } from '../health.ts';
import type { LitzMappingResult } from '../mapper.ts';
import type { InjectedParasiticSummary } from '../parasitics.ts';
import type { EdaSchematicSnapshot } from '../schematic.ts';
import type { MonteCarloReport, ScopeFftReport, ScopeMathReport } from '../wasmAbi.ts';
import type {
	DcOpSummary,
	DebugSnapshot,
	NamedControlItem,
	ParametricSweepResult,
	ProbeCandidate,
	PythonPlan,
	SimDisplayFrame,
	StoragePartInfo,
} from './types.ts';
import { loadLitz } from '@litz-sim/litz';
import { MultiBoardManager } from '../boardManager.ts';
import { loadStudioPrefs, saveStudioPrefs } from '../studioPrefs.ts';
import { decodeBase64Bytes, encodeBase64Bytes } from './exports.ts';
import { TOPIC_SIM_LOG } from './types.ts';

export const boardManager = new MultiBoardManager();

export const engineState = {
	litz: null as Litz | null,
	session: null as Session | null,
	running: false,
	profilerEnabled: false,
	analog: true,
	solverMode: '自动: SPICE/MNA',
	parasiticsEnabled: false,
	speedMultiplier: 1,
	tickTimer: null as ReturnType<typeof setInterval> | null,
	lastTick: 0,

	currentSnapshot: null as EdaSchematicSnapshot | null,
	currentDiagram: '',
	currentMapping: null as LitzMappingResult | null,
	currentInjectedParasitics: [] as InjectedParasiticSummary[],
	firmwareName: '',
	probes: [] as Array<{ name: string; point: string }>,
	decoderSpecs: [] as string[],
	potValues: new Map<string, number>(),
	namedControlValues: new Map<string, number | string>(),
	stagedStorageFiles: new Map<string, Array<{ path: string; bytes: Uint8Array }>>(),
	readbackStorageFiles: new Map<string, Array<{ path: string; size: number; textPreview?: string; base64: string }>>(),
	boardBreakpoints: new Map<string, number[]>(),
	debugBoardId: '',
	debugMemoryAddr: 0x3FC8_0000,
	debugMemoryHex: '',
	lastDebugStop: null as StopWord | 'unsupported' | null,
	cachedSpiceDeck: '',
	cachedAcSweep: null as FidelityAc | null,
	cachedParametricAc: null as ParametricSweepResult | null,
	cachedDcOp: null as DcOpSummary | null,
	cachedScopeFft: null as ScopeFftReport | null,
	cachedScopeMath: null as ScopeMathReport | null,
	cachedMonteCarlo: null as MonteCarloReport | null,
	cachedCliProjects: undefined as EditorLinkProject[] | undefined,
	lastCliUrl: '',
	prefsHydrated: false,

	lastDisplayVersion: -1,
	hasTouchPanel: false,
	audioActive: false,
	audioSampleRate: 48_000,
	audioPcmChunks: [] as Int16Array[],
	pendingLiveAudioChunks: [] as Int16Array[],
	audioChannels: 1,
	lastHealthReport: null as HealthReport | null,
	lastHealthAt: 0,

	pythonPlans: new Map<string, PythonPlan>(),
	extAssetCache: new Map<string, Uint8Array>(),
};

export function emitLog(msg: string): void {
	eda.sys_MessageBus.publish(TOPIC_SIM_LOG, { msg });
}

export function stopLoop(): void {
	if (engineState.tickTimer !== null) {
		clearInterval(engineState.tickTimer);
		engineState.tickTimer = null;
	}
}

export async function readExtBytes(uri: string): Promise<Uint8Array> {
	const file = await eda.sys_FileSystem.getExtensionFile(uri);
	if (!file)
		throw new Error(`找不到扩展文件: ${uri}`);
	return new Uint8Array(await file.arrayBuffer());
}

export async function readExtBytesCached(uri: string): Promise<Uint8Array> {
	const cached = engineState.extAssetCache.get(uri);
	if (cached)
		return cached;
	const bytes = await readExtBytes(uri);
	engineState.extAssetCache.set(uri, bytes);
	return bytes;
}

export async function ensureLitz(): Promise<Litz> {
	if (engineState.litz)
		return engineState.litz;
	emitLog('host: reading iframe/litz_wasm.wasm...');
	const wasmBytes = await readExtBytes('iframe/litz_wasm.wasm');
	emitLog(`host: compiling WASM (${wasmBytes.byteLength} B)...`);
	engineState.litz = await loadLitz({ wasm: wasmBytes });
	emitLog('host: WASM ready');
	return engineState.litz;
}

export function hydrateStudioPrefsOnce(): void {
	if (engineState.prefsHydrated)
		return;
	engineState.prefsHydrated = true;
	const prefs = loadStudioPrefs();
	if (Array.isArray(prefs.probes) && prefs.probes.length > 0 && engineState.probes.length === 0)
		engineState.probes = prefs.probes;
	if (Array.isArray(prefs.decoderSpecs) && prefs.decoderSpecs.length > 0 && engineState.decoderSpecs.length === 0)
		engineState.decoderSpecs = prefs.decoderSpecs;
	if (typeof prefs.speedMultiplier === 'number' && prefs.speedMultiplier > 0)
		engineState.speedMultiplier = prefs.speedMultiplier;
	if (typeof prefs.parasiticsEnabled === 'boolean')
		engineState.parasiticsEnabled = prefs.parasiticsEnabled;
	if (typeof prefs.lastCliUrl === 'string' && prefs.lastCliUrl)
		engineState.lastCliUrl = prefs.lastCliUrl;
	if (prefs.selectedBoardId)
		boardManager.setSelectedBoardId(prefs.selectedBoardId);
	if (prefs.storageFiles && typeof prefs.storageFiles === 'object') {
		for (const [partId, files] of Object.entries(prefs.storageFiles)) {
			if (!Array.isArray(files))
				continue;
			engineState.stagedStorageFiles.set(
				partId,
				files.map(f => ({ path: f.path, bytes: decodeBase64Bytes(f.base64) })),
			);
		}
	}
}

export function persistStoragePrefs(): void {
	const storageFiles: Record<string, Array<{ path: string; base64: string }>> = {};
	for (const [partId, files] of engineState.stagedStorageFiles.entries()) {
		storageFiles[partId] = files.map(f => ({ path: f.path, base64: encodeBase64Bytes(f.bytes) }));
	}
	saveStudioPrefs({ storageFiles });
}

export function captureDisplayFrame(): SimDisplayFrame | undefined {
	if (!engineState.session)
		return undefined;
	const disp = engineState.session.display();
	if (!disp || disp.version === engineState.lastDisplayVersion)
		return undefined;
	engineState.lastDisplayVersion = disp.version;
	return {
		width: disp.width,
		height: disp.height,
		version: disp.version,
		rgbaBase64: encodeBase64Bytes(disp.pixels()),
	};
}

export function drainAudioIfActive(): void {
	if (!engineState.session || !engineState.audioActive)
		return;
	try {
		if (engineState.session.audioSamples() > 0) {
			const pcm = engineState.session.takeAudio();
			if (pcm.length > 0) {
				engineState.audioPcmChunks.push(pcm);
				if (engineState.audioPcmChunks.length > 400)
					engineState.audioPcmChunks.shift();
				engineState.pendingLiveAudioChunks.push(pcm);
				if (engineState.pendingLiveAudioChunks.length > 24)
					engineState.pendingLiveAudioChunks.shift();
			}
		}
	}
	catch {
		// ignore
	}
}

export function flushPendingAudioBase64(): string | undefined {
	if (engineState.pendingLiveAudioChunks.length === 0)
		return undefined;
	const total = engineState.pendingLiveAudioChunks.reduce((acc, c) => acc + c.length, 0);
	const merged = new Int16Array(total);
	let offset = 0;
	for (const c of engineState.pendingLiveAudioChunks) {
		merged.set(c, offset);
		offset += c.length;
	}
	engineState.pendingLiveAudioChunks = [];
	return encodeBase64Bytes(new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength));
}

export function readDebugSnapshot(): DebugSnapshot {
	const activeBoard = engineState.debugBoardId || engineState.session?.boards()[0]?.id || '';
	const bps = engineState.boardBreakpoints.get(activeBoard) ?? [];
	if (!engineState.session || !activeBoard) {
		return {
			available: false,
			boardId: activeBoard,
			pc: null,
			registers: [],
			disassembly: '',
			breakpoints: bps,
			memoryAddr: engineState.debugMemoryAddr,
			memoryHex: '',
			stopWord: null,
		};
	}
	let available = false;
	try {
		available = engineState.session.debug.available(activeBoard);
	}
	catch {
		available = false;
	}
	if (!available) {
		return {
			available: false,
			boardId: activeBoard,
			pc: null,
			registers: [],
			disassembly: '',
			breakpoints: bps,
			memoryAddr: engineState.debugMemoryAddr,
			memoryHex: '',
			stopWord: engineState.lastDebugStop,
		};
	}
	const regs = engineState.session.debug.registers(activeBoard);
	const pc = regs?.pc ?? engineState.session.debug.pc(activeBoard);
	let disasm = '';
	if (pc !== null) {
		try {
			disasm = engineState.session.debug.disassemble(activeBoard, pc, 12);
		}
		catch {
			disasm = '';
		}
	}
	return {
		available: true,
		boardId: activeBoard,
		pc,
		registers: regs?.values ?? [],
		disassembly: disasm,
		breakpoints: bps,
		memoryAddr: engineState.debugMemoryAddr,
		memoryHex: engineState.debugMemoryHex,
		stopWord: engineState.lastDebugStop,
	};
}

export function buildNamedControls(): NamedControlItem[] {
	const items: NamedControlItem[] = [];
	for (const m of engineState.currentMapping?.mapped ?? []) {
		const t = m.litzType.toLowerCase();
		if (/dht|ds18b20|ntc|thermistor|bmp|sht|lm35|tmp/.test(t)) {
			const key = `${m.litzId}:temperature`;
			const val = typeof engineState.namedControlValues.get(key) === 'number'
				? engineState.namedControlValues.get(key) as number
				: 25;
			items.push({
				id: m.litzId,
				designator: m.designator,
				control: 'temperature',
				label: `${m.designator} 温度`,
				value: val,
				min: -40,
				max: 125,
				step: 1,
				unit: '°C',
			});
		}
		if (/dht|sht/.test(t)) {
			const key = `${m.litzId}:humidity`;
			const val = typeof engineState.namedControlValues.get(key) === 'number'
				? engineState.namedControlValues.get(key) as number
				: 50;
			items.push({
				id: m.litzId,
				designator: m.designator,
				control: 'humidity',
				label: `${m.designator} 湿度`,
				value: val,
				min: 0,
				max: 100,
				step: 1,
				unit: '%',
			});
		}
		if (/bmp/.test(t)) {
			const key = `${m.litzId}:pressure`;
			const val = typeof engineState.namedControlValues.get(key) === 'number'
				? engineState.namedControlValues.get(key) as number
				: 1013;
			items.push({
				id: m.litzId,
				designator: m.designator,
				control: 'pressure',
				label: `${m.designator} 气压`,
				value: val,
				min: 300,
				max: 1100,
				step: 1,
				unit: 'hPa',
			});
		}
		if (/mpu6050|imu/.test(t)) {
			const key = `${m.litzId}:ax`;
			const val = typeof engineState.namedControlValues.get(key) === 'number'
				? engineState.namedControlValues.get(key) as number
				: 0;
			items.push({
				id: m.litzId,
				designator: m.designator,
				control: 'ax',
				label: `${m.designator} X轴加速度`,
				value: val,
				min: -16,
				max: 16,
				step: 0.1,
				unit: 'g',
			});
		}
		else if (/vcc|supply|regulator|ldo|buck|boost|battery|ams1117|lm78|mp1584|voltage/.test(t)) {
			const key = `${m.litzId}:voltage`;
			const val = typeof engineState.namedControlValues.get(key) === 'number'
				? engineState.namedControlValues.get(key) as number
				: 3.3;
			items.push({
				id: m.litzId,
				designator: m.designator,
				control: 'voltage',
				label: `${m.designator} 电压`,
				value: val,
				min: 0,
				max: 12,
				step: 0.1,
				unit: 'V',
			});
		}
		else if (m.kind === 'mcu') {
			const key = `${m.litzId}:power`;
			const val = typeof engineState.namedControlValues.get(key) === 'string'
				? engineState.namedControlValues.get(key) as string
				: 'on';
			items.push({
				id: m.litzId,
				designator: m.designator,
				control: 'power',
				label: `${m.designator} 电源`,
				value: val,
			});
		}
	}
	return items;
}

export function buildStorageParts(): StoragePartInfo[] {
	const list: StoragePartInfo[] = [];
	for (const m of engineState.currentMapping?.mapped ?? []) {
		if (/sd|microsd|w25q|flash|eeprom|fat/.test(m.litzType.toLowerCase())) {
			const staged = engineState.stagedStorageFiles.get(m.litzId) ?? [];
			const runtime = engineState.readbackStorageFiles.get(m.litzId) ?? [];
			list.push({
				partId: m.litzId,
				designator: m.designator,
				kind: m.litzType,
				stagedFiles: staged.map(f => ({ path: f.path, size: f.bytes.byteLength })),
				runtimeFiles: runtime,
			});
		}
	}
	return list;
}

export function buildProbeCandidates(): ProbeCandidate[] {
	const seen = new Set<string>();
	const out: ProbeCandidate[] = [];
	if (engineState.currentMapping) {
		for (const [netName, endpoints] of Object.entries(engineState.currentMapping.netEndpoints)) {
			for (const pt of endpoints) {
				if (seen.has(pt))
					continue;
				seen.add(pt);
				out.push({
					point: pt,
					label: netName ? `${pt} · 网络 ${netName}` : pt,
					...(netName ? { net: netName } : {}),
				});
			}
		}
	}
	else if (engineState.currentDiagram) {
		try {
			const parsed = JSON.parse(engineState.currentDiagram) as { connections?: Array<[string, string, ...unknown[]]> };
			for (const conn of parsed.connections ?? []) {
				for (const pt of [conn[0], conn[1]]) {
					if (typeof pt !== 'string' || !pt.includes(':') || seen.has(pt))
						continue;
					seen.add(pt);
					out.push({ point: pt, label: pt });
				}
			}
		}
		catch {
			// ignore malformed diagram
		}
	}
	return out;
}
