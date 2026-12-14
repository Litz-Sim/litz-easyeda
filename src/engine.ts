/**
 * Dual-mode Litz simulation engine for EasyEDA Pro:
 *   - Offline browser WASM (`@litz-sim/litz`) with multi-board firmware management
 *   - CLI `connect-editor` WebSocket bridge + atomic MCP tool execution
 *   - Online debugger, SPICE deck / AC sweep, bus decoders, audio/display, health & parasitics
 */
import type { DecodeRecord, FidelityAc, Litz, ProbeRecord, Session, StopWord } from '@litz-sim/litz';
import type { BoardSlotSummary, FirmwareImageKind } from './boardManager.ts';
import type { CachedPartRule, FallbackStubKind } from './cache.ts';
import type { EditorLinkProject, EditorLinkStatus } from './editorLink.ts';
import type { HealthReport } from './health.ts';
import type { LitzMappingResult, MappedComponentSummary, UnmappedComponentSummary } from './mapper.ts';
import type { InjectedParasiticSummary } from './parasitics.ts';
import type { PartPackageSummary } from './partPackages.ts';
import type { RuntimeMode } from './python.ts';
import type { EdaSchematicSnapshot } from './schematic.ts';
import type { MonteCarloReport, ScopeFftReport, ScopeMathReport } from './wasmAbi.ts';
import { loadLitz } from '@litz-sim/litz';
import { MultiBoardManager } from './boardManager.ts';
import { exportPartCacheJson, importPartCacheJson, loadPartCache, removePartCacheRule, savePartCacheRule } from './cache.ts';
import { EditorLinkClient } from './editorLink.ts';
import { analyzeCircuitHealth, collectNativeDrcDiagnostics } from './health.ts';
import { mapSchematicToLitz } from './mapper.ts';
import { dispatchMcpTool } from './mcpBridge.ts';
import { injectPcbParasitics } from './parasitics.ts';
import { collectPackageManifests, collectPackageSpiceMap, installPartPackageFromBase64, listPartPackageSummaries, removePartPackage } from './partPackages.ts';
import { extractPcbTraceGeometry } from './pcb.ts';
import { afterStaging, rawPaste, storageBootstrap } from './python.ts';
import { buildBomReviewMarkdown } from './report.ts';
import { extractActiveSchematic } from './schematic.ts';
import { bindVendorModelsToSession, parseSpiceSubcircuits } from './spice.ts';
import { loadStudioPrefs, saveStudioPrefs } from './studioPrefs.ts';
import { runFidelityMonteCarlo, runScopeFft, runScopeMath } from './wasmAbi.ts';
import { clearCrossProbeMarkers, crossProbeComponents, highlightVoltageHotspots, modifySchematicComponent } from './writeback.ts';

export const TOPIC_SIM_STATE = 'litz:sim-state';
export const TOPIC_SIM_CMD = 'litz:sim-cmd';
export const TOPIC_SIM_EXPORT = 'litz:sim-export';
export const TOPIC_SIM_LOG = 'litz:sim-log';

export interface SimDisplayFrame {
	width: number;
	height: number;
	version: number;
	rgbaBase64: string;
}

export interface DebugSnapshot {
	available: boolean;
	boardId: string;
	pc: number | null;
	registers: number[];
	disassembly: string;
	breakpoints: number[];
	memoryAddr: number;
	memoryHex: string;
	stopWord: StopWord | 'unsupported' | null;
}

export interface ProbeCandidate {
	point: string;
	label: string;
	net?: string;
}

export interface NamedControlItem {
	id: string;
	designator: string;
	control: 'temperature' | 'humidity' | 'pressure' | 'ax' | 'voltage' | 'power';
	label: string;
	value: number | string;
	min?: number;
	max?: number;
	step?: number;
	unit?: string;
}

export interface ParametricSweepResult {
	targetId: string;
	designator: string;
	series: Array<{ label: string; hz: number[]; magnitude: number[] }>;
}

export interface DcOpSummary {
	nodes: Array<{ name: string; volts: number }>;
	parts: Array<{ id: string; designator: string; pins: Record<string, number>; powerMw?: number }>;
	highlighted: boolean;
}

export interface StoragePartInfo {
	partId: string;
	designator: string;
	kind: string;
	stagedFiles: Array<{ path: string; size: number }>;
	runtimeFiles: Array<{ path: string; size: number; textPreview?: string; base64: string }>;
}

export interface SimStatePayload {
	status: string;
	error?: boolean;
	running: boolean;
	analog: boolean;
	solverMode: string;
	parasiticsEnabled: boolean;
	injectedParasitics: InjectedParasiticSummary[];
	speedMultiplier: number;
	firmwareName?: string;
	ms: number;
	chipName: string;
	stopWord: StopWord;
	fault: string | null;
	heap: number | null;
	boards: Array<{ index: number; id: string; name: string }>;
	boardSlots: BoardSlotSummary[];
	selectedBoardId: string | null;
	leds: Array<{ id: string; designator: string; on: boolean }>;
	buttons: Array<{ id: string; designator: string }>;
	pots: Array<{ id: string; designator: string; value: number }>;
	namedControls: NamedControlItem[];
	probes: ProbeRecord[];
	probeCandidates: ProbeCandidate[];
	decodes: DecodeRecord[];
	mapped: MappedComponentSummary[];
	unmapped: UnmappedComponentSummary[];
	customParts: CachedPartRule[];
	partPackages: PartPackageSummary[];
	health: HealthReport | null;
	debug: DebugSnapshot;
	spiceDeck?: string;
	acSweep?: FidelityAc | null;
	parametricAc?: ParametricSweepResult | null;
	dcOp?: DcOpSummary | null;
	scopeFft?: ScopeFftReport | null;
	scopeMath?: ScopeMathReport | null;
	monteCarlo?: MonteCarloReport | null;
	storageParts: StoragePartInfo[];
	displayFrame?: SimDisplayFrame;
	hasTouch: boolean;
	audioActive: boolean;
	audioSampleRate: number;
	audioChannels: number;
	audioChunkBase64?: string;
	cliStatus: EditorLinkStatus;
	lastCliUrl?: string;
	cliProjects?: EditorLinkProject[];
	serialChunk?: string;
	serialChunks?: Record<string, string>;
	serialBoardId?: string;
}

const boardManager = new MultiBoardManager();

let litz: Litz | null = null;
let session: Session | null = null;
let running = false;
let analog = true;
let solverMode = '自动: SPICE/MNA';
let parasiticsEnabled = false;
let speedMultiplier = 1;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let lastTick = 0;

let currentSnapshot: EdaSchematicSnapshot | null = null;
let currentDiagram = '';
let currentMapping: LitzMappingResult | null = null;
let currentInjectedParasitics: InjectedParasiticSummary[] = [];
let firmwareName = '';
let probes: Array<{ name: string; point: string }> = [];
let decoderSpecs: string[] = [];
const potValues = new Map<string, number>();
const namedControlValues = new Map<string, number | string>();
const stagedStorageFiles = new Map<string, Array<{ path: string; bytes: Uint8Array }>>();
const readbackStorageFiles = new Map<string, Array<{ path: string; size: number; textPreview?: string; base64: string }>>();
const boardBreakpoints = new Map<string, number[]>();
let debugBoardId = '';
let debugMemoryAddr = 0x3FC8_0000;
let debugMemoryHex = '';
let lastDebugStop: StopWord | 'unsupported' | null = null;
let cachedSpiceDeck = '';
let cachedAcSweep: FidelityAc | null = null;
let cachedParametricAc: ParametricSweepResult | null = null;
let cachedDcOp: DcOpSummary | null = null;
let cachedScopeFft: ScopeFftReport | null = null;
let cachedScopeMath: ScopeMathReport | null = null;
let cachedMonteCarlo: MonteCarloReport | null = null;
let cachedCliProjects: EditorLinkProject[] | undefined;
let lastCliUrl = '';
let prefsHydrated = false;

let lastDisplayVersion = -1;
let hasTouchPanel = false;
let audioActive = false;
let audioSampleRate = 48_000;
let audioPcmChunks: Int16Array[] = [];
let pendingLiveAudioChunks: Int16Array[] = [];
let audioChannels = 1;
let lastHealthReport: HealthReport | null = null;
let lastHealthAt = 0;

interface PythonPlan {
	runtime: Exclude<RuntimeMode, 'native'>;
	entry: string;
	payload: string[];
	phase: 'wait' | 'paste' | 'done' | 'error';
	offset: number;
	startedMs: number;
	lastNudge: number;
	lastSend: number;
	console: string;
	quiet: boolean;
	quietText: string;
	quietUntil: number;
}

const pythonPlans = new Map<string, PythonPlan>();
const extAssetCache = new Map<string, Uint8Array>();

function emitLog(msg: string): void {
	eda.sys_MessageBus.publish(TOPIC_SIM_LOG, { msg });
}

function encodeBase64Bytes(bytes: Uint8Array): string {
	// eslint-disable-next-line node/prefer-global/buffer
	if (typeof Buffer !== 'undefined') {
		// eslint-disable-next-line node/prefer-global/buffer
		return Buffer.from(bytes).toString('base64');
	}
	let bin = '';
	for (let i = 0; i < bytes.length; i++) {
		bin += String.fromCharCode(bytes[i]);
	}
	return btoa(bin);
}

export function encodeWavPcm16(samples: Int16Array, sampleRate: number, channels: number): Uint8Array {
	const dataByteLength = samples.length * 2;
	const buf = new ArrayBuffer(44 + dataByteLength);
	const view = new DataView(buf);
	const writeStr = (offset: number, str: string) => {
		for (let i = 0; i < str.length; i++) {
			view.setUint8(offset + i, str.charCodeAt(i));
		}
	};
	writeStr(0, 'RIFF');
	view.setUint32(4, 36 + dataByteLength, true);
	writeStr(8, 'WAVE');
	writeStr(12, 'fmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, channels, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * channels * 2, true);
	view.setUint16(32, channels * 2, true);
	view.setUint16(34, 16, true);
	writeStr(36, 'data');
	view.setUint32(40, dataByteLength, true);
	let offset = 44;
	for (let i = 0; i < samples.length; i++) {
		view.setInt16(offset, samples[i], true);
		offset += 2;
	}
	return new Uint8Array(buf);
}

export function buildScopeCsv(records: ProbeRecord[]): string {
	const lines = ['probe,point,time_ns,kind,value'];
	for (const rec of records) {
		for (const [t, v] of rec.volts) {
			lines.push(`${rec.name},${rec.point},${t},volts,${v}`);
		}
		if (rec.volts.length === 0) {
			for (const [t, lvl] of rec.digital) {
				lines.push(`${rec.name},${rec.point},${t},digital,${lvl}`);
			}
		}
	}
	return lines.join('\n');
}

export function buildLitzToml(chipName: string, firmwareFile: string): string {
	return [
		'[project]',
		'name = "easyeda-project"',
		`board = "${chipName || 'esp32c3'}"`,
		`firmware = "${firmwareFile || 'firmware.bin'}"`,
		'diagram = "diagram.json"',
		'',
	].join('\n');
}

function formatMemoryHex(baseAddr: number, bytes: Uint8Array): string {
	if (!bytes.length)
		return '';
	const lines: string[] = [];
	for (let i = 0; i < bytes.length; i += 16) {
		const addr = (baseAddr + i).toString(16).padStart(8, '0');
		const hexParts: string[] = [];
		let ascii = '';
		for (let j = 0; j < 16; j++) {
			if (i + j < bytes.length) {
				const b = bytes[i + j];
				hexParts.push(b.toString(16).padStart(2, '0'));
				ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
			}
			else {
				hexParts.push('  ');
				ascii += ' ';
			}
		}
		lines.push(`${addr}: ${hexParts.join(' ')}  |${ascii}|`);
	}
	return lines.join('\n');
}

const editorLink = new EditorLinkClient({
	onStatus: (cliStatus) => {
		emitLog(`CLI bridge: ${cliStatus.state}${cliStatus.project ? ` (${cliStatus.project})` : ''}`);
		publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
	},
	onLog: (chunk) => {
		emitLog(`[CLI] ${chunk.trimEnd()}`);
	},
	onArtifact: (artifact) => {
		if (artifact.bytes) {
			const target = boardManager.setFirmware(artifact.board, 'app', artifact.name, artifact.bytes);
			firmwareName = boardManager.getSummaries().map(s => `${s.boardId}:${s.appName || '-'}`).join(' + ');
			emitLog(`CLI pushed firmware -> ${target ?? 'default'}: ${artifact.name} (${artifact.bytes.byteLength} B)`);
			void startOrRestartSession();
		}
	},
	onMcpRequest: async (_id, method, params) => {
		return dispatchMcpTool(method, params, {
			getSchematicSnapshot: async () => {
				currentSnapshot = await extractActiveSchematic();
				return currentSnapshot;
			},
			getCurrentMapping: () => currentMapping,
			syncSchematic: async () => {
				await syncFromActiveSchematic();
				return currentMapping;
			},
			pushFirmware: async (name, bytes, boardId) => {
				boardManager.setFirmware(boardId, 'app', name, bytes);
				firmwareName = boardManager.getSummaries().map(s => `${s.boardId}:${s.appName || '-'}`).join(' + ');
				await startOrRestartSession();
			},
			runSimulation: async (opts) => {
				if (opts.analog !== undefined)
					analog = opts.analog;
				if (opts.reset || !session)
					await startOrRestartSession();
				if (session && opts.steps && opts.steps > 0)
					session.run(opts.steps);
				else if (session && opts.durationMs && opts.durationMs > 0)
					session.advance(opts.durationMs);
				const serial = drainSerialChannels();
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪', false, serial.merged || undefined, undefined, serial.hasByBoard ? serial.byBoard : undefined);
				return { ms: session?.ms ?? 0, running, serial: serial.merged };
			},
			probeSignals: async (points) => {
				for (const pt of points) {
					if (!probes.some(p => p.point === pt)) {
						probes.push({ name: pt, point: pt });
						try {
							session?.probe.add(pt, pt);
						}
						catch {
							// ignore
						}
					}
				}
				const scope = session?.scope() ?? { ms: 0, probes: [] };
				return { ms: scope.ms, probes: scope.probes };
			},
			decodeBus: async (specs) => {
				for (const spec of specs) {
					if (!decoderSpecs.includes(spec)) {
						decoderSpecs.push(spec);
						try {
							session?.decode.add(spec);
						}
						catch {
							// ignore
						}
					}
				}
				const scope = session?.scope() ?? { decodes: [] };
				return { decodes: scope.decodes };
			},
			getHealthReport: () => {
				if (!session)
					return null;
				const scope = session.scope();
				lastHealthReport = analyzeCircuitHealth(session, currentMapping, scope.probes);
				return lastHealthReport;
			},
		});
	},
});

function stopLoop(): void {
	if (tickTimer !== null) {
		clearInterval(tickTimer);
		tickTimer = null;
	}
}

function filterBoardOutput(boardId: string, chunk: string): string {
	const plan = pythonPlans.get(boardId);
	if (!plan || !plan.quiet)
		return chunk;
	const simMs = session?.ms ?? 0;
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
	const plan = pythonPlans.get(boardId);
	if (!plan || !session || plan.phase === 'done' || plan.phase === 'error')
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
				session.serial.writeBoard(boardId, '\x03');
				plan.lastNudge = now;
			}
			if ((session.ms ?? 0) - plan.startedMs > 15_000) {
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
		session.serial.writeBoard(boardId, next);
		plan.offset += 16;
	}
	if (plan.offset >= plan.payload.length) {
		plan.phase = 'done';
		plan.quietUntil = (session.ms ?? 0) + 1500;
		emitLog(`${boardId}: 已自动写入并启动 ${plan.entry}`);
	}
}

function drainSerialChannels(): { merged: string; byBoard: Record<string, string>; hasByBoard: boolean } {
	if (!session)
		return { merged: '', byBoard: {}, hasByBoard: false };
	const boards = session.boards();
	if (boards.length <= 1) {
		const singleId = boards[0]?.id ?? 'esp';
		const raw = boards.length === 1 ? session.serial.takeBoard(singleId) : session.serial.take();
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
		const chunk = session.serial.takeBoard(b.id);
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

function readDebugSnapshot(): DebugSnapshot {
	const activeBoard = debugBoardId || session?.boards()[0]?.id || '';
	const bps = boardBreakpoints.get(activeBoard) ?? [];
	if (!session || !activeBoard) {
		return {
			available: false,
			boardId: activeBoard,
			pc: null,
			registers: [],
			disassembly: '',
			breakpoints: bps,
			memoryAddr: debugMemoryAddr,
			memoryHex: '',
			stopWord: null,
		};
	}
	let available = false;
	try {
		available = session.debug.available(activeBoard);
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
			memoryAddr: debugMemoryAddr,
			memoryHex: '',
			stopWord: lastDebugStop,
		};
	}
	const regs = session.debug.registers(activeBoard);
	const pc = regs?.pc ?? session.debug.pc(activeBoard);
	let disasm = '';
	if (pc !== null) {
		try {
			disasm = session.debug.disassemble(activeBoard, pc, 12);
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
		memoryAddr: debugMemoryAddr,
		memoryHex: debugMemoryHex,
		stopWord: lastDebugStop,
	};
}

function captureDisplayFrame(): SimDisplayFrame | undefined {
	if (!session)
		return undefined;
	const disp = session.display();
	if (!disp || disp.version === lastDisplayVersion)
		return undefined;
	lastDisplayVersion = disp.version;
	return {
		width: disp.width,
		height: disp.height,
		version: disp.version,
		rgbaBase64: encodeBase64Bytes(disp.pixels()),
	};
}

function decodeBase64Bytes(b64: string): Uint8Array {
	// eslint-disable-next-line node/prefer-global/buffer
	if (typeof Buffer !== 'undefined') {
		// eslint-disable-next-line node/prefer-global/buffer
		return new Uint8Array(Buffer.from(b64, 'base64'));
	}
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++)
		out[i] = bin.charCodeAt(i);
	return out;
}

function hydrateStudioPrefsOnce(): void {
	if (prefsHydrated)
		return;
	prefsHydrated = true;
	const prefs = loadStudioPrefs();
	if (Array.isArray(prefs.probes) && prefs.probes.length > 0 && probes.length === 0)
		probes = prefs.probes;
	if (Array.isArray(prefs.decoderSpecs) && prefs.decoderSpecs.length > 0 && decoderSpecs.length === 0)
		decoderSpecs = prefs.decoderSpecs;
	if (typeof prefs.speedMultiplier === 'number' && prefs.speedMultiplier > 0)
		speedMultiplier = prefs.speedMultiplier;
	if (typeof prefs.parasiticsEnabled === 'boolean')
		parasiticsEnabled = prefs.parasiticsEnabled;
	if (typeof prefs.lastCliUrl === 'string' && prefs.lastCliUrl)
		lastCliUrl = prefs.lastCliUrl;
	if (prefs.selectedBoardId)
		boardManager.setSelectedBoardId(prefs.selectedBoardId);
	if (prefs.storageFiles && typeof prefs.storageFiles === 'object') {
		for (const [partId, files] of Object.entries(prefs.storageFiles)) {
			if (!Array.isArray(files))
				continue;
			stagedStorageFiles.set(
				partId,
				files.map(f => ({ path: f.path, bytes: decodeBase64Bytes(f.base64) })),
			);
		}
	}
}

function persistStoragePrefs(): void {
	const storageFiles: Record<string, Array<{ path: string; base64: string }>> = {};
	for (const [partId, files] of stagedStorageFiles.entries()) {
		storageFiles[partId] = files.map(f => ({ path: f.path, base64: encodeBase64Bytes(f.bytes) }));
	}
	saveStudioPrefs({ storageFiles });
}

function drainAudioIfActive(): void {
	if (!session || !audioActive)
		return;
	try {
		if (session.audioSamples() > 0) {
			const pcm = session.takeAudio();
			if (pcm.length > 0) {
				audioPcmChunks.push(pcm);
				if (audioPcmChunks.length > 400)
					audioPcmChunks.shift();
				pendingLiveAudioChunks.push(pcm);
				if (pendingLiveAudioChunks.length > 24)
					pendingLiveAudioChunks.shift();
			}
		}
	}
	catch {
		// ignore
	}
}

function flushPendingAudioBase64(): string | undefined {
	if (pendingLiveAudioChunks.length === 0)
		return undefined;
	const total = pendingLiveAudioChunks.reduce((acc, c) => acc + c.length, 0);
	const merged = new Int16Array(total);
	let offset = 0;
	for (const c of pendingLiveAudioChunks) {
		merged.set(c, offset);
		offset += c.length;
	}
	pendingLiveAudioChunks = [];
	return encodeBase64Bytes(new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength));
}

function buildNamedControls(): NamedControlItem[] {
	const items: NamedControlItem[] = [];
	for (const m of currentMapping?.mapped ?? []) {
		const t = m.litzType.toLowerCase();
		if (/dht|ds18b20|ntc|thermistor|bmp|sht|lm35|tmp/.test(t)) {
			const key = `${m.litzId}:temperature`;
			const val = typeof namedControlValues.get(key) === 'number' ? namedControlValues.get(key) as number : 25;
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
			const val = typeof namedControlValues.get(key) === 'number' ? namedControlValues.get(key) as number : 50;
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
			const val = typeof namedControlValues.get(key) === 'number' ? namedControlValues.get(key) as number : 1013;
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
			const val = typeof namedControlValues.get(key) === 'number' ? namedControlValues.get(key) as number : 0;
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
			const val = typeof namedControlValues.get(key) === 'number' ? namedControlValues.get(key) as number : 3.3;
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
			const val = typeof namedControlValues.get(key) === 'string' ? namedControlValues.get(key) as string : 'on';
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

function buildStorageParts(): StoragePartInfo[] {
	const list: StoragePartInfo[] = [];
	for (const m of currentMapping?.mapped ?? []) {
		if (/sd|microsd|w25q|flash|eeprom|fat/.test(m.litzType.toLowerCase())) {
			const staged = stagedStorageFiles.get(m.litzId) ?? [];
			const runtime = readbackStorageFiles.get(m.litzId) ?? [];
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

function buildProbeCandidates(): ProbeCandidate[] {
	const seen = new Set<string>();
	const out: ProbeCandidate[] = [];
	if (currentMapping) {
		for (const [netName, endpoints] of Object.entries(currentMapping.netEndpoints)) {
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
	else if (currentDiagram) {
		try {
			const parsed = JSON.parse(currentDiagram) as { connections?: Array<[string, string, ...unknown[]]> };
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

function publishState(status: string, error = false, serialChunk?: string, serialBoardId?: string, serialChunks?: Record<string, string>): void {
	const ledsMeta = currentMapping?.mapped.filter(m => m.litzType === 'litz-led') ?? [];
	const buttonsMeta = currentMapping?.mapped.filter(m => m.litzType === 'litz-pushbutton') ?? [];
	const potsMeta = currentMapping?.mapped.filter(m => m.litzType === 'litz-potentiometer') ?? [];

	const leds = ledsMeta.map((l) => {
		const part = session?.part(l.litzId) as { state?: string } | null;
		return { id: l.litzId, designator: l.designator, on: part?.state === 'on' };
	});

	const scope = session
		? session.scope()
		: { ms: 0, probes: [] as ProbeRecord[], decodes: [] as DecodeRecord[] };

	if (session && Date.now() - lastHealthAt > 1200) {
		lastHealthAt = Date.now();
		lastHealthReport = analyzeCircuitHealth(session, currentMapping, scope.probes);
	}

	const boards = session
		? session.boards().map(b => ({ index: b.index, id: b.id, name: b.name }))
		: [];

	const audioChunkBase64 = flushPendingAudioBase64();

	const payload: SimStatePayload = {
		status,
		error,
		running,
		analog,
		solverMode,
		parasiticsEnabled,
		injectedParasitics: currentInjectedParasitics,
		speedMultiplier,
		firmwareName: firmwareName || undefined,
		ms: scope.ms,
		chipName: session ? session.chip().name : 'Litz',
		stopWord: session ? session.stop : 'idle',
		fault: session ? session.fault : null,
		heap: session ? session.heap() : null,
		boards,
		boardSlots: boardManager.getSummaries(),
		selectedBoardId: boardManager.getSelectedBoardId(),
		leds,
		buttons: buttonsMeta.map(b => ({ id: b.litzId, designator: b.designator })),
		pots: potsMeta.map(p => ({ id: p.litzId, designator: p.designator, value: potValues.get(p.litzId) ?? 500 })),
		namedControls: buildNamedControls(),
		probes: scope.probes,
		probeCandidates: buildProbeCandidates(),
		decodes: scope.decodes,
		mapped: currentMapping?.mapped ?? [],
		unmapped: currentMapping?.unmapped ?? [],
		customParts: Object.values(loadPartCache()).sort((a, b) => b.updatedAt - a.updatedAt),
		partPackages: listPartPackageSummaries(),
		health: lastHealthReport,
		debug: readDebugSnapshot(),
		...(cachedSpiceDeck ? { spiceDeck: cachedSpiceDeck } : {}),
		...(cachedAcSweep ? { acSweep: cachedAcSweep } : {}),
		...(cachedParametricAc ? { parametricAc: cachedParametricAc } : {}),
		...(cachedDcOp ? { dcOp: cachedDcOp } : {}),
		...(cachedScopeFft ? { scopeFft: cachedScopeFft } : {}),
		...(cachedScopeMath ? { scopeMath: cachedScopeMath } : {}),
		...(cachedMonteCarlo ? { monteCarlo: cachedMonteCarlo } : {}),
		storageParts: buildStorageParts(),
		displayFrame: captureDisplayFrame(),
		hasTouch: hasTouchPanel,
		audioActive,
		audioSampleRate,
		audioChannels,
		...(audioChunkBase64 ? { audioChunkBase64 } : {}),
		cliStatus: editorLink.getStatus(),
		...(lastCliUrl ? { lastCliUrl } : {}),
		...(cachedCliProjects ? { cliProjects: cachedCliProjects } : {}),
		serialChunk,
		...(serialChunks ? { serialChunks } : {}),
		serialBoardId,
	};
	eda.sys_MessageBus.publish(TOPIC_SIM_STATE, payload);
}

function startLoop(): void {
	stopLoop();
	lastTick = Date.now();
	tickTimer = setInterval(() => {
		if (!session || !running)
			return;
		const now = Date.now();
		const wallElapsed = Math.min(Math.max(now - lastTick, 1), 40);
		lastTick = now;
		const simElapsed = speedMultiplier >= 100 ? 40 : Math.max(0.02, wallElapsed * speedMultiplier);
		try {
			session.advance(simElapsed);
			drainAudioIfActive();
			const serialNow = drainSerialChannels();
			if (session.stop === 'breakpoint') {
				running = false;
				stopLoop();
			}
			publishState(`${session.chip().name} · ${session.ms.toFixed(1)} ms`, false, serialNow.merged || undefined, undefined, serialNow.hasByBoard ? serialNow.byBoard : undefined);
		}
		catch (err) {
			running = false;
			stopLoop();
			const msg = err instanceof Error ? err.message : String(err);
			emitLog(`advance error: ${msg}`);
			publishState(msg, true);
		}
	}, 33);
}

async function readExtBytes(uri: string): Promise<Uint8Array> {
	const file = await eda.sys_FileSystem.getExtensionFile(uri);
	if (!file)
		throw new Error(`找不到扩展文件: ${uri}`);
	return new Uint8Array(await file.arrayBuffer());
}

async function readExtBytesCached(uri: string): Promise<Uint8Array> {
	const cached = extAssetCache.get(uri);
	if (cached)
		return cached;
	const bytes = await readExtBytes(uri);
	extAssetCache.set(uri, bytes);
	return bytes;
}

async function ensureLitz(): Promise<Litz> {
	if (litz)
		return litz;
	emitLog('host: reading iframe/litz_wasm.wasm...');
	const wasmBytes = await readExtBytes('iframe/litz_wasm.wasm');
	emitLog(`host: compiling WASM (${wasmBytes.byteLength} B)...`);
	litz = await loadLitz({ wasm: wasmBytes });
	emitLog('host: WASM ready');
	return litz;
}

async function buildEffectiveDiagram(): Promise<string> {
	if (!parasiticsEnabled || !currentMapping) {
		currentInjectedParasitics = [];
		return currentDiagram;
	}
	try {
		const pcb = await extractPcbTraceGeometry();
		if (pcb.nets.length === 0) {
			currentInjectedParasitics = [];
			return currentDiagram;
		}
		const res = injectPcbParasitics(currentDiagram, currentMapping.netEndpoints, pcb.nets);
		currentInjectedParasitics = res.injected;
		if (res.injected.length > 0) {
			emitLog(`PCB RLC parasitics injected on ${res.injected.length} net(s)`);
		}
		return res.diagramJson;
	}
	catch {
		currentInjectedParasitics = [];
		return currentDiagram;
	}
}

export async function startOrRestartSession(): Promise<void> {
	hydrateStudioPrefsOnce();
	const engine = await ensureLitz();
	if (!currentDiagram)
		return;

	const images = await boardManager.buildSessionImagesAsync(engine, readExtBytesCached);
	if (images.asmErrors.length > 0) {
		running = false;
		stopLoop();
		const msg = `汇编错误: ${images.asmErrors.join('; ')}`;
		emitLog(msg);
		publishState(msg, true);
		return;
	}

	const boardCount = boardManager.getSummaries().length;
	if (boardCount > 0 && images.missingBoards.length > 0) {
		running = false;
		stopLoop();
		publishState(`请为以下板卡导入固件: ${images.missingBoards.join(', ')}`);
		return;
	}

	try {
		stopLoop();
		session?.close();
		pythonPlans.clear();
		lastDisplayVersion = -1;
		hasTouchPanel = false;
		audioPcmChunks = [];
		pendingLiveAudioChunks = [];
		lastHealthReport = null;
		cachedSpiceDeck = '';
		cachedAcSweep = null;
		cachedParametricAc = null;
		cachedDcOp = null;

		const effectiveDiagram = await buildEffectiveDiagram();
		const manifests = collectPackageManifests();
		const storage: Record<string, Array<{ path: string; data: Uint8Array }>> = {};
		for (const [partId, files] of stagedStorageFiles.entries()) {
			if (files.length > 0) {
				storage[partId] = files.map(f => ({ path: f.path, data: f.bytes }));
			}
		}

		session = engine.createSession({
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
			analog,
		});

		for (const pb of images.pythonBoards) {
			const bootstrap = storageBootstrap(pb.runtime, pb.files, pb.entry);
			pythonPlans.set(pb.boardId, {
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

		const bootedBoards = session.boards();
		if (!debugBoardId || !bootedBoards.some(b => b.id === debugBoardId)) {
			debugBoardId = bootedBoards[0]?.id ?? '';
		}
		for (const b of bootedBoards) {
			const bps = boardBreakpoints.get(b.id);
			if (bps?.length && session.debug.available(b.id)) {
				session.debug.setBreakpoints(b.id, bps);
			}
		}

		const pkgSpiceMap = collectPackageSpiceMap();
		const extraTargets = (currentMapping?.mapped ?? [])
			.filter(m => pkgSpiceMap[m.litzType] && !currentMapping?.vendorTargets.some(v => v.litzId === m.litzId))
			.map(m => ({ litzId: m.litzId, binding: pkgSpiceMap[m.litzType] }));
		const allVendorTargets = [...(currentMapping?.vendorTargets ?? []), ...extraTargets];
		if (allVendorTargets.length) {
			const res = bindVendorModelsToSession(session, allVendorTargets);
			if (res.bound.length)
				emitLog(`bound vendor SPICE: ${res.bound.join(', ')}`);
			if (res.errors.length)
				emitLog(`vendor SPICE errors: ${res.errors.join('; ')}`);
		}

		for (const [key, val] of namedControlValues.entries()) {
			const idx = key.lastIndexOf(':');
			if (idx > 0) {
				const partId = key.slice(0, idx);
				const ctrl = key.slice(idx + 1);
				try {
					session.setNamedControl(partId, ctrl, val);
				}
				catch {
					// ignore if unsupported by part
				}
			}
		}

		for (const p of probes) {
			try {
				session.probe.add(p.name, p.point);
			}
			catch {
				// Ignore unresolvable probe point
			}
		}
		for (const spec of decoderSpecs) {
			try {
				session.decode.add(spec);
			}
			catch {
				// Ignore unresolvable decoder
			}
		}

		hasTouchPanel = Boolean(session.display());

		if (audioActive) {
			try {
				session.startAudioCapture();
				audioSampleRate = session.audioRate();
				audioChannels = session.audioChannels();
			}
			catch {
				audioActive = false;
			}
		}

		session.trace.start();
		running = true;
		startLoop();
		const serialNow = drainSerialChannels();
		publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`, false, serialNow.merged || undefined, undefined, serialNow.hasByBoard ? serialNow.byBoard : undefined);
		emitLog(`session started: ${bootedBoards.map(b => `${b.id}(${b.name})`).join(' + ') || session.chip().name}`);
	}
	catch (err) {
		running = false;
		stopLoop();
		const msg = err instanceof Error ? err.message : String(err);
		emitLog(`createSession error: ${msg}`);
		publishState(msg, true);
	}
}

function selectAutoSolverMode(mapping: LitzMappingResult | null, diagramJson: string): void {
	let partsCount = mapping?.mapped.length ?? 0;
	let hasAnalogOrPassive = Boolean(
		mapping?.analogRecommended
		|| mapping?.mapped.some(m => m.kind === 'analog' || m.kind === 'passive'),
	);
	if (!mapping && diagramJson) {
		try {
			const parsed = JSON.parse(diagramJson) as { parts?: Array<{ type?: string }> };
			const parts = parsed.parts ?? [];
			partsCount = parts.length;
			hasAnalogOrPassive = parts.some(p => /resistor|capacitor|inductor|opamp|regulator|mosfet|bjt|diode|led|potentiometer|crystal/i.test(p.type ?? ''));
		}
		catch {
			// ignore parse error
		}
	}
	if (hasAnalogOrPassive || partsCount <= 2) {
		analog = true;
		solverMode = '自动: SPICE/MNA';
	}
	else {
		analog = false;
		solverMode = partsCount > 24 ? '自动: 数字高速(大规模)' : '自动: 数字高速';
	}
}

export async function syncFromActiveSchematic(loadAllPages = false): Promise<void> {
	try {
		const snapshot = await extractActiveSchematic({ loadAllPages });
		currentSnapshot = snapshot;
		const mapped = mapSchematicToLitz(snapshot);
		if (mapped.mapped.length === 0) {
			emitLog('schematic has 0 mapped parts, keeping current/demo circuit');
			return;
		}
		currentMapping = mapped;
		currentDiagram = mapped.diagramJson;
		boardManager.syncBoards(mapped.mapped.filter(m => m.kind === 'mcu'));
		probes = mapped.defaultProbes;
		selectAutoSolverMode(mapped, mapped.diagramJson);
		emitLog(`schematic synced: ${mapped.mapped.length} mapped, ${mapped.unmapped.length} unmapped, ${mapped.boardIds.length} boards, solver=${solverMode}`);
		await startOrRestartSession();
	}
	catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		emitLog(`schematic sync skipped: ${msg}`);
	}
}

export function setHostFirmware(name: string, bytes: Uint8Array, boardId?: string, kind: FirmwareImageKind = 'app'): void {
	const target = boardManager.setFirmware(boardId, kind, name, bytes);
	firmwareName = boardManager.getSummaries().map(s => `${s.boardId}:${s.appName || '-'}`).join(' + ') || name;
	emitLog(`firmware loaded -> ${target ?? 'default'} (${kind}): ${name} (${bytes.byteLength} B)`);
	void startOrRestartSession();
}

export function runHealthCheckOnCanvas(): HealthReport | null {
	if (!session)
		return null;
	const scope = session.scope();
	const report = analyzeCircuitHealth(session, currentMapping, scope.probes);
	lastHealthReport = report;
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
	publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
	return report;
}

export function connectCliBridge(attachInput: string, fallbackToken = ''): void {
	editorLink.connect(attachInput, fallbackToken);
}

export async function handleSimCmd(msg: {
	cmd?: string;
	analog?: boolean;
	parasitics?: boolean;
	speed?: number;
	stepMs?: number;
	name?: string;
	bytes?: number[];
	base64?: string;
	imageKind?: FirmwareImageKind;
	mac?: string;
	flashSize?: number | null;
	asmSource?: string;
	point?: string;
	spec?: string;
	id?: string;
	partId?: string;
	path?: string;
	primitiveId?: string;
	designator?: string;
	newValue?: string;
	pressed?: boolean;
	value?: number;
	text?: string;
	boardId?: string;
	url?: string;
	token?: string;
	addr?: number;
	projectName?: string;
	drivePart?: string;
	drivePin?: string;
	probePart?: string;
	probePin?: string;
	startHz?: number;
	stopHz?: number;
	points?: number;
	sweep?: 'decade' | 'octave' | 'linear';
	targetId?: string;
	values?: string[];
	enabled?: boolean;
	x?: number;
	y?: number;
	down?: boolean;
	control?: string;
	controlValue?: string | number;
	cacheKey?: string;
	litzType?: string;
	kind?: 'mcu' | 'analog' | 'passive' | 'io';
	fallback?: FallbackStubKind;
	pinMap?: Record<string, string>;
	note?: string;
	spiceText?: string;
	jsonText?: string;
	runtime?: RuntimeMode;
	restart?: boolean;
	probe?: string;
	fftSize?: number;
	hannWindow?: boolean;
	left?: string;
	right?: string;
	op?: 'add' | 'sub' | 'mul' | 'div' | 'abs';
	part?: string;
	pin?: string;
	runs?: number;
	tolerancePct?: number;
	seed?: number;
	gaussian?: boolean;
}): Promise<void> {
	switch (msg?.cmd) {
		case 'sync-schematic': {
			await syncFromActiveSchematic();
			publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			break;
		}
		case 'ready': {
			try {
				hydrateStudioPrefsOnce();
				await ensureLitz();
				if (!session && !currentDiagram) {
					await syncFromActiveSchematic();
				}
				publishState(
					session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '请先在原理图中打开或同步电路',
				);
			}
			catch (err) {
				const errMsg = err instanceof Error ? err.message : String(err);
				emitLog(`boot error: ${errMsg}`);
				publishState(errMsg, true);
			}
			break;
		}
		case 'toggle-run': {
			if (!session)
				return;
			running = !running;
			if (running)
				startLoop();
			else
				stopLoop();
			publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
			break;
		}
		case 'step-tick': {
			if (!session)
				return;
			running = false;
			stopLoop();
			session.run(1);
			const serialNow = drainSerialChannels();
			publishState(`${session.chip().name} · ${session.ms.toFixed(3)} ms (单步)`, false, serialNow.merged || undefined, undefined, serialNow.hasByBoard ? serialNow.byBoard : undefined);
			break;
		}
		case 'step-ms': {
			if (!session)
				return;
			running = false;
			stopLoop();
			const stepMs = typeof msg.stepMs === 'number' && msg.stepMs > 0 ? msg.stepMs : 1;
			session.advance(stepMs);
			drainAudioIfActive();
			const serialNow = drainSerialChannels();
			publishState(`${session.chip().name} · ${session.ms.toFixed(1)} ms (+${stepMs}ms)`, false, serialNow.merged || undefined, undefined, serialNow.hasByBoard ? serialNow.byBoard : undefined);
			break;
		}
		case 'set-speed': {
			if (typeof msg.speed === 'number' && msg.speed > 0) {
				speedMultiplier = msg.speed;
				saveStudioPrefs({ speedMultiplier });
				publishState(session ? `${session.chip().name} · ${session.ms.toFixed(1)} ms` : '就绪');
			}
			break;
		}
		case 'reset': {
			await startOrRestartSession();
			break;
		}
		case 'set-analog': {
			analog = Boolean(msg.analog);
			await startOrRestartSession();
			break;
		}
		case 'set-parasitics': {
			parasiticsEnabled = Boolean(msg.parasitics);
			saveStudioPrefs({ parasiticsEnabled });
			await startOrRestartSession();
			break;
		}
		case 'select-board': {
			if (msg.boardId) {
				boardManager.setSelectedBoardId(msg.boardId);
				debugBoardId = msg.boardId;
				saveStudioPrefs({ selectedBoardId: msg.boardId });
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'set-firmware':
		case 'set-board-firmware': {
			if (msg.bytes?.length) {
				setHostFirmware(
					msg.name ?? 'firmware.bin',
					new Uint8Array(msg.bytes),
					msg.boardId,
					msg.imageKind ?? 'app',
				);
			}
			break;
		}
		case 'set-board-meta': {
			if (msg.boardId) {
				boardManager.setMeta(msg.boardId, {
					mac: msg.mac,
					flashSize: msg.flashSize,
					asmSource: msg.asmSource,
				});
				await startOrRestartSession();
			}
			break;
		}
		case 'set-board-runtime': {
			if (msg.boardId && msg.runtime) {
				boardManager.setRuntime(msg.boardId, msg.runtime);
				await startOrRestartSession();
			}
			break;
		}
		case 'use-bundled-firmware':
		case 'clear-board-firmware': {
			if (msg.boardId) {
				boardManager.useBundledFirmware(msg.boardId);
				firmwareName = boardManager.getSummaries().map(s => `${s.boardId}:${s.appName || '-'}`).join(' + ');
				await startOrRestartSession();
			}
			break;
		}
		case 'add-board-file': {
			if (msg.boardId && msg.name) {
				boardManager.addBoardFile(msg.boardId, msg.name, msg.text ?? '');
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'save-board-file': {
			if (msg.boardId && msg.name && msg.text !== undefined) {
				boardManager.setBoardFile(msg.boardId, msg.name, msg.text);
				if (msg.restart) {
					await startOrRestartSession();
				}
				else {
					publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
				}
			}
			break;
		}
		case 'delete-board-file': {
			if (msg.boardId && msg.name) {
				boardManager.removeBoardFile(msg.boardId, msg.name);
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'save-board-asm': {
			if (msg.boardId && msg.asmSource !== undefined) {
				boardManager.setMeta(msg.boardId, { asmSource: msg.asmSource });
				if (msg.restart) {
					await startOrRestartSession();
				}
				else {
					publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
				}
			}
			break;
		}
		case 'clear-board-asm': {
			if (msg.boardId) {
				boardManager.setMeta(msg.boardId, { asmSource: '' });
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'add-probe': {
			const rawPt = (msg.point ?? '').trim();
			if (!rawPt)
				return;
			let pt = rawPt;
			let name = rawPt;
			if (!pt.includes(':') && currentMapping?.netEndpoints[pt]?.[0]) {
				pt = currentMapping.netEndpoints[pt][0];
				name = `${rawPt} (${pt})`;
			}
			if (!probes.some(p => p.point === pt)) {
				probes = [...probes, { name, point: pt }];
				saveStudioPrefs({ probes });
			}
			if (session) {
				try {
					session.probe.add(name, pt);
					publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
				}
				catch (err) {
					probes = probes.filter(p => p.point !== pt);
					saveStudioPrefs({ probes });
					publishState(err instanceof Error ? err.message : String(err), true);
				}
			}
			break;
		}
		case 'remove-probe': {
			const pt = (msg.point ?? '').trim();
			if (!pt)
				return;
			probes = probes.filter(p => p.point !== pt && p.name !== pt);
			saveStudioPrefs({ probes });
			if (session) {
				const wasRunning = running;
				await startOrRestartSession();
				if (!wasRunning && session) {
					running = false;
					stopLoop();
					publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
				}
			}
			else {
				publishState('就绪');
			}
			break;
		}
		case 'add-probe-from-selection': {
			try {
				const selected = await eda.sch_SelectControl.getAllSelectedPrimitives();
				if (!selected || selected.length === 0) {
					emitLog('从画布添加探针：请先在原理图画布中选中器件、引脚或网络');
					publishState('请先在原理图画布中选中器件或网络', true);
					return;
				}
				const toAdd: Array<{ name: string; point: string }> = [];
				for (const prim of selected) {
					const p = prim as unknown as {
						getState_PrimitiveId?: () => string;
						getState_Net?: () => string;
					};
					const pid = p.getState_PrimitiveId?.();
					const netName = (p.getState_Net?.() ?? '').trim();
					if (netName && currentMapping?.netEndpoints[netName]?.[0]) {
						const ep = currentMapping.netEndpoints[netName][0];
						toAdd.push({ name: netName, point: ep });
						continue;
					}
					const mappedComp = pid ? currentMapping?.mapped.find(m => m.primitiveId === pid) : undefined;
					if (mappedComp && currentMapping) {
						const prefix = `${mappedComp.litzId}:`;
						const candidates: Array<{ name: string; point: string }> = [];
						for (const [net, eps] of Object.entries(currentMapping.netEndpoints)) {
							if (/^(?:GND|AGND|DGND|VSS)$/i.test(net))
								continue;
							for (const ep of eps) {
								if (ep.startsWith(prefix)) {
									candidates.push({ name: net || ep, point: ep });
								}
							}
						}
						toAdd.push(...candidates.slice(0, 2));
					}
				}
				let added = 0;
				for (const item of toAdd) {
					if (probes.some(pr => pr.point === item.point))
						continue;
					try {
						session?.probe.add(item.name, item.point);
						probes = [...probes, item];
						added += 1;
					}
					catch {
						// skip unresolvable pin
					}
				}
				if (added > 0) {
					saveStudioPrefs({ probes });
					emitLog(`已从画布选中添加 ${added} 个探针`);
					publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
				}
				else {
					emitLog('选中的图元未找到可添加的新探针');
					publishState('选中图元无可添加的新探针');
				}
			}
			catch (err) {
				const errMsg = err instanceof Error ? err.message : String(err);
				emitLog(`从画布添加探针失败: ${errMsg}`);
				publishState(errMsg, true);
			}
			break;
		}
		case 'add-decoder': {
			const spec = (msg.spec ?? '').trim();
			if (!spec)
				return;
			if (!decoderSpecs.includes(spec)) {
				decoderSpecs = [...decoderSpecs, spec];
				saveStudioPrefs({ decoderSpecs });
			}
			if (session) {
				try {
					session.decode.add(spec);
					publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
				}
				catch (err) {
					publishState(err instanceof Error ? err.message : String(err), true);
				}
			}
			break;
		}
		case 'press-button': {
			if (msg.id && session) {
				session.press(msg.id, Boolean(msg.pressed));
			}
			break;
		}
		case 'set-pot': {
			if (msg.id && typeof msg.value === 'number') {
				potValues.set(msg.id, msg.value);
				session?.setControl(msg.id, msg.value);
			}
			break;
		}
		case 'serial-tx': {
			if (msg.text && session) {
				if (msg.boardId)
					session.serial.writeBoard(msg.boardId, `${msg.text}\n`);
				else
					session.serial.write(`${msg.text}\n`);
			}
			break;
		}
		case 'debug-select-board': {
			if (msg.boardId) {
				debugBoardId = msg.boardId;
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'debug-step': {
			const bId = msg.boardId || debugBoardId || session?.boards()[0]?.id;
			if (session && bId && session.debug.available(bId)) {
				running = false;
				stopLoop();
				lastDebugStop = session.debug.step(bId);
				publishState(`${session.chip().name} · ${session.ms.toFixed(3)} ms (调试单步)`);
			}
			break;
		}
		case 'debug-run': {
			const bId = msg.boardId || debugBoardId || session?.boards()[0]?.id;
			if (session && bId && session.debug.available(bId)) {
				running = false;
				stopLoop();
				lastDebugStop = session.debug.run(bId, 200_000);
				publishState(`${session.chip().name} · ${session.ms.toFixed(3)} ms (${lastDebugStop})`);
			}
			break;
		}
		case 'debug-bp-add': {
			const bId = msg.boardId || debugBoardId || session?.boards()[0]?.id;
			if (bId && typeof msg.addr === 'number') {
				const addr = msg.addr >>> 0;
				const list = boardBreakpoints.get(bId) ?? [];
				if (!list.includes(addr)) {
					const next = [...list, addr].sort((a, b) => a - b);
					boardBreakpoints.set(bId, next);
					if (session?.debug.available(bId))
						session.debug.setBreakpoints(bId, next);
				}
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'debug-bp-clear': {
			const bId = msg.boardId || debugBoardId || session?.boards()[0]?.id;
			if (bId) {
				boardBreakpoints.set(bId, []);
				if (session?.debug.available(bId))
					session.debug.setBreakpoints(bId, []);
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'debug-mem': {
			const bId = msg.boardId || debugBoardId || session?.boards()[0]?.id;
			if (session && bId && session.debug.available(bId) && typeof msg.addr === 'number') {
				debugMemoryAddr = msg.addr >>> 0;
				try {
					const mem = session.debug.memory(bId, debugMemoryAddr, 64);
					debugMemoryHex = formatMemoryHex(debugMemoryAddr, mem);
				}
				catch (err) {
					debugMemoryHex = err instanceof Error ? err.message : String(err);
				}
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'get-spice-deck': {
			if (session) {
				try {
					cachedSpiceDeck = session.fidelityDeck();
				}
				catch (err) {
					cachedSpiceDeck = `* 无法生成 SPICE 网表: ${err instanceof Error ? err.message : String(err)}`;
				}
				publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
			}
			break;
		}
		case 'touch': {
			if (session && typeof msg.x === 'number' && typeof msg.y === 'number') {
				session.touch(msg.x, msg.y, Boolean(msg.down));
			}
			break;
		}
		case 'set-named-control': {
			if (msg.id && msg.control && msg.controlValue !== undefined) {
				const key = `${msg.id}:${msg.control}`;
				namedControlValues.set(key, msg.controlValue);
				try {
					session?.setNamedControl(msg.id, msg.control, msg.controlValue);
				}
				catch (err) {
					emitLog(`setNamedControl error: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'install-part-package': {
			if (msg.base64) {
				try {
					const pkg = await installPartPackageFromBase64(msg.base64, msg.name ?? 'custom-part.zip');
					emitLog(`已导入 Part 包: ${pkg.name} (${pkg.parts.map(p => p.type).join(', ')})`);
					await syncFromActiveSchematic();
					publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
				}
				catch (err) {
					const errMsg = err instanceof Error ? err.message : String(err);
					emitLog(`导入 Part 包失败: ${errMsg}`);
					publishState(errMsg, true);
				}
			}
			break;
		}
		case 'remove-part-package': {
			if (msg.name) {
				await removePartPackage(msg.name);
				emitLog(`已移除 Part 包: ${msg.name}`);
				await syncFromActiveSchematic();
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'add-storage-file': {
			if (msg.partId && msg.path) {
				const bytes = msg.base64
					? decodeBase64Bytes(msg.base64)
					: new TextEncoder().encode(msg.text ?? '');
				const list = stagedStorageFiles.get(msg.partId) ?? [];
				const next = [...list.filter(f => f.path !== msg.path), { path: msg.path, bytes }];
				stagedStorageFiles.set(msg.partId, next);
				persistStoragePrefs();
				emitLog(`已预置虚拟存储文件 ${msg.partId}: ${msg.path} (${bytes.byteLength} B)`);
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'remove-storage-file': {
			if (msg.partId && msg.path) {
				const list = stagedStorageFiles.get(msg.partId) ?? [];
				stagedStorageFiles.set(msg.partId, list.filter(f => f.path !== msg.path));
				persistStoragePrefs();
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'read-storage-files': {
			if (session && msg.partId) {
				try {
					const files = session.storageFiles(msg.partId);
					readbackStorageFiles.set(
						msg.partId,
						files.map((f) => {
							const isText = /\.(?:py|txt|json|csv|ini|toml|log|md)$/i.test(f.path);
							return {
								path: f.path,
								size: f.data.byteLength,
								...(isText ? { textPreview: new TextDecoder().decode(f.data.slice(0, 2048)) } : {}),
								base64: encodeBase64Bytes(f.data),
							};
						}),
					);
					emitLog(`读取 ${msg.partId} 存储卷: ${files.length} 个文件`);
				}
				catch (err) {
					emitLog(`读取存储卷失败: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
			}
			break;
		}
		case 'export-flash-image': {
			if (session) {
				const bId = msg.boardId || boardManager.getSelectedBoardId() || undefined;
				const img = session.flashImage(bId);
				if (img && img.byteLength > 0) {
					eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
						kind: 'flash-bin',
						filename: `litz-${bId || 'mcu'}-flash.bin`,
						bytesBase64: encodeBase64Bytes(img),
					});
				}
				else {
					emitLog('当前板卡无可导出的 Flash 镜像');
				}
			}
			break;
		}
		case 'run-ac-sweep': {
			if (session && msg.drivePart && msg.drivePin && msg.probePart && msg.probePin) {
				try {
					cachedAcSweep = session.fidelityAc({
						drive: { part: msg.drivePart, pin: msg.drivePin },
						probe: { part: msg.probePart, pin: msg.probePin },
						points: msg.points && msg.points > 4 ? msg.points : 64,
						startHz: msg.startHz && msg.startHz > 0 ? msg.startHz : 10,
						stopHz: msg.stopHz && msg.stopHz > 0 ? msg.stopHz : 1_000_000,
						sweep: msg.sweep ?? 'decade',
					});
				}
				catch (err) {
					emitLog(`AC sweep error: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
			}
			break;
		}
		case 'run-parametric-sweep': {
			if (litz && currentDiagram && msg.targetId && msg.values?.length && msg.drivePart && msg.drivePin && msg.probePart && msg.probePin) {
				try {
					const baseDoc = JSON.parse(await buildEffectiveDiagram()) as {
						parts?: Array<{ id: string; attrs?: Record<string, string> }>;
					};
					const targetComp = currentMapping?.mapped.find(m => m.litzId === msg.targetId);
					const series: Array<{ label: string; hz: number[]; magnitude: number[] }> = [];
					for (const val of msg.values.slice(0, 6)) {
						const cloned = JSON.parse(JSON.stringify(baseDoc)) as typeof baseDoc;
						const partObj = cloned.parts?.find(p => p.id === msg.targetId);
						if (partObj) {
							partObj.attrs = { ...(partObj.attrs ?? {}), value: val };
						}
						const tmp = litz.createSession({
							diagram: JSON.stringify(cloned),
							analog: true,
						});
						try {
							const ac = tmp.fidelityAc({
								drive: { part: msg.drivePart, pin: msg.drivePin },
								probe: { part: msg.probePart, pin: msg.probePin },
								points: msg.points && msg.points > 4 ? msg.points : 48,
								startHz: msg.startHz && msg.startHz > 0 ? msg.startHz : 10,
								stopHz: msg.stopHz && msg.stopHz > 0 ? msg.stopHz : 1_000_000,
								sweep: msg.sweep ?? 'decade',
							});
							series.push({ label: `${targetComp?.designator ?? msg.targetId} = ${val}`, hz: ac.hz, magnitude: ac.magnitude });
						}
						finally {
							tmp.close();
						}
					}
					cachedParametricAc = {
						targetId: msg.targetId,
						designator: targetComp?.designator ?? msg.targetId,
						series,
					};
					emitLog(`参数扫描完成: ${series.length} 条曲线`);
				}
				catch (err) {
					emitLog(`参数扫描失败: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			break;
		}
		case 'highlight-dc-op': {
			if (msg.enabled === false) {
				if (cachedDcOp)
					cachedDcOp = { ...cachedDcOp, highlighted: false };
				await clearCrossProbeMarkers();
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
				break;
			}
			if (session) {
				try {
					const op = session.fidelityOp();
					const nodes = Object.entries(op.nodes).map(([name, volts]) => ({ name, volts }));
					const parts: DcOpSummary['parts'] = [];
					const hotspots: Array<{ x: number; y: number; severity: 'error' | 'warn' | 'ok' }> = [];
					for (const [id, pins] of Object.entries(op.parts)) {
						const comp = currentMapping?.mapped.find(m => m.litzId === id);
						const vals = Object.values(pins);
						const vDiff = vals.length >= 2 ? Math.abs(Math.max(...vals) - Math.min(...vals)) : Math.abs(vals[0] ?? 0);
						let powerMw: number | undefined;
						try {
							const iAmp = session.partCurrent(id);
							if (typeof iAmp === 'number')
								powerMw = Math.abs(iAmp * vDiff) * 1000;
						}
						catch {
							// ignore
						}
						parts.push({ id, designator: comp?.designator ?? id, pins, ...(powerMw !== undefined ? { powerMw } : {}) });
						if (comp && typeof comp.x === 'number' && typeof comp.y === 'number') {
							const ratedV = comp.passiveMeta?.ratedVoltageV;
							const ratedW = comp.passiveMeta?.ratedPowerW;
							const overVolt = Boolean(ratedV && vDiff > ratedV * 0.9);
							const overPower = Boolean(ratedW && powerMw !== undefined && powerMw / 1000 > ratedW * 0.8);
							hotspots.push({
								x: comp.x,
								y: comp.y,
								severity: overVolt || overPower ? 'error' : vDiff > 3.6 ? 'warn' : 'ok',
							});
						}
					}
					cachedDcOp = { nodes, parts, highlighted: true };
					if (hotspots.length > 0)
						await highlightVoltageHotspots(hotspots);
					emitLog(`DC 工作点已计算: ${nodes.length} 节点, ${parts.length} 器件`);
				}
				catch (err) {
					emitLog(`DC 工作点失败: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
			}
			break;
		}
		case 'run-scope-fft': {
			if (litz && session && msg.probe) {
				try {
					cachedScopeFft = runScopeFft(litz, session, {
						probe: msg.probe,
						fftSize: msg.fftSize,
						hannWindow: msg.hannWindow,
					});
				}
				catch (err) {
					emitLog(`FFT error: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
			}
			break;
		}
		case 'run-scope-math': {
			if (litz && session && msg.left && msg.op) {
				try {
					cachedScopeMath = runScopeMath(litz, session, {
						left: msg.left,
						right: msg.right,
						op: msg.op,
					});
				}
				catch (err) {
					emitLog(`Scope math error: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
			}
			break;
		}
		case 'run-monte-carlo': {
			if (litz && session && msg.part && msg.pin) {
				try {
					cachedMonteCarlo = runFidelityMonteCarlo(litz, session, {
						part: msg.part,
						pin: msg.pin,
						runs: msg.runs,
						tolerancePct: msg.tolerancePct,
						seed: msg.seed,
						gaussian: msg.gaussian,
					});
				}
				catch (err) {
					emitLog(`Monte Carlo error: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
			}
			break;
		}
		case 'toggle-audio': {
			audioActive = !audioActive;
			if (session && audioActive) {
				try {
					session.startAudioCapture();
					audioSampleRate = session.audioRate();
					audioChannels = session.audioChannels();
				}
				catch (err) {
					audioActive = false;
					emitLog(`audio error: ${err instanceof Error ? err.message : String(err)}`);
				}
			}
			publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			break;
		}
		case 'run-health': {
			runHealthCheckOnCanvas();
			break;
		}
		case 'cross-probe': {
			if (msg.primitiveId) {
				await crossProbeComponents([msg.primitiveId], { zoom: true });
			}
			break;
		}
		case 'apply-writeback': {
			if (msg.primitiveId && msg.newValue !== undefined) {
				const res = await modifySchematicComponent({
					primitiveId: msg.primitiveId,
					designator: msg.designator,
					value: msg.newValue,
				});
				if (res.ok) {
					emitLog(`已写回原理图: ${res.designator} = ${msg.newValue}`);
					await syncFromActiveSchematic();
				}
				else {
					emitLog(`写回失败: ${res.error}`);
				}
			}
			break;
		}
		case 'register-part': {
			const key = (msg.cacheKey ?? '').trim();
			if (!key)
				return;
			let vendorSpice;
			if (msg.spiceText?.trim()) {
				const parsed = parseSpiceSubcircuits(msg.spiceText);
				if (parsed[0]) {
					vendorSpice = {
						libraryName: `${key}.lib`,
						libraryText: msg.spiceText,
						subcircuit: parsed[0].name,
						mapping: parsed[0].pins.map(p => [p, p] as [string, string]),
					};
				}
			}
			await savePartCacheRule({
				key,
				litzType: (msg.litzType ?? 'litz-custom').trim(),
				kind: msg.kind ?? 'analog',
				...(msg.pinMap && Object.keys(msg.pinMap).length > 0 ? { pinMap: msg.pinMap } : {}),
				...(msg.note?.trim() ? { note: msg.note.trim() } : {}),
				vendorSpice,
				fallback: msg.fallback,
			});
			emitLog(`已保存自定义器件规则: ${key}`);
			await syncFromActiveSchematic();
			publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			break;
		}
		case 'delete-custom-part': {
			const key = (msg.cacheKey ?? '').trim();
			if (!key)
				return;
			await removePartCacheRule(key);
			emitLog(`已删除自定义器件规则: ${key}`);
			await syncFromActiveSchematic();
			publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			break;
		}
		case 'export-cache': {
			eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
				kind: 'cache-json',
				filename: 'litz-part-cache.json',
				text: exportPartCacheJson(),
			});
			break;
		}
		case 'import-cache': {
			if (msg.jsonText) {
				const count = await importPartCacheJson(msg.jsonText);
				emitLog(`已导入 ${count} 条 LCSC 映射缓存`);
				await syncFromActiveSchematic();
			}
			break;
		}
		case 'connect-cli': {
			if (msg.url) {
				lastCliUrl = msg.url;
				saveStudioPrefs({ lastCliUrl });
				editorLink.connect(msg.url, msg.token ?? '');
			}
			break;
		}
		case 'disconnect-cli': {
			editorLink.disconnect();
			break;
		}
		case 'cli-build': {
			editorLink.triggerBuild(msg.boardId);
			emitLog(`已向 CLI 发送编译请求${msg.boardId ? ` (${msg.boardId})` : ''}`);
			break;
		}
		case 'cli-list-projects': {
			try {
				cachedCliProjects = await editorLink.listProjects();
				publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			}
			catch (err) {
				emitLog(`CLI 列出项目失败: ${err instanceof Error ? err.message : String(err)}`);
			}
			break;
		}
		case 'cli-save-project': {
			const name = (msg.projectName ?? 'easyeda-project').trim();
			try {
				const payload = JSON.stringify({
					diagram: JSON.parse(currentDiagram || '{}'),
					boards: boardManager.getSummaries(),
				}, null, 2);
				await editorLink.writeProject(name, payload);
				emitLog(`已保存工程到 CLI 库: ${name}`);
			}
			catch (err) {
				emitLog(`CLI 保存失败: ${err instanceof Error ? err.message : String(err)}`);
			}
			break;
		}
		case 'export-vcd': {
			if (session) {
				eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
					kind: 'vcd',
					filename: 'litz-easyeda.vcd',
					text: session.trace.vcd(),
				});
			}
			break;
		}
		case 'export-csv': {
			if (session) {
				eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
					kind: 'csv',
					filename: 'litz-scope.csv',
					text: buildScopeCsv(session.scope().probes),
				});
			}
			break;
		}
		case 'export-wav': {
			if (audioPcmChunks.length > 0) {
				const totalLen = audioPcmChunks.reduce((acc, c) => acc + c.length, 0);
				const merged = new Int16Array(totalLen);
				let offset = 0;
				for (const c of audioPcmChunks) {
					merged.set(c, offset);
					offset += c.length;
				}
				const wav = encodeWavPcm16(merged, audioSampleRate, audioChannels);
				eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
					kind: 'wav',
					filename: 'litz-audio.wav',
					bytesBase64: encodeBase64Bytes(wav),
				});
			}
			break;
		}
		case 'sync-all-pages': {
			await syncFromActiveSchematic(true);
			publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
			break;
		}
		case 'run-health-drc': {
			if (!session)
				return;
			const scope = session.scope();
			const drcDiags = await collectNativeDrcDiagnostics();
			const report = analyzeCircuitHealth(session, currentMapping, scope.probes, drcDiags);
			lastHealthReport = report;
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
			emitLog(`健康检查 + 原生 DRC 完成: ${report.summary.errors} 错误, ${report.summary.warnings} 警告`);
			publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`);
			break;
		}
		case 'export-bom-report': {
			if (currentSnapshot && currentMapping) {
				const md = buildBomReviewMarkdown(currentSnapshot, currentMapping, lastHealthReport);
				eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
					kind: 'bom-report',
					filename: 'litz-bom-review.md',
					text: md,
				});
			}
			break;
		}
		case 'install-hub-part': {
			if (msg.url) {
				try {
					const resp = await fetch(msg.url);
					if (!resp.ok)
						throw new Error(`HTTP ${resp.status}`);
					const buf = new Uint8Array(await resp.arrayBuffer());
					const pkg = await installPartPackageFromBase64(encodeBase64Bytes(buf), msg.name ?? 'hub-part.zip');
					emitLog(`已从 Litz Hub 安装 Part 包: ${pkg.name} (${pkg.parts.map(p => p.type).join(', ')})`);
					await syncFromActiveSchematic();
					publishState(session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪');
				}
				catch (err) {
					const errMsg = err instanceof Error ? err.message : String(err);
					emitLog(`从 Hub 安装 Part 包失败: ${errMsg}`);
					publishState(errMsg, true);
				}
			}
			break;
		}
		case 'export-litz-project': {
			const chip = session?.chip().name ?? 'esp32c3';
			eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
				kind: 'litz-project',
				filename: 'diagram.json',
				text: currentDiagram,
				toml: buildLitzToml(chip, firmwareName),
			});
			break;
		}
	}
}
