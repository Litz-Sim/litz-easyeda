import type { DecodeRecord, FidelityAc, ProbeRecord, StopWord } from '@litz-sim/litz';
import type { BoardSlotSummary, FirmwareImageKind } from '../boardManager.ts';
import type { CachedPartRule, FallbackStubKind } from '../cache.ts';
import type { EditorLinkProject, EditorLinkStatus } from '../editorLink.ts';
import type { HealthReport } from '../health.ts';
import type { MappedComponentSummary, UnmappedComponentSummary } from '../mapper.ts';
import type { InjectedParasiticSummary } from '../parasitics.ts';
import type { PartPackageSummary } from '../partPackages.ts';
import type { RuntimeMode } from '../python.ts';
import type { MonteCarloReport, ScopeFftReport, ScopeMathReport } from '../wasmAbi.ts';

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

export interface SimStateDelta extends Partial<SimStatePayload> {
	delta: true;
}

export interface SimStatePayload {
	status: string;
	error?: boolean;
	running: boolean;
	profilerEnabled: boolean;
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

export interface PythonPlan {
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

export interface SimCmdMessage {
	cmd?: string;
	analog?: boolean;
	parasitics?: boolean;
	profiler?: boolean;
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
}
