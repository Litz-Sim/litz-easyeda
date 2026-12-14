import type { DecodeRecord, FidelityAc, ProbeRecord } from '@litz-sim/litz';
import type { BoardSlotSummary, FirmwareImageKind } from '../../src/boardManager';
import type { CachedPartRule } from '../../src/cache';
import type {
	DcOpSummary,
	DebugSnapshot,
	NamedControlItem,
	ParametricSweepResult,
	SimDisplayFrame,
	SimStatePayload,
	StoragePartInfo,
} from '../../src/engine';
import type { HealthReport } from '../../src/health';
import type { MappedComponentSummary, UnmappedComponentSummary } from '../../src/mapper';
import type { PartPackageSummary } from '../../src/partPackages';
import type { RuntimeMode } from '../../src/python';
import type { MonteCarloReport, ScopeFftReport, ScopeMathReport } from '../../src/wasmAbi';
import { LITZ_BUILTIN_CATALOG, suggestPinMap } from '../../src/catalog';

interface EdaBus {
	publish: (topic: string, message: unknown) => void;
	subscribe: (topic: string, cb: (message: unknown) => void) => unknown;
}

declare const eda: { sys_MessageBus?: EdaBus } | undefined;

declare global {
	interface Window {
		__litzLog?: (msg: string) => void;
	}
}

function log(msg: string): void {
	window.__litzLog?.(msg);
}

const dirtyPill = document.querySelector<HTMLButtonElement>('#dirty-pill')!;
const solverPill = document.querySelector<HTMLSpanElement>('#solver-pill')!;
const btnBoardsShortcut = document.querySelector<HTMLButtonElement>('#btn-boards-shortcut')!;
const parasiticsToggle = document.querySelector<HTMLInputElement>('#parasitics')!;
const speedSelect = document.querySelector<HTMLSelectElement>('#speed')!;
const runBtn = document.querySelector<HTMLButtonElement>('#run')!;
const stepTickBtn = document.querySelector<HTMLButtonElement>('#step-tick')!;
const step1msBtn = document.querySelector<HTMLButtonElement>('#step-1ms')!;
const resetBtn = document.querySelector<HTMLButtonElement>('#reset')!;
const audioBtn = document.querySelector<HTMLButtonElement>('#audio-btn')!;
const btnOpenCustomParts = document.querySelector<HTMLButtonElement>('#btn-open-custom-parts')!;
const cliPill = document.querySelector<HTMLSpanElement>('#cli-pill')!;
const statusEl = document.querySelector<HTMLSpanElement>('#status')!;
const ioBarEl = document.querySelector<HTMLDivElement>('#io-bar')!;
const displayCanvas = document.querySelector<HTMLCanvasElement>('#display-canvas')!;

const probeBarEl = document.querySelector<HTMLDivElement>('#probe-bar')!;
const cursorReadoutEl = document.querySelector<HTMLSpanElement>('#cursor-readout')!;
const probeForm = document.querySelector<HTMLFormElement>('#probe-form')!;
const probePointInput = document.querySelector<HTMLInputElement>('#probe-point')!;
const probeCandidatesEl = document.querySelector<HTMLDataListElement>('#probe-candidates')!;
const probeFromSelBtn = document.querySelector<HTMLButtonElement>('#probe-from-sel')!;
const scopeViewportEl = document.querySelector<HTMLDivElement>('#scope-viewport')!;
const scopeSpacerEl = document.querySelector<HTMLDivElement>('#scope-spacer')!;
const scopeCanvas = document.querySelector<HTMLCanvasElement>('#scope')!;
const scopeMetaEl = document.querySelector<HTMLSpanElement>('#scope-meta')!;
const scopeZoomOutBtn = document.querySelector<HTMLButtonElement>('#scope-zoom-out')!;
const scopeSpanEl = document.querySelector<HTMLSpanElement>('#scope-span')!;
const scopeZoomInBtn = document.querySelector<HTMLButtonElement>('#scope-zoom-in')!;
const scopeFitBtn = document.querySelector<HTMLButtonElement>('#scope-fit')!;
const scopeFollowBtn = document.querySelector<HTMLButtonElement>('#scope-follow')!;
const scopeLockRefBtn = document.querySelector<HTMLButtonElement>('#scope-lock-ref')!;

const serialSubtabsEl = document.querySelector<HTMLDivElement>('#serial-subtabs')!;
const serialEl = document.querySelector<HTMLPreElement>('#serial')!;
const serialPlotCanvas = document.querySelector<HTMLCanvasElement>('#serial-plot')!;
const toggleSerialPlotBtn = document.querySelector<HTMLButtonElement>('#toggle-serial-plot')!;
const boardSelect = document.querySelector<HTMLSelectElement>('#board-select')!;
const clearSerialBtn = document.querySelector<HTMLButtonElement>('#clear-serial')!;
const serialForm = document.querySelector<HTMLFormElement>('#serial-form')!;
const serialInput = document.querySelector<HTMLInputElement>('#serial-input')!;

const boardsListEl = document.querySelector<HTMLDivElement>('#boards-list')!;
const badgeBoardsEl = document.querySelector<HTMLSpanElement>('#badge-boards')!;
const storagePanelEl = document.querySelector<HTMLDivElement>('#storage-panel')!;
const storageListEl = document.querySelector<HTMLDivElement>('#storage-list')!;
const btnExportFlash = document.querySelector<HTMLButtonElement>('#btn-export-flash')!;
const codeFileTitleEl = document.querySelector<HTMLSpanElement>('#code-file-title')!;
const codeSaveBtn = document.querySelector<HTMLButtonElement>('#code-save-btn')!;
const codeRunBtn = document.querySelector<HTMLButtonElement>('#code-run-btn')!;
const codeExportBtn = document.querySelector<HTMLButtonElement>('#code-export-btn')!;
const codeEditorEl = document.querySelector<HTMLTextAreaElement>('#code-editor')!;

const screenMetaEl = document.querySelector<HTMLSpanElement>('#screen-meta')!;
const screenZoomOutBtn = document.querySelector<HTMLButtonElement>('#screen-zoom-out')!;
const screenZoomLabelEl = document.querySelector<HTMLSpanElement>('#screen-zoom-label')!;
const screenZoomInBtn = document.querySelector<HTMLButtonElement>('#screen-zoom-in')!;
const screenZoomFitBtn = document.querySelector<HTMLButtonElement>('#screen-zoom-fit')!;
const screenStageEl = document.querySelector<HTMLDivElement>('#screen-stage')!;
const screenCanvas = document.querySelector<HTMLCanvasElement>('#screen-canvas')!;

const decoderForm = document.querySelector<HTMLFormElement>('#decoder-form')!;
const decoderSpecInput = document.querySelector<HTMLInputElement>('#decoder-spec')!;
const decodeListEl = document.querySelector<HTMLDivElement>('#decode-list')!;
const badgeDecodeEl = document.querySelector<HTMLSpanElement>('#badge-decode')!;
const badgeHealthEl = document.querySelector<HTMLSpanElement>('#badge-health')!;
const badgeUnmappedEl = document.querySelector<HTMLSpanElement>('#badge-unmapped')!;

const debugBoardSelect = document.querySelector<HTMLSelectElement>('#debug-board-select')!;
const debugStepBtn = document.querySelector<HTMLButtonElement>('#debug-step-btn')!;
const debugRunBtn = document.querySelector<HTMLButtonElement>('#debug-run-btn')!;
const debugBpInput = document.querySelector<HTMLInputElement>('#debug-bp-input')!;
const debugBpAddBtn = document.querySelector<HTMLButtonElement>('#debug-bp-add')!;
const debugBpClearBtn = document.querySelector<HTMLButtonElement>('#debug-bp-clear')!;
const debugMemInput = document.querySelector<HTMLInputElement>('#debug-mem-input')!;
const debugMemBtn = document.querySelector<HTMLButtonElement>('#debug-mem-btn')!;
const debugRegsEl = document.querySelector<HTMLPreElement>('#debug-regs')!;
const debugDisasmEl = document.querySelector<HTMLPreElement>('#debug-disasm')!;

const btnRunHealth = document.querySelector<HTMLButtonElement>('#btn-run-health')!;
const btnRunHealthDrc = document.querySelector<HTMLButtonElement>('#btn-run-health-drc')!;
const btnDcOp = document.querySelector<HTMLButtonElement>('#btn-dc-op')!;
const btnSpiceDeck = document.querySelector<HTMLButtonElement>('#btn-spice-deck')!;
const btnExportBom = document.querySelector<HTMLButtonElement>('#btn-export-bom')!;
const parasiticSummaryEl = document.querySelector<HTMLSpanElement>('#parasitic-summary')!;
const acDriveInput = document.querySelector<HTMLInputElement>('#ac-drive')!;
const acProbeInput = document.querySelector<HTMLInputElement>('#ac-probe')!;
const acStartInput = document.querySelector<HTMLInputElement>('#ac-start')!;
const acStopInput = document.querySelector<HTMLInputElement>('#ac-stop')!;
const acSweepSelect = document.querySelector<HTMLSelectElement>('#ac-sweep')!;
const btnRunAc = document.querySelector<HTMLButtonElement>('#btn-run-ac')!;
const paramTargetSelect = document.querySelector<HTMLSelectElement>('#param-target')!;
const paramValuesInput = document.querySelector<HTMLInputElement>('#param-values')!;
const btnRunParam = document.querySelector<HTMLButtonElement>('#btn-run-param')!;
const fftProbeInput = document.querySelector<HTMLInputElement>('#fft-probe')!;
const fftSizeSelect = document.querySelector<HTMLSelectElement>('#fft-size')!;
const fftHannToggle = document.querySelector<HTMLInputElement>('#fft-hann')!;
const btnRunFft = document.querySelector<HTMLButtonElement>('#btn-run-fft')!;
const mathLeftInput = document.querySelector<HTMLInputElement>('#math-left')!;
const mathOpSelect = document.querySelector<HTMLSelectElement>('#math-op')!;
const mathRightInput = document.querySelector<HTMLInputElement>('#math-right')!;
const btnRunMath = document.querySelector<HTMLButtonElement>('#btn-run-math')!;
const mcPointInput = document.querySelector<HTMLInputElement>('#mc-point')!;
const mcRunsInput = document.querySelector<HTMLInputElement>('#mc-runs')!;
const mcTolInput = document.querySelector<HTMLInputElement>('#mc-tol')!;
const btnRunMc = document.querySelector<HTMLButtonElement>('#btn-run-mc')!;
const bodeCanvas = document.querySelector<HTMLCanvasElement>('#bode-canvas')!;
const healthContentEl = document.querySelector<HTMLDivElement>('#health-content')!;

const mapperSummaryEl = document.querySelector<HTMLSpanElement>('#mapper-summary')!;
const btnMapperSync = document.querySelector<HTMLButtonElement>('#btn-mapper-sync')!;
const btnSyncAllPages = document.querySelector<HTMLButtonElement>('#btn-sync-all-pages')!;
const btnMapperCustomParts = document.querySelector<HTMLButtonElement>('#btn-mapper-custom-parts')!;
const mapperListEl = document.querySelector<HTMLDivElement>('#mapper-list')!;

const cpModalEl = document.querySelector<HTMLDivElement>('#custom-part-modal')!;
const cpImportZip = document.querySelector<HTMLInputElement>('#cp-import-zip')!;
const cpImportFile = document.querySelector<HTMLInputElement>('#cp-import-file')!;
const cpExportBtn = document.querySelector<HTMLButtonElement>('#cp-export-btn')!;
const cpCloseBtn = document.querySelector<HTMLButtonElement>('#cp-close-btn')!;
const cpSearchInput = document.querySelector<HTMLInputElement>('#cp-search')!;
const cpNewBtn = document.querySelector<HTMLButtonElement>('#cp-new-btn')!;
const cpListEl = document.querySelector<HTMLDivElement>('#cp-list')!;
const cpForm = document.querySelector<HTMLFormElement>('#cp-form')!;
const cpKeyInput = document.querySelector<HTMLInputElement>('#cp-key')!;
const cpTypeInput = document.querySelector<HTMLInputElement>('#cp-type')!;
const cpTypePresets = document.querySelector<HTMLDataListElement>('#cp-type-presets')!;
const cpKindSelect = document.querySelector<HTMLSelectElement>('#cp-kind')!;
const cpFallbackSelect = document.querySelector<HTMLSelectElement>('#cp-fallback')!;
const cpPinMapInput = document.querySelector<HTMLInputElement>('#cp-pinmap')!;
const cpAutoPinmapBtn = document.querySelector<HTMLButtonElement>('#cp-auto-pinmap')!;
const cpSpiceInput = document.querySelector<HTMLTextAreaElement>('#cp-spice')!;
const cpNoteInput = document.querySelector<HTMLInputElement>('#cp-note')!;
const cpHubUrlInput = document.querySelector<HTMLInputElement>('#cp-hub-url')!;
const cpHubInstallBtn = document.querySelector<HTMLButtonElement>('#cp-hub-install')!;
const cpResetBtn = document.querySelector<HTMLButtonElement>('#cp-reset-btn')!;

const cliForm = document.querySelector<HTMLFormElement>('#cli-form')!;
const cliUrlInput = document.querySelector<HTMLInputElement>('#cli-url')!;
const cliTokenInput = document.querySelector<HTMLInputElement>('#cli-token')!;
const cliPresetMcpBtn = document.querySelector<HTMLButtonElement>('#cli-preset-mcp')!;
const cliPresetCliBtn = document.querySelector<HTMLButtonElement>('#cli-preset-cli')!;
const cliBuildBtn = document.querySelector<HTMLButtonElement>('#cli-build-btn')!;
const cliSaveBtn = document.querySelector<HTMLButtonElement>('#cli-save-btn')!;
const cliDisconnectBtn = document.querySelector<HTMLButtonElement>('#cli-disconnect-btn')!;
const clearLogBtn = document.querySelector<HTMLButtonElement>('#clear-log')!;
const bootLogEl = document.querySelector<HTMLPreElement>('#boot-log')!;

const serialBuffers = new Map<string, string>();
const serialUnread = new Set<string>();
let activeSerialTab = '__all__';
let lastSerialBoardsKey = '';
let showSerialPlot = false;
const serialPlotSeries: number[][] = [];

// Dirty-key caches to prevent 33ms DOM teardown / UI twitching
let lastIoKey = '';
let lastProbeBarStructKey = '';
let lastBoardsRenderKey = '';
let lastStorageRenderKey = '';
let lastProbeCandidatesKey = '';
let lastDecodesKey = '';
let lastHealthRenderKey = '';
let lastMapperRenderKey = '';
let lastCustomPartsRenderKey = '';
let lastDebugRenderKey = '';
let lastParamTargetKey = '';
let lastSpeedHydrated = false;
let lastCliUrlHydrated = false;

// Smooth Waveform state (Editor-aligned)
const SCOPE_GUTTER_W = 110;
const SCOPE_AXIS_H = 22;
const SCOPE_ZOOM_STEP = 1.6;
const SCOPE_MIN_SPAN_NS = 1_000;
const SCOPE_MAX_SPAN_NS = 60_000_000_000;
let scopeSpanNs = 20_000_000;
let scopeFollow = true;
let cursorT1Ns: number | null = null;
let cursorT2Ns: number | null = null;
let hoverX: number | null = null;
let hoverY: number | null = null;
let lockedRefProbes: ProbeRecord[] | null = null;
let lastProbes: ProbeRecord[] = [];
let lastDecodes: DecodeRecord[] = [];
let lastMs = 0;

// Screen / Touch state
let screenZoom: 'fit' | number = 'fit';
let screenHasFrame = false;
let screenTouchDown = false;
let screenHasTouch = false;

// Real-time Web Audio playback state
let audioCtx: AudioContext | null = null;
let nextAudioTime = 0;

// Misc UI state
let currentSelectedBoardId: string | null = null;
let cachedCustomParts: CachedPartRule[] = [];
let cachedPartPackages: PartPackageSummary[] = [];
let selectedCustomPartKey = '';
let latestUnmapped: UnmappedComponentSummary[] = [];
let currentCustomTargetPins: Array<{ number: string; name: string }> = [];
let latestBoardSlots: BoardSlotSummary[] = [];
let activeCodeTarget: { boardId: string; kind: 'file' | 'asm'; name: string } | null = null;
let codeDirty = false;
let dcOpHighlighted = false;

function setStatus(text: string, error = false): void {
	statusEl.textContent = text;
	statusEl.classList.toggle('error', error);
}

function sendCmd(payload: Record<string, unknown>): void {
	eda?.sys_MessageBus?.publish('litz:sim-cmd', payload);
}

function downloadTextFile(filename: string, text: string): void {
	const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.click();
	URL.revokeObjectURL(url);
}

function downloadBase64Binary(filename: string, b64: string, mime = 'application/octet-stream'): void {
	const bin = atob(b64);
	const arr = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++)
		arr[i] = bin.charCodeAt(i);
	const blob = new Blob([arr], { type: mime });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.click();
	URL.revokeObjectURL(url);
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
	const bytes = new Uint8Array(buf);
	let bin = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(bin);
}

function switchTab(tabName: string): void {
	document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
		btn.classList.toggle('active', btn.dataset.tab === tabName);
	});
	document.querySelectorAll<HTMLDivElement>('.tab-panel').forEach((panel) => {
		panel.classList.toggle('active', panel.id === `tab-${tabName}`);
	});
	if (tabName === 'screen')
		applyScreenZoom();
}

document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
	btn.addEventListener('click', () => {
		if (btn.dataset.tab)
			switchTab(btn.dataset.tab);
	});
});

cliPill.addEventListener('click', () => switchTab('cli'));

// --- Real-time Web Audio API ---
function playLiveAudioChunk(b64: string, sampleRate: number, channels: number): void {
	try {
		const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
		if (!AudioCtor)
			return;
		if (!audioCtx) {
			audioCtx = new AudioCtor({ sampleRate: sampleRate || 48000 });
			nextAudioTime = audioCtx.currentTime + 0.04;
		}
		if (audioCtx.state === 'suspended')
			void audioCtx.resume();

		const bin = atob(b64);
		const bytes = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++)
			bytes[i] = bin.charCodeAt(i);
		const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
		const ch = Math.max(1, channels);
		const frames = Math.floor(pcm.length / ch);
		if (frames <= 0)
			return;

		const buffer = audioCtx.createBuffer(ch, frames, sampleRate || audioCtx.sampleRate);
		for (let c = 0; c < ch; c++) {
			const data = buffer.getChannelData(c);
			for (let i = 0; i < frames; i++) {
				data[i] = pcm[i * ch + c] / 32768;
			}
		}
		const src = audioCtx.createBufferSource();
		src.buffer = buffer;
		src.connect(audioCtx.destination);

		const now = audioCtx.currentTime;
		if (nextAudioTime < now)
			nextAudioTime = now + 0.02;
		src.start(nextAudioTime);
		nextAudioTime += buffer.duration;
	}
	catch {
		// ignore audio decode failures
	}
}

// --- IO Bar + Named Controls (setNamedControl) ---
function renderIoBar(state: SimStatePayload): void {
	const controls: NamedControlItem[] = state.namedControls ?? [];
	const ioKey = [
		state.leds.map(l => l.id).join(','),
		state.buttons.map(b => b.id).join(','),
		state.pots.map(p => p.id).join(','),
		controls.map(c => `${c.id}:${c.control}`).join(','),
	].join('|');

	if (ioKey !== lastIoKey) {
		lastIoKey = ioKey;
		const items = Array.from(ioBarEl.children).filter(el => el !== displayCanvas);
		for (const el of items)
			el.remove();

		for (const led of state.leds) {
			const span = document.createElement('span');
			span.className = 'io-item';
			span.innerHTML = `<span class="led-dot" data-dot="${led.id}"></span><span>${led.designator}</span>`;
			ioBarEl.appendChild(span);
		}
		for (const btn of state.buttons) {
			const pressBtn = document.createElement('button');
			pressBtn.type = 'button';
			pressBtn.textContent = `按住 ${btn.designator}`;
			pressBtn.style.cssText = 'padding:2px 7px;font-size:11px;';
			pressBtn.addEventListener('pointerdown', () => sendCmd({ cmd: 'press-button', id: btn.id, pressed: true }));
			pressBtn.addEventListener('pointerup', () => sendCmd({ cmd: 'press-button', id: btn.id, pressed: false }));
			pressBtn.addEventListener('pointerleave', () => sendCmd({ cmd: 'press-button', id: btn.id, pressed: false }));
			ioBarEl.appendChild(pressBtn);
		}
		for (const pot of state.pots) {
			const wrap = document.createElement('label');
			wrap.className = 'io-item';
			wrap.textContent = `${pot.designator} `;
			const slider = document.createElement('input');
			slider.type = 'range';
			slider.min = '0';
			slider.max = '1000';
			slider.value = String(pot.value);
			slider.style.width = '75px';
			slider.addEventListener('input', () => {
				sendCmd({ cmd: 'set-pot', id: pot.id, value: Number(slider.value) });
			});
			wrap.appendChild(slider);
			ioBarEl.appendChild(wrap);
		}
		for (const ctrl of controls) {
			if (ctrl.control === 'power') {
				const pBtn = document.createElement('button');
				pBtn.type = 'button';
				pBtn.dataset.ncPower = ctrl.id;
				const isOn = ctrl.value !== 'off';
				pBtn.className = isOn ? 'active' : 'danger';
				pBtn.style.cssText = 'padding:2px 7px;font-size:10.5px;';
				pBtn.textContent = `${ctrl.label}: ${isOn ? 'ON' : 'OFF'}`;
				pBtn.addEventListener('click', () => {
					const curOn = pBtn.dataset.state !== 'off';
					const nextVal = curOn ? 'off' : 'on';
					pBtn.dataset.state = nextVal;
					sendCmd({ cmd: 'set-named-control', id: ctrl.id, control: 'power', controlValue: nextVal });
				});
				pBtn.dataset.state = isOn ? 'on' : 'off';
				ioBarEl.appendChild(pBtn);
			}
			else {
				const wrap = document.createElement('label');
				wrap.className = 'io-item';
				const lbl = document.createElement('span');
				lbl.textContent = ctrl.label;
				const slider = document.createElement('input');
				slider.type = 'range';
				slider.min = String(ctrl.min ?? 0);
				slider.max = String(ctrl.max ?? 100);
				slider.step = String(ctrl.step ?? 0.5);
				slider.value = String(ctrl.value);
				slider.style.width = '68px';
				const valSpan = document.createElement('span');
				valSpan.dataset.ncReadout = `${ctrl.id}:${ctrl.control}`;
				valSpan.style.cssText = 'font-family:ui-monospace,monospace;font-size:10.5px;min-width:42px;';
				valSpan.textContent = `${ctrl.value}${ctrl.unit ?? ''}`;
				slider.addEventListener('input', () => {
					valSpan.textContent = `${slider.value}${ctrl.unit ?? ''}`;
					sendCmd({ cmd: 'set-named-control', id: ctrl.id, control: ctrl.control, controlValue: Number(slider.value) });
				});
				wrap.appendChild(lbl);
				wrap.appendChild(slider);
				wrap.appendChild(valSpan);
				ioBarEl.appendChild(wrap);
			}
		}
	}

	for (const led of state.leds) {
		const dot = ioBarEl.querySelector<HTMLElement>(`[data-dot="${led.id}"]`);
		if (dot)
			dot.classList.toggle('on', led.on);
	}
	for (const ctrl of controls) {
		if (ctrl.control === 'power') {
			const pBtn = ioBarEl.querySelector<HTMLButtonElement>(`[data-nc-power="${ctrl.id}"]`);
			if (pBtn) {
				const isOn = ctrl.value !== 'off';
				pBtn.dataset.state = isOn ? 'on' : 'off';
				pBtn.className = isOn ? 'active' : 'danger';
				pBtn.textContent = `${ctrl.label}: ${isOn ? 'ON' : 'OFF'}`;
			}
		}
	}
}

// --- Display & Screen/Touch Tab ---
function applyScreenZoom(): void {
	if (!screenHasFrame)
		return;
	const w = screenCanvas.width;
	const h = screenCanvas.height;
	if (screenZoom === 'fit') {
		const rect = screenStageEl.getBoundingClientRect();
		const availW = Math.max(80, rect.width - 24);
		const availH = Math.max(80, rect.height - 24);
		const scale = Math.max(0.25, Math.min(availW / w, availH / h, 4));
		screenCanvas.style.width = `${Math.round(w * scale)}px`;
		screenCanvas.style.height = `${Math.round(h * scale)}px`;
		screenZoomLabelEl.textContent = '适应';
	}
	else {
		screenCanvas.style.width = `${Math.round(w * screenZoom)}px`;
		screenCanvas.style.height = `${Math.round(h * screenZoom)}px`;
		screenZoomLabelEl.textContent = `${screenZoom}x`;
	}
}

function renderDisplayFrame(frame?: SimDisplayFrame, hasTouch = false): void {
	screenHasTouch = hasTouch;
	if (!frame)
		return;
	screenHasFrame = true;
	displayCanvas.classList.add('visible');
	if (displayCanvas.width !== frame.width || displayCanvas.height !== frame.height) {
		displayCanvas.width = frame.width;
		displayCanvas.height = frame.height;
	}
	if (screenCanvas.width !== frame.width || screenCanvas.height !== frame.height) {
		screenCanvas.width = frame.width;
		screenCanvas.height = frame.height;
	}

	const bin = atob(frame.rgbaBase64);
	for (const cvs of [displayCanvas, screenCanvas]) {
		const ctx = cvs.getContext('2d');
		if (!ctx)
			continue;
		const imgData = ctx.createImageData(frame.width, frame.height);
		for (let i = 0; i < bin.length && i < imgData.data.length; i++) {
			imgData.data[i] = bin.charCodeAt(i);
		}
		ctx.putImageData(imgData, 0, 0);
	}
	screenMetaEl.textContent = `${frame.width} × ${frame.height}${screenHasTouch ? ' · 支持触摸' : ''}`;
	applyScreenZoom();
}

displayCanvas.addEventListener('click', () => switchTab('screen'));

function touchCode(offset: number, extent: number): number {
	if (extent <= 0)
		return 0;
	const norm = Math.max(0, Math.min(1, offset / extent));
	return Math.round(norm * 4095);
}

function emitScreenTouch(ev: PointerEvent, down: boolean): void {
	if (!screenHasFrame)
		return;
	const rect = screenCanvas.getBoundingClientRect();
	const x = touchCode(ev.clientX - rect.left, rect.width);
	const y = touchCode(ev.clientY - rect.top, rect.height);
	sendCmd({ cmd: 'touch', x, y, down });
}

screenCanvas.addEventListener('pointerdown', (ev) => {
	if (!screenHasFrame)
		return;
	screenTouchDown = true;
	screenCanvas.setPointerCapture?.(ev.pointerId);
	emitScreenTouch(ev, true);
});
screenCanvas.addEventListener('pointermove', (ev) => {
	if (!screenTouchDown)
		return;
	emitScreenTouch(ev, true);
});
screenCanvas.addEventListener('pointerup', (ev) => {
	if (!screenTouchDown)
		return;
	screenTouchDown = false;
	emitScreenTouch(ev, false);
});
screenCanvas.addEventListener('pointercancel', (ev) => {
	if (!screenTouchDown)
		return;
	screenTouchDown = false;
	emitScreenTouch(ev, false);
});
screenCanvas.addEventListener('dblclick', () => {
	screenZoom = screenZoom === 'fit' ? 2 : 'fit';
	applyScreenZoom();
});
screenZoomOutBtn.addEventListener('click', () => {
	const cur = screenZoom === 'fit' ? 2 : screenZoom;
	screenZoom = Math.max(0.5, Number((cur / 1.5).toFixed(2)));
	applyScreenZoom();
});
screenZoomInBtn.addEventListener('click', () => {
	const cur = screenZoom === 'fit' ? 1 : screenZoom;
	screenZoom = Math.min(6, Number((cur * 1.5).toFixed(2)));
	applyScreenZoom();
});
screenZoomFitBtn.addEventListener('click', () => {
	screenZoom = 'fit';
	applyScreenZoom();
});

// --- Code Editor + Multi-Board + Virtual Storage ---
function updateCodeEditorHeader(): void {
	if (!activeCodeTarget) {
		codeFileTitleEl.textContent = '未打开文件 · 请在左侧选择或新建脚本';
		codeFileTitleEl.classList.remove('dirty');
		codeSaveBtn.disabled = true;
		codeRunBtn.disabled = true;
		codeExportBtn.disabled = true;
		return;
	}
	codeFileTitleEl.textContent = `${activeCodeTarget.boardId}/${activeCodeTarget.name}${codeDirty ? ' * (未保存)' : ''}`;
	codeFileTitleEl.classList.toggle('dirty', codeDirty);
	codeSaveBtn.disabled = false;
	codeRunBtn.disabled = false;
	codeExportBtn.disabled = false;
}

function openCodeTarget(boardId: string, kind: 'file' | 'asm', name: string, text: string): void {
	activeCodeTarget = { boardId, kind, name };
	codeEditorEl.value = text;
	codeDirty = false;
	updateCodeEditorHeader();
	lastBoardsRenderKey = '';
	renderBoardsTab(latestBoardSlots, currentSelectedBoardId);
}

function saveActiveCode(restart: boolean): void {
	if (!activeCodeTarget)
		return;
	if (activeCodeTarget.kind === 'asm') {
		sendCmd({
			cmd: 'save-board-asm',
			boardId: activeCodeTarget.boardId,
			asmSource: codeEditorEl.value,
			restart,
		});
	}
	else {
		sendCmd({
			cmd: 'save-board-file',
			boardId: activeCodeTarget.boardId,
			name: activeCodeTarget.name,
			text: codeEditorEl.value,
			restart,
		});
	}
	codeDirty = false;
	updateCodeEditorHeader();
}

function syncCodeEditorOnState(slots: BoardSlotSummary[]): void {
	latestBoardSlots = slots;
	if (activeCodeTarget) {
		const slot = slots.find(s => s.boardId === activeCodeTarget?.boardId);
		if (!slot) {
			activeCodeTarget = null;
			codeEditorEl.value = '';
			codeDirty = false;
			updateCodeEditorHeader();
		}
		else if (activeCodeTarget.kind === 'asm') {
			if (!codeDirty && codeEditorEl.value !== (slot.asmSource ?? '')) {
				codeEditorEl.value = slot.asmSource ?? '';
			}
		}
		else {
			const file = slot.files.find(f => f.name === activeCodeTarget?.name);
			if (!file) {
				activeCodeTarget = null;
				codeEditorEl.value = '';
				codeDirty = false;
				updateCodeEditorHeader();
			}
			else if (!codeDirty && codeEditorEl.value !== file.text) {
				codeEditorEl.value = file.text;
			}
		}
	}

	if (!activeCodeTarget) {
		for (const slot of slots) {
			const entry = slot.entryFile ? slot.files.find(f => f.name === slot.entryFile) : slot.files[0];
			if (entry) {
				activeCodeTarget = { boardId: slot.boardId, kind: 'file', name: entry.name };
				codeEditorEl.value = entry.text;
				codeDirty = false;
				updateCodeEditorHeader();
				break;
			}
			if (slot.supportsAsm && slot.runtime === 'native') {
				activeCodeTarget = { boardId: slot.boardId, kind: 'asm', name: 'program.asm' };
				codeEditorEl.value = slot.asmSource ?? '';
				codeDirty = false;
				updateCodeEditorHeader();
				break;
			}
		}
	}
}

function renderBoardsTab(slots: BoardSlotSummary[], selectedId: string | null): void {
	badgeBoardsEl.textContent = String(slots.length);
	const activeKey = activeCodeTarget ? `${activeCodeTarget.boardId}:${activeCodeTarget.kind}:${activeCodeTarget.name}` : '';
	const renderKey = `${JSON.stringify(slots)}|${String(selectedId)}|${activeKey}`;
	if (renderKey === lastBoardsRenderKey)
		return;
	lastBoardsRenderKey = renderKey;

	if (slots.length === 0) {
		boardsListEl.innerHTML = '<div class="card-detail">当前原理图未检测到 MCU 开发板。</div>';
		return;
	}

	boardsListEl.innerHTML = '';
	const makeUploadLabel = (text: string, boardId: string, imageKind: FirmwareImageKind, accept: string) => {
		const lbl = document.createElement('label');
		lbl.className = 'btn';
		lbl.style.cssText = 'padding:2px 6px;font-size:10.5px;';
		lbl.textContent = text;
		const inp = document.createElement('input');
		inp.type = 'file';
		inp.accept = accept;
		inp.hidden = true;
		inp.addEventListener('change', async () => {
			const f = inp.files?.[0];
			if (!f)
				return;
			const bytes = Array.from(new Uint8Array(await f.arrayBuffer()));
			sendCmd({ cmd: 'set-board-firmware', boardId, imageKind, name: f.name, bytes });
		});
		lbl.appendChild(inp);
		return lbl;
	};

	for (const slot of slots) {
		const isSelected = slot.boardId === selectedId;
		const card = document.createElement('div');
		card.className = `card ${isSelected ? 'warn' : ''}`;
		const head = document.createElement('div');
		head.className = 'card-head';

		const titleWrap = document.createElement('div');
		titleWrap.style.cssText = 'display:flex;align-items:center;gap:5px;flex-wrap:wrap;';
		const idBadge = document.createElement('span');
		idBadge.className = 'probe-pill';
		idBadge.style.cssText = 'border-color:var(--accent);color:var(--accent);';
		idBadge.textContent = `board id: ${slot.boardId}`;
		const copyFlagBtn = document.createElement('button');
		copyFlagBtn.type = 'button';
		copyFlagBtn.style.cssText = 'padding:2px 5px;font-size:10px;';
		copyFlagBtn.title = `复制 litz build --board ${slot.boardId}`;
		copyFlagBtn.textContent = `复制 --board ${slot.boardId}`;
		copyFlagBtn.addEventListener('click', () => {
			void navigator.clipboard?.writeText(`--board ${slot.boardId}`);
			copyFlagBtn.textContent = '已复制';
			setTimeout(() => {
				copyFlagBtn.textContent = `复制 --board ${slot.boardId}`;
			}, 1200);
		});
		const infoSpan = document.createElement('span');
		infoSpan.textContent = `${slot.designator !== slot.boardId ? `${slot.designator} · ` : ''}${slot.chipType}`;
		titleWrap.appendChild(idBadge);
		titleWrap.appendChild(copyFlagBtn);
		titleWrap.appendChild(infoSpan);
		head.appendChild(titleWrap);

		if (!isSelected) {
			const selBtn = document.createElement('button');
			selBtn.type = 'button';
			selBtn.style.cssText = 'padding:2px 6px;font-size:10.5px;';
			selBtn.textContent = '设为 CLI 目标';
			selBtn.addEventListener('click', () => sendCmd({ cmd: 'select-board', boardId: slot.boardId }));
			head.appendChild(selBtn);
		}
		card.appendChild(head);

		const runtimeRow = document.createElement('div');
		runtimeRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;';
		const runtimeSeg = document.createElement('div');
		runtimeSeg.className = 'runtime-seg';
		const runtimeOptions: Array<{ mode: RuntimeMode; label: string; enabled: boolean }> = [
			{ mode: 'native', label: 'Native / 固件', enabled: true },
			{ mode: 'micropython', label: 'MicroPython', enabled: slot.supportsMicroPython },
			{ mode: 'circuitpython', label: 'CircuitPython', enabled: slot.supportsCircuitPython },
		];
		for (const opt of runtimeOptions) {
			if (!opt.enabled)
				continue;
			const rBtn = document.createElement('button');
			rBtn.type = 'button';
			rBtn.className = `runtime-btn ${slot.runtime === opt.mode ? 'active' : ''}`;
			rBtn.textContent = opt.label;
			rBtn.addEventListener('click', () => {
				if (slot.runtime !== opt.mode)
					sendCmd({ cmd: 'set-board-runtime', boardId: slot.boardId, runtime: opt.mode });
			});
			runtimeSeg.appendChild(rBtn);
		}
		runtimeRow.appendChild(runtimeSeg);
		card.appendChild(runtimeRow);

		const fwInfo = document.createElement('div');
		fwInfo.className = 'card-detail';
		const appTag = slot.appName
			? `${slot.appName}${slot.isBundledApp ? ' [内置]' : ''}`
			: '未加载固件';
		const romTag = slot.romName
			? ` · ROM: ${slot.romName}${slot.isBundledRom ? ' [内置]' : ''}`
			: '';
		fwInfo.textContent = `固件: ${appTag}${romTag}`;
		card.appendChild(fwInfo);

		const actions = document.createElement('div');
		actions.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';
		actions.appendChild(makeUploadLabel('固件', slot.boardId, 'app', '.bin,.elf,.uf2,.hex'));
		actions.appendChild(makeUploadLabel('ROM', slot.boardId, 'rom', '.elf,.bin'));
		actions.appendChild(makeUploadLabel(slot.bootName ? `Boot:${slot.bootName}` : 'Boot', slot.boardId, 'boot', '.bin'));
		actions.appendChild(makeUploadLabel(slot.ptableName ? `PTable:${slot.ptableName}` : 'PTable', slot.boardId, 'ptable', '.bin'));

		const cliBtn = document.createElement('button');
		cliBtn.type = 'button';
		cliBtn.style.cssText = 'padding:2px 6px;font-size:10.5px;';
		cliBtn.textContent = 'CLI编译';
		cliBtn.addEventListener('click', () => sendCmd({ cmd: 'cli-build', boardId: slot.boardId }));
		actions.appendChild(cliBtn);

		if (!slot.isBundledApp || !slot.isBundledRom || slot.hasAsm) {
			const revertBtn = document.createElement('button');
			revertBtn.type = 'button';
			revertBtn.style.cssText = 'padding:2px 6px;font-size:10.5px;';
			revertBtn.textContent = '恢复内置';
			revertBtn.addEventListener('click', () => sendCmd({ cmd: 'use-bundled-firmware', boardId: slot.boardId }));
			actions.appendChild(revertBtn);
		}
		card.appendChild(actions);

		if (slot.runtime !== 'native' || slot.files.length > 0 || slot.supportsAsm) {
			const fileSec = document.createElement('div');
			fileSec.style.cssText = 'border-top:1px solid var(--line);padding-top:5px;display:flex;flex-direction:column;gap:4px;';
			const fileHeader = document.createElement('div');
			fileHeader.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;';
			const fileTitle = document.createElement('span');
			fileTitle.className = 'card-detail';
			fileTitle.textContent = slot.runtime !== 'native' ? '板载脚本文件 (自动挂载到 REPL)' : '板载源码 / 文件';
			fileHeader.appendChild(fileTitle);

			const importLbl = document.createElement('label');
			importLbl.className = 'btn';
			importLbl.style.cssText = 'padding:1px 6px;font-size:10px;';
			importLbl.textContent = '导入文件';
			const importInp = document.createElement('input');
			importInp.type = 'file';
			importInp.accept = '.py,.txt,.json,.asm,.s,.S';
			importInp.hidden = true;
			importInp.addEventListener('change', async () => {
				const f = importInp.files?.[0];
				if (!f)
					return;
				const text = await f.text();
				sendCmd({ cmd: 'add-board-file', boardId: slot.boardId, name: f.name, text });
				openCodeTarget(slot.boardId, 'file', f.name, text);
			});
			importLbl.appendChild(importInp);
			fileHeader.appendChild(importLbl);
			fileSec.appendChild(fileHeader);

			const newFileRow = document.createElement('div');
			newFileRow.style.cssText = 'display:flex;gap:4px;align-items:center;';
			const newFileInput = document.createElement('input');
			newFileInput.type = 'text';
			newFileInput.placeholder = slot.runtime === 'circuitpython' ? '新建文件名 (如 helper.py)' : '新建文件名 (如 lib.py)';
			newFileInput.style.cssText = 'flex:1;min-width:0;padding:2px 6px;font-size:10.5px;';
			const newFileBtn = document.createElement('button');
			newFileBtn.type = 'button';
			newFileBtn.style.cssText = 'padding:2px 6px;font-size:10.5px;';
			newFileBtn.textContent = '+ 新建';
			const createNewFile = () => {
				const fname = newFileInput.value.trim();
				if (!fname)
					return;
				newFileInput.value = '';
				sendCmd({ cmd: 'add-board-file', boardId: slot.boardId, name: fname, text: '' });
				openCodeTarget(slot.boardId, 'file', fname, '');
			};
			newFileBtn.addEventListener('click', createNewFile);
			newFileInput.addEventListener('keydown', (ev) => {
				if (ev.key === 'Enter') {
					ev.preventDefault();
					createNewFile();
				}
			});
			newFileRow.appendChild(newFileInput);
			newFileRow.appendChild(newFileBtn);
			fileSec.appendChild(newFileRow);

			const fileList = document.createElement('div');
			fileList.className = 'file-list';
			if (slot.supportsAsm && slot.runtime === 'native') {
				const isAsmOpen = activeCodeTarget?.boardId === slot.boardId && activeCodeTarget?.kind === 'asm';
				const asmRow = document.createElement('div');
				asmRow.className = `file-row ${isAsmOpen ? 'active' : ''}`;
				asmRow.innerHTML = '<span>program.asm <span class="file-badge">8051 ASM</span></span>';
				asmRow.addEventListener('click', () => {
					openCodeTarget(slot.boardId, 'asm', 'program.asm', slot.asmSource ?? '');
				});
				if (slot.hasAsm) {
					const clrAsmBtn = document.createElement('button');
					clrAsmBtn.type = 'button';
					clrAsmBtn.style.cssText = 'padding:0 5px;font-size:10px;';
					clrAsmBtn.textContent = '清空';
					clrAsmBtn.addEventListener('click', (ev) => {
						ev.stopPropagation();
						sendCmd({ cmd: 'clear-board-asm', boardId: slot.boardId });
					});
					asmRow.appendChild(clrAsmBtn);
				}
				fileList.appendChild(asmRow);
			}

			for (const file of slot.files) {
				const isFileOpen = activeCodeTarget?.boardId === slot.boardId
					&& activeCodeTarget?.kind === 'file'
					&& activeCodeTarget?.name === file.name;
				const fRow = document.createElement('div');
				fRow.className = `file-row ${isFileOpen ? 'active' : ''}`;
				const nameSpan = document.createElement('span');
				nameSpan.innerHTML = file.name === slot.entryFile
					? `${file.name} <span class="file-badge">入口</span>`
					: file.name;
				fRow.appendChild(nameSpan);
				fRow.addEventListener('click', () => {
					openCodeTarget(slot.boardId, 'file', file.name, file.text);
				});

				const fBtns = document.createElement('span');
				fBtns.style.cssText = 'display:inline-flex;gap:3px;';
				const expBtn = document.createElement('button');
				expBtn.type = 'button';
				expBtn.style.cssText = 'padding:0 5px;font-size:10px;';
				expBtn.textContent = '导出';
				expBtn.addEventListener('click', (ev) => {
					ev.stopPropagation();
					downloadTextFile(file.name, file.text);
				});
				const delBtn = document.createElement('button');
				delBtn.type = 'button';
				delBtn.className = 'danger';
				delBtn.style.cssText = 'padding:0 5px;font-size:10px;';
				delBtn.textContent = '×';
				delBtn.title = '删除文件';
				delBtn.addEventListener('click', (ev) => {
					ev.stopPropagation();
					sendCmd({ cmd: 'delete-board-file', boardId: slot.boardId, name: file.name });
				});
				fBtns.appendChild(expBtn);
				fBtns.appendChild(delBtn);
				fRow.appendChild(fBtns);
				fileList.appendChild(fRow);
			}
			fileSec.appendChild(fileList);
			card.appendChild(fileSec);
		}

		const metaRow = document.createElement('div');
		metaRow.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap;';
		const macInput = document.createElement('input');
		macInput.type = 'text';
		macInput.placeholder = 'MAC 地址 (如 24:0a:c4:12:34:56)';
		macInput.value = slot.mac ?? '';
		macInput.style.cssText = 'flex:1;min-width:140px;padding:2px 6px;font-size:10.5px;';
		const saveMacBtn = document.createElement('button');
		saveMacBtn.type = 'button';
		saveMacBtn.style.cssText = 'padding:2px 6px;font-size:10.5px;';
		saveMacBtn.textContent = '应用 MAC';
		saveMacBtn.addEventListener('click', () => sendCmd({ cmd: 'set-board-meta', boardId: slot.boardId, mac: macInput.value }));
		metaRow.appendChild(macInput);
		metaRow.appendChild(saveMacBtn);
		card.appendChild(metaRow);

		boardsListEl.appendChild(card);
	}
}

function renderStorageParts(parts: StoragePartInfo[]): void {
	const key = JSON.stringify(parts);
	if (key === lastStorageRenderKey)
		return;
	lastStorageRenderKey = key;

	storagePanelEl.style.display = 'flex';
	storageListEl.innerHTML = '';
	if (parts.length === 0) {
		storageListEl.innerHTML = '<div class="card-detail">当前原理图无 microSD / W25Q Flash 存储器件，仍可点击上方按钮导出 MCU Flash 镜像。</div>';
		return;
	}

	for (const part of parts) {
		const card = document.createElement('div');
		card.className = 'card';
		const head = document.createElement('div');
		head.className = 'card-head';
		head.innerHTML = `<span>${part.designator} · ${part.kind}</span>`;

		const btns = document.createElement('div');
		btns.style.cssText = 'display:flex;gap:4px;';
		const stageLbl = document.createElement('label');
		stageLbl.className = 'btn';
		stageLbl.style.cssText = 'padding:1px 6px;font-size:10px;';
		stageLbl.textContent = '预置文件';
		const stageInp = document.createElement('input');
		stageInp.type = 'file';
		stageInp.hidden = true;
		stageInp.addEventListener('change', async () => {
			const f = stageInp.files?.[0];
			if (!f)
				return;
			const base64 = arrayBufferToBase64(await f.arrayBuffer());
			sendCmd({ cmd: 'add-storage-file', partId: part.partId, path: f.name, base64 });
		});
		stageLbl.appendChild(stageInp);

		const readBtn = document.createElement('button');
		readBtn.type = 'button';
		readBtn.style.cssText = 'padding:1px 6px;font-size:10px;';
		readBtn.textContent = '读回文件';
		readBtn.addEventListener('click', () => sendCmd({ cmd: 'read-storage-files', partId: part.partId }));
		btns.appendChild(stageLbl);
		btns.appendChild(readBtn);
		head.appendChild(btns);
		card.appendChild(head);

		if (part.stagedFiles.length > 0) {
			const stagedDiv = document.createElement('div');
			stagedDiv.className = 'file-list';
			for (const sf of part.stagedFiles) {
				const row = document.createElement('div');
				row.className = 'file-row';
				row.innerHTML = `<span>${sf.path} <span class="file-badge">预置 ${sf.size}B</span></span>`;
				const rm = document.createElement('button');
				rm.type = 'button';
				rm.className = 'danger';
				rm.style.cssText = 'padding:0 5px;font-size:10px;';
				rm.textContent = '×';
				rm.addEventListener('click', () => sendCmd({ cmd: 'remove-storage-file', partId: part.partId, path: sf.path }));
				row.appendChild(rm);
				stagedDiv.appendChild(row);
			}
			card.appendChild(stagedDiv);
		}
		if (part.runtimeFiles.length > 0) {
			const rtDiv = document.createElement('div');
			rtDiv.className = 'file-list';
			for (const rf of part.runtimeFiles) {
				const row = document.createElement('div');
				row.className = 'file-row';
				row.innerHTML = `<span>${rf.path} <span class="file-badge">运行期 ${rf.size}B</span></span>`;
				const dl = document.createElement('button');
				dl.type = 'button';
				dl.style.cssText = 'padding:0 5px;font-size:10px;';
				dl.textContent = '下载';
				dl.addEventListener('click', () => downloadBase64Binary(rf.path.split('/').pop() || 'file.bin', rf.base64));
				row.appendChild(dl);
				rtDiv.appendChild(row);
			}
			card.appendChild(rtDiv);
		}
		storageListEl.appendChild(card);
	}
}

btnExportFlash.addEventListener('click', () => {
	sendCmd({ cmd: 'export-flash-image', boardId: currentSelectedBoardId ?? undefined });
});

// --- Debug Tab (with dirty check) ---
function renderDebugTab(debug: DebugSnapshot, boards: SimStatePayload['boards']): void {
	const key = `${JSON.stringify(debug)}|${boards.map(b => b.id).join(',')}`;
	if (key === lastDebugRenderKey)
		return;
	lastDebugRenderKey = key;

	if (debugBoardSelect.options.length !== boards.length) {
		debugBoardSelect.innerHTML = boards.map(b => `<option value="${b.id}">${b.id} (${b.name})</option>`).join('');
	}
	if (debug.boardId && debugBoardSelect.value !== debug.boardId) {
		debugBoardSelect.value = debug.boardId;
	}

	if (!debug.available) {
		debugRegsEl.textContent = '当前板卡不支持在线调试或仿真未启动。';
		debugDisasmEl.textContent = '';
		return;
	}

	const pcStr = debug.pc !== null ? `0x${(debug.pc >>> 0).toString(16).padStart(8, '0')}` : '-';
	const bpsStr = debug.breakpoints.map(bp => `0x${(bp >>> 0).toString(16)}`).join(', ') || '无';
	const regLines = [`PC = ${pcStr} · Stop = ${debug.stopWord ?? '-'} · 断点: ${bpsStr}`, ''];
	for (let i = 0; i < debug.registers.length; i += 4) {
		const row = debug.registers
			.slice(i, i + 4)
			.map((v, j) => `x${String(i + j).padEnd(2, ' ')}=0x${(v >>> 0).toString(16).padStart(8, '0')}`)
			.join('  ');
		regLines.push(row);
	}
	if (debug.memoryHex) {
		regLines.push('', `Memory @ 0x${debug.memoryAddr.toString(16)}:`, debug.memoryHex);
	}
	debugRegsEl.textContent = regLines.join('\n');
	debugDisasmEl.textContent = debug.disassembly || '(无反汇编)';
}

// --- Serial Plotter ---
function parseSerialNumbers(chunk: string): void {
	for (const line of chunk.split('\n')) {
		const nums = [...line.matchAll(/[-+]?\d+(?:\.\d+)?/g)].map(m => Number.parseFloat(m[0])).filter(Number.isFinite);
		if (nums.length === 0)
			continue;
		nums.slice(0, 4).forEach((val, idx) => {
			if (!serialPlotSeries[idx])
				serialPlotSeries[idx] = [];
			serialPlotSeries[idx].push(val);
			if (serialPlotSeries[idx].length > 160)
				serialPlotSeries[idx].shift();
		});
	}
}

function drawSerialPlot(): void {
	if (!showSerialPlot)
		return;
	const rect = serialPlotCanvas.getBoundingClientRect();
	const dpr = window.devicePixelRatio || 1;
	const w = Math.max(160, Math.floor(rect.width * dpr));
	const h = Math.max(100, Math.floor(rect.height * dpr));
	if (serialPlotCanvas.width !== w || serialPlotCanvas.height !== h) {
		serialPlotCanvas.width = w;
		serialPlotCanvas.height = h;
	}
	const ctx = serialPlotCanvas.getContext('2d');
	if (!ctx)
		return;
	ctx.fillStyle = '#0f1110';
	ctx.fillRect(0, 0, w, h);
	const allVals = serialPlotSeries.flat();
	if (allVals.length < 2) {
		ctx.fillStyle = '#7c847a';
		ctx.font = `${11 * dpr}px sans-serif`;
		ctx.fillText('等待串口输出数值 (如 3.28 或 100,200)…', 10 * dpr, 22 * dpr);
		return;
	}
	const minV = Math.min(...allVals);
	const maxV = Math.max(...allVals);
	const span = Math.max(1e-6, maxV - minV);
	const colors = ['#4ade80', '#fbbf24', '#60a5fa', '#f472b6'];
	serialPlotSeries.forEach((arr, idx) => {
		if (arr.length < 2)
			return;
		ctx.strokeStyle = colors[idx % colors.length];
		ctx.lineWidth = 1.5 * dpr;
		ctx.beginPath();
		arr.forEach((v, i) => {
			const x = (i / Math.max(1, arr.length - 1)) * w;
			const y = h - 10 * dpr - ((v - minV) / span) * (h - 20 * dpr);
			if (i === 0)
				ctx.moveTo(x, y);
			else
				ctx.lineTo(x, y);
		});
		ctx.stroke();
	});
}

// --- Probes & Editor-Aligned Smooth Waveform ---
function renderProbeCandidates(candidates: SimStatePayload['probeCandidates']): void {
	const key = candidates.map(c => c.point).join('|');
	if (key === lastProbeCandidatesKey)
		return;
	lastProbeCandidatesKey = key;
	probeCandidatesEl.innerHTML = '';
	for (const c of candidates) {
		const opt = document.createElement('option');
		opt.value = c.point;
		opt.label = c.label;
		probeCandidatesEl.appendChild(opt);
	}
}

function formatProbeStat(rec: ProbeRecord): string {
	const freq = rec.frequency_hz ? ` ${rec.frequency_hz.toFixed(1)}Hz` : '';
	const duty = rec.duty !== null && rec.duty !== undefined ? ` ${(rec.duty * 100).toFixed(0)}%` : '';
	const vpp = (rec.max_volts !== null && rec.min_volts !== null)
		? ` Vpp:${(rec.max_volts - rec.min_volts).toFixed(2)}V`
		: (rec.max_volts !== null && rec.max_volts !== undefined ? ` ${rec.max_volts.toFixed(2)}V` : '');
	return `${freq}${duty}${vpp}`;
}

function renderProbeBar(records: ProbeRecord[]): void {
	const structKey = records.map(r => `${r.point}:${r.name}`).join('|');
	if (structKey !== lastProbeBarStructKey) {
		lastProbeBarStructKey = structKey;
		probeBarEl.innerHTML = '';
		for (const rec of records) {
			const pill = document.createElement('span');
			pill.className = 'probe-pill';
			pill.dataset.probePoint = rec.point;
			const label = document.createElement('span');
			label.textContent = rec.name !== rec.point ? `${rec.name} (${rec.point})` : rec.point;
			const stat = document.createElement('span');
			stat.dataset.probeStat = rec.point;
			stat.style.color = 'var(--muted)';
			stat.textContent = formatProbeStat(rec);
			const rmBtn = document.createElement('button');
			rmBtn.type = 'button';
			rmBtn.className = 'probe-remove';
			rmBtn.title = '移除探针';
			rmBtn.textContent = '×';
			rmBtn.addEventListener('click', () => sendCmd({ cmd: 'remove-probe', point: rec.point }));
			pill.appendChild(label);
			pill.appendChild(stat);
			pill.appendChild(rmBtn);
			probeBarEl.appendChild(pill);
		}
		return;
	}

	for (const rec of records) {
		const stat = probeBarEl.querySelector<HTMLSpanElement>(`[data-probe-stat="${CSS.escape(rec.point)}"]`);
		if (stat) {
			const next = formatProbeStat(rec);
			if (stat.textContent !== next)
				stat.textContent = next;
		}
	}
}

function formatTimeAxis(ns: number): string {
	const abs = Math.abs(ns);
	if (abs >= 1_000_000_000)
		return `${(ns / 1_000_000_000).toFixed(2)} s`;
	if (abs >= 1_000_000)
		return `${(ns / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)} ms`;
	if (abs >= 1_000)
		return `${(ns / 1_000).toFixed(1)} µs`;
	return `${Math.round(ns)} ns`;
}

function niceStepNs(spanNs: number, targetTicks = 6): number {
	const raw = Math.max(1, spanNs / Math.max(1, targetTicks));
	const mag = 10 ** Math.floor(Math.log10(raw));
	const norm = raw / mag;
	if (norm <= 1)
		return 1 * mag;
	if (norm <= 2)
		return 2 * mag;
	if (norm <= 5)
		return 5 * mag;
	return 10 * mag;
}

function sampleProbeValueAt(rec: ProbeRecord, tNs: number): string | null {
	if (rec.volts.length > 0) {
		let best = rec.volts[0];
		for (const pt of rec.volts) {
			if (pt[0] <= tNs)
				best = pt;
			else
				break;
		}
		return `${best[1].toFixed(2)}V`;
	}
	if (rec.digital.length > 0) {
		let lvl = rec.digital[0][1];
		for (const pt of rec.digital) {
			if (pt[0] <= tNs)
				lvl = pt[1];
			else
				break;
		}
		return lvl ? 'H (1)' : 'L (0)';
	}
	return null;
}

function computeTotalSpanNs(records: ProbeRecord[], ms: number): number {
	let maxT = Math.max(scopeSpanNs, ms * 1_000_000);
	for (const rec of records) {
		const lv = rec.volts[rec.volts.length - 1]?.[0] ?? 0;
		const ld = rec.digital[rec.digital.length - 1]?.[0] ?? 0;
		if (lv > maxT)
			maxT = lv;
		if (ld > maxT)
			maxT = ld;
	}
	return maxT;
}

function syncScopeViewport(totalNs: number): { startNs: number; endNs: number; viewW: number } {
	const viewW = Math.max(240, scopeViewportEl.clientWidth || 600);
	const plotW = Math.max(100, viewW - SCOPE_GUTTER_W);
	const totalPlotW = Math.max(plotW, Math.round((totalNs / scopeSpanNs) * plotW));
	const spacerW = SCOPE_GUTTER_W + totalPlotW;
	scopeSpacerEl.style.width = `${spacerW}px`;

	if (scopeFollow) {
		scopeViewportEl.scrollLeft = Math.max(0, spacerW - viewW);
	}
	const scrollLeft = scopeViewportEl.scrollLeft;
	const startNs = (scrollLeft / Math.max(1, totalPlotW)) * totalNs;
	const endNs = startNs + scopeSpanNs;
	scopeSpanEl.textContent = formatTimeAxis(scopeSpanNs);
	return { startNs, endNs, viewW };
}

function drawScope(records: ProbeRecord[], ms: number, decodes: DecodeRecord[] = lastDecodes): void {
	lastProbes = records;
	lastDecodes = decodes;
	lastMs = ms;

	const totalNs = computeTotalSpanNs(records, ms);
	const { startNs, endNs } = syncScopeViewport(totalNs);

	const dpr = window.devicePixelRatio || 1;
	const rect = scopeCanvas.getBoundingClientRect();
	const w = Math.max(240, Math.floor(rect.width * dpr));
	const h = Math.max(130, Math.floor(rect.height * dpr));
	if (scopeCanvas.width !== w || scopeCanvas.height !== h) {
		scopeCanvas.width = w;
		scopeCanvas.height = h;
	}
	const ctx = scopeCanvas.getContext('2d');
	if (!ctx)
		return;

	const gutterPx = SCOPE_GUTTER_W * dpr;
	const axisPx = SCOPE_AXIS_H * dpr;
	const plotW = Math.max(40, w - gutterPx);
	const plotH = Math.max(40, h - axisPx);

	ctx.fillStyle = '#0f1110';
	ctx.fillRect(0, 0, w, h);

	// Left gutter background
	ctx.fillStyle = '#141715';
	ctx.fillRect(0, 0, gutterPx, h);
	ctx.strokeStyle = '#2b302c';
	ctx.beginPath();
	ctx.moveTo(gutterPx, 0);
	ctx.lineTo(gutterPx, h);
	ctx.moveTo(0, axisPx);
	ctx.lineTo(w, axisPx);
	ctx.stroke();

	// 1-2-5 adaptive time axis ticks
	const stepNs = niceStepNs(scopeSpanNs, Math.max(3, Math.floor(plotW / (95 * dpr))));
	const firstTick = Math.ceil(startNs / stepNs) * stepNs;
	ctx.font = `${10 * dpr}px ui-monospace, monospace`;
	for (let t = firstTick; t <= endNs; t += stepNs) {
		const x = gutterPx + ((t - startNs) / scopeSpanNs) * plotW;
		if (x < gutterPx || x > w)
			continue;
		ctx.strokeStyle = '#1c211d';
		ctx.beginPath();
		ctx.moveTo(x, axisPx);
		ctx.lineTo(x, h);
		ctx.stroke();
		ctx.fillStyle = '#8b9487';
		ctx.fillText(formatTimeAxis(t), x + 3 * dpr, axisPx - 6 * dpr);
	}

	if (records.length === 0) {
		ctx.fillStyle = '#7c847a';
		ctx.font = `${12 * dpr}px sans-serif`;
		ctx.fillText('示波器就绪：请在右上角添加探针，或点击「从画布选中添加」', gutterPx + 14 * dpr, axisPx + 28 * dpr);
		return;
	}

	const activeDecodes = decodes.filter(d => d.frames.length > 0).slice(0, 2);
	const decodeTotalH = activeDecodes.length * 24 * dpr;
	const lanesH = Math.max(40, plotH - decodeTotalH);
	const laneH = lanesH / records.length;
	const colors = ['#4ade80', '#fbbf24', '#60a5fa', '#f472b6', '#a78bfa', '#2dd4bf'];

	records.forEach((rec, idx) => {
		const y0 = axisPx + idx * laneH;
		const color = colors[idx % colors.length];

		ctx.strokeStyle = '#1f2420';
		ctx.beginPath();
		ctx.moveTo(0, y0 + laneH);
		ctx.lineTo(w, y0 + laneH);
		ctx.stroke();

		// Fixed left gutter label
		ctx.fillStyle = color;
		ctx.font = `600 ${10.5 * dpr}px ui-monospace, monospace`;
		const dispName = rec.name.length > 13 ? `${rec.name.slice(0, 12)}…` : rec.name;
		ctx.fillText(dispName, 6 * dpr, y0 + 15 * dpr);
		ctx.fillStyle = '#8b9487';
		ctx.font = `${9.5 * dpr}px ui-monospace, monospace`;
		const latestVal = sampleProbeValueAt(rec, endNs) ?? rec.point;
		ctx.fillText(latestVal, 6 * dpr, y0 + 28 * dpr);

		const topY = y0 + 6 * dpr;
		const botY = y0 + laneH - 6 * dpr;

		// Reference waveform overlay (for PCB parasitics comparison)
		const ref = lockedRefProbes?.find(r => r.point === rec.point);
		if (ref) {
			ctx.save();
			ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
			ctx.lineWidth = 1.2 * dpr;
			ctx.setLineDash([4 * dpr, 3 * dpr]);
			if (ref.volts.length >= 2) {
				ctx.beginPath();
				let started = false;
				for (const [t, v] of ref.volts) {
					if (t < startNs - scopeSpanNs * 0.1 || t > endNs + scopeSpanNs * 0.1)
						continue;
					const x = gutterPx + ((t - startNs) / scopeSpanNs) * plotW;
					const norm = Math.max(0, Math.min(1, v / 5));
					const y = botY - norm * (botY - topY);
					if (!started) {
						ctx.moveTo(x, y);
						started = true;
					}
					else {
						ctx.lineTo(x, y);
					}
				}
				ctx.stroke();
			}
			else if (ref.digital.length >= 1) {
				ctx.beginPath();
				let prevY = botY;
				ctx.moveTo(gutterPx, prevY);
				for (const [t, lvl] of ref.digital) {
					const x = Math.max(gutterPx, Math.min(w, gutterPx + ((t - startNs) / scopeSpanNs) * plotW));
					const nextY = lvl === 1 ? topY : botY;
					ctx.lineTo(x, prevY);
					ctx.lineTo(x, nextY);
					prevY = nextY;
				}
				ctx.lineTo(w, prevY);
				ctx.stroke();
			}
			ctx.restore();
		}

		// Live waveform
		ctx.save();
		ctx.beginPath();
		ctx.rect(gutterPx, y0, plotW, laneH);
		ctx.clip();

		ctx.strokeStyle = color;
		ctx.lineWidth = 1.6 * dpr;
		if (rec.volts.length >= 2) {
			ctx.beginPath();
			let started = false;
			for (const [t, v] of rec.volts) {
				if (t < startNs - scopeSpanNs * 0.15)
					continue;
				const x = gutterPx + ((t - startNs) / scopeSpanNs) * plotW;
				const norm = Math.max(0, Math.min(1, v / 5));
				const y = botY - norm * (botY - topY);
				if (!started) {
					ctx.moveTo(x, y);
					started = true;
				}
				else {
					ctx.lineTo(x, y);
				}
				if (t > endNs + scopeSpanNs * 0.15)
					break;
			}
			ctx.stroke();
		}
		else if (rec.digital.length >= 1) {
			ctx.beginPath();
			let prevY = botY;
			ctx.moveTo(gutterPx, prevY);
			for (const [t, lvl] of rec.digital) {
				const x = gutterPx + ((t - startNs) / scopeSpanNs) * plotW;
				const nextY = lvl === 1 ? topY : botY;
				ctx.lineTo(Math.max(gutterPx, x), prevY);
				ctx.lineTo(Math.max(gutterPx, x), nextY);
				prevY = nextY;
				if (t > endNs)
					break;
			}
			ctx.lineTo(w, prevY);
			ctx.stroke();
		}
		ctx.restore();
	});

	// Integrated decode lanes at bottom
	activeDecodes.forEach((dec, idx) => {
		const y0 = axisPx + lanesH + idx * 24 * dpr;
		ctx.fillStyle = '#141715';
		ctx.fillRect(0, y0, gutterPx, 24 * dpr);
		ctx.fillStyle = '#60a5fa';
		ctx.font = `${10 * dpr}px ui-monospace, monospace`;
		ctx.fillText(`${dec.kind.toUpperCase()}`, 6 * dpr, y0 + 15 * dpr);
		ctx.strokeStyle = '#222622';
		ctx.beginPath();
		ctx.moveTo(0, y0);
		ctx.lineTo(w, y0);
		ctx.stroke();

		for (const fr of dec.frames) {
			if (fr.at < startNs || fr.at > endNs)
				continue;
			const x = gutterPx + ((fr.at - startNs) / scopeSpanNs) * plotW;
			ctx.fillStyle = fr.error ? 'rgba(224, 82, 72, 0.28)' : 'rgba(96, 165, 250, 0.2)';
			ctx.fillRect(x, y0 + 3 * dpr, 46 * dpr, 18 * dpr);
			ctx.fillStyle = '#e6eae4';
			ctx.fillText(fr.text.slice(0, 8), x + 3 * dpr, y0 + 15 * dpr);
		}
	});

	// T1 / T2 Cursors
	const drawCursor = (tNs: number, color: string, label: string) => {
		if (tNs < startNs || tNs > endNs)
			return;
		const x = gutterPx + ((tNs - startNs) / scopeSpanNs) * plotW;
		ctx.strokeStyle = color;
		ctx.lineWidth = 1.2 * dpr;
		ctx.setLineDash([4 * dpr, 3 * dpr]);
		ctx.beginPath();
		ctx.moveTo(x, axisPx);
		ctx.lineTo(x, h);
		ctx.stroke();
		ctx.setLineDash([]);
		ctx.fillStyle = color;
		ctx.font = `600 ${10 * dpr}px ui-monospace, monospace`;
		ctx.fillText(label, x + 3 * dpr, axisPx + 12 * dpr);
	};
	if (cursorT1Ns !== null)
		drawCursor(cursorT1Ns, '#60a5fa', 'T1');
	if (cursorT2Ns !== null)
		drawCursor(cursorT2Ns, '#f472b6', 'T2');

	if (cursorT1Ns !== null && cursorT2Ns !== null) {
		const dtNs = Math.abs(cursorT2Ns - cursorT1Ns);
		const freqHz = dtNs > 0 ? 1e9 / dtNs : 0;
		cursorReadoutEl.textContent = `Δt = ${formatTimeAxis(dtNs)} (${freqHz.toFixed(1)} Hz)`;
	}
	else if (cursorT1Ns !== null) {
		cursorReadoutEl.textContent = `T1 = ${formatTimeAxis(cursorT1Ns)} · 再点设 T2`;
	}

	// Hover crosshair + floating tooltip
	if (hoverX !== null && hoverY !== null) {
		const hx = hoverX * dpr;
		if (hx >= gutterPx && hx <= w) {
			const tHover = startNs + ((hx - gutterPx) / plotW) * scopeSpanNs;
			ctx.strokeStyle = 'rgba(230, 234, 228, 0.32)';
			ctx.lineWidth = 1 * dpr;
			ctx.beginPath();
			ctx.moveTo(hx, axisPx);
			ctx.lineTo(hx, h);
			ctx.stroke();

			const lines = [`t = ${formatTimeAxis(tHover)}`];
			for (const rec of records.slice(0, 6)) {
				const v = sampleProbeValueAt(rec, tHover);
				if (v)
					lines.push(`${rec.name}: ${v}`);
			}
			const pad = 6 * dpr;
			const lineH = 14 * dpr;
			const boxW = 148 * dpr;
			const boxH = pad * 2 + lines.length * lineH;
			const bx = hx + 10 * dpr + boxW > w ? hx - boxW - 10 * dpr : hx + 10 * dpr;
			const by = Math.max(axisPx + 4 * dpr, Math.min(h - boxH - 4 * dpr, hoverY * dpr));
			ctx.fillStyle = 'rgba(20, 23, 21, 0.92)';
			ctx.strokeStyle = '#384039';
			ctx.fillRect(bx, by, boxW, boxH);
			ctx.strokeRect(bx, by, boxW, boxH);
			ctx.fillStyle = '#e6eae4';
			ctx.font = `${10 * dpr}px ui-monospace, monospace`;
			lines.forEach((ln, i) => {
				ctx.fillText(ln, bx + pad, by + pad + (i + 0.8) * lineH);
			});
		}
	}
}

scopeCanvas.addEventListener('mousemove', (ev) => {
	const rect = scopeCanvas.getBoundingClientRect();
	hoverX = ev.clientX - rect.left;
	hoverY = ev.clientY - rect.top;
	drawScope(lastProbes, lastMs);
});
scopeCanvas.addEventListener('mouseleave', () => {
	hoverX = null;
	hoverY = null;
	drawScope(lastProbes, lastMs);
});
scopeCanvas.addEventListener('click', (ev) => {
	const rect = scopeCanvas.getBoundingClientRect();
	const x = ev.clientX - rect.left;
	if (x < SCOPE_GUTTER_W)
		return;
	const totalNs = computeTotalSpanNs(lastProbes, lastMs);
	const { startNs, viewW } = syncScopeViewport(totalNs);
	const plotW = Math.max(40, viewW - SCOPE_GUTTER_W);
	const tNs = startNs + ((x - SCOPE_GUTTER_W) / plotW) * scopeSpanNs;
	if (cursorT1Ns === null || cursorT2Ns !== null) {
		cursorT1Ns = tNs;
		cursorT2Ns = null;
	}
	else {
		cursorT2Ns = tNs;
	}
	drawScope(lastProbes, lastMs);
});
scopeViewportEl.addEventListener('wheel', (ev) => {
	if (ev.ctrlKey || ev.metaKey || ev.altKey) {
		ev.preventDefault();
		const factor = ev.deltaY < 0 ? 1 / SCOPE_ZOOM_STEP : SCOPE_ZOOM_STEP;
		scopeSpanNs = Math.max(SCOPE_MIN_SPAN_NS, Math.min(SCOPE_MAX_SPAN_NS, scopeSpanNs * factor));
		scopeFollow = false;
		scopeFollowBtn.classList.remove('active');
		drawScope(lastProbes, lastMs);
	}
	else if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX) && ev.shiftKey) {
		ev.preventDefault();
		scopeFollow = false;
		scopeFollowBtn.classList.remove('active');
		scopeViewportEl.scrollLeft += ev.deltaY;
		drawScope(lastProbes, lastMs);
	}
}, { passive: false });
scopeViewportEl.addEventListener('scroll', () => {
	if (!scopeFollow)
		drawScope(lastProbes, lastMs);
});

scopeZoomInBtn.addEventListener('click', () => {
	scopeSpanNs = Math.max(SCOPE_MIN_SPAN_NS, scopeSpanNs / SCOPE_ZOOM_STEP);
	drawScope(lastProbes, lastMs);
});
scopeZoomOutBtn.addEventListener('click', () => {
	scopeSpanNs = Math.min(SCOPE_MAX_SPAN_NS, scopeSpanNs * SCOPE_ZOOM_STEP);
	drawScope(lastProbes, lastMs);
});
scopeFitBtn.addEventListener('click', () => {
	const totalNs = computeTotalSpanNs(lastProbes, lastMs);
	scopeSpanNs = Math.max(SCOPE_MIN_SPAN_NS, totalNs);
	scopeFollow = true;
	scopeFollowBtn.classList.add('active');
	drawScope(lastProbes, lastMs);
});
scopeFollowBtn.addEventListener('click', () => {
	scopeFollow = !scopeFollow;
	scopeFollowBtn.classList.toggle('active', scopeFollow);
	drawScope(lastProbes, lastMs);
});
scopeLockRefBtn.addEventListener('click', () => {
	if (lockedRefProbes) {
		lockedRefProbes = null;
		scopeLockRefBtn.classList.remove('active');
		scopeLockRefBtn.textContent = '锁定参考波形';
	}
	else {
		lockedRefProbes = JSON.parse(JSON.stringify(lastProbes)) as ProbeRecord[];
		scopeLockRefBtn.classList.add('active');
		scopeLockRefBtn.textContent = '清除参考波形';
	}
	drawScope(lastProbes, lastMs);
});

// --- Bus Decodes ---
function renderDecodes(decodes: DecodeRecord[]): void {
	badgeDecodeEl.textContent = String(decodes.length);
	const key = JSON.stringify(decodes);
	if (key === lastDecodesKey)
		return;
	lastDecodesKey = key;

	if (decodes.length === 0) {
		decodeListEl.innerHTML = '<div class="card-detail">暂无协议解码器，可在上方添加 UART / I2C / SPI 解码规则。</div>';
		return;
	}
	decodeListEl.innerHTML = '';
	for (const d of decodes) {
		const card = document.createElement('div');
		card.className = 'card';
		const framesHtml = d.frames.slice(-12).map(f =>
			`<tr><td>${(f.at / 1e6).toFixed(3)} ms</td><td>${f.text}</td><td>${f.error ? String(f.error) : 'OK'}</td></tr>`,
		).join('');
		card.innerHTML = `
			<div class="card-head"><span>${d.kind.toUpperCase()} · ${d.name}</span><span class="card-detail">${d.spec}</span></div>
			<table class="mini"><thead><tr><th>时间</th><th>数据</th><th>状态</th></tr></thead><tbody>${framesHtml || '<tr><td colspan="3">等待总线帧…</td></tr>'}</tbody></table>
		`;
		decodeListEl.appendChild(card);
	}
}

// --- Bode Plot + Health + Parametric Sweep + DC Op ---
function drawBodePlot(acSweep?: FidelityAc | null, parametricAc?: ParametricSweepResult | null): void {
	const seriesList: Array<{ label: string; hz: number[]; magnitude: number[] }> = [];
	if (parametricAc && parametricAc.series.length > 0) {
		seriesList.push(...parametricAc.series);
	}
	else if (acSweep && acSweep.hz.length > 1) {
		seriesList.push({ label: 'AC 幅频响应', hz: acSweep.hz, magnitude: acSweep.magnitude });
	}

	if (seriesList.length === 0) {
		bodeCanvas.classList.remove('visible');
		return;
	}
	bodeCanvas.classList.add('visible');
	const rect = bodeCanvas.getBoundingClientRect();
	const dpr = window.devicePixelRatio || 1;
	const w = Math.max(240, Math.floor((rect.width || 500) * dpr));
	const h = Math.max(150, Math.floor((rect.height || 170) * dpr));
	if (bodeCanvas.width !== w || bodeCanvas.height !== h) {
		bodeCanvas.width = w;
		bodeCanvas.height = h;
	}
	const ctx = bodeCanvas.getContext('2d');
	if (!ctx)
		return;

	ctx.fillStyle = '#0f1110';
	ctx.fillRect(0, 0, w, h);

	const padL = 44 * dpr;
	const padR = 14 * dpr;
	const padT = 18 * dpr;
	const padB = 22 * dpr;
	const plotW = Math.max(40, w - padL - padR);
	const plotH = Math.max(40, h - padT - padB);

	const allHz = seriesList.flatMap(s => s.hz).filter(v => v > 0);
	const minLog = Math.log10(Math.max(1, Math.min(...allHz)));
	const maxLog = Math.log10(Math.max(10, Math.max(...allHz)));
	const logSpan = Math.max(0.5, maxLog - minLog);

	const toDb = (mag: number) => 20 * Math.log10(Math.max(1e-6, mag));
	const allDb = seriesList.flatMap(s => s.magnitude.map(toDb));
	const minDb = Math.floor(Math.min(...allDb, -40) / 10) * 10;
	const maxDb = Math.ceil(Math.max(...allDb, 6) / 10) * 10;
	const dbSpan = Math.max(10, maxDb - minDb);

	ctx.strokeStyle = '#222723';
	ctx.fillStyle = '#8b9487';
	ctx.font = `${9.5 * dpr}px ui-monospace, monospace`;

	// Horizontal dB grid
	for (let db = minDb; db <= maxDb; db += 20) {
		const y = padT + ((maxDb - db) / dbSpan) * plotH;
		ctx.beginPath();
		ctx.moveTo(padL, y);
		ctx.lineTo(w - padR, y);
		ctx.stroke();
		ctx.fillText(`${db}dB`, 4 * dpr, y + 3 * dpr);
	}

	// Vertical log-decade grid
	for (let dec = Math.ceil(minLog); dec <= Math.floor(maxLog); dec++) {
		const x = padL + ((dec - minLog) / logSpan) * plotW;
		ctx.beginPath();
		ctx.moveTo(x, padT);
		ctx.lineTo(x, h - padB);
		ctx.stroke();
		const f = 10 ** dec;
		const lbl = f >= 1e6 ? `${f / 1e6}M` : f >= 1e3 ? `${f / 1e3}k` : `${f}`;
		ctx.fillText(`${lbl}Hz`, x - 10 * dpr, h - 6 * dpr);
	}

	const colors = ['#4ade80', '#60a5fa', '#fbbf24', '#f472b6', '#a78bfa', '#2dd4bf'];
	seriesList.forEach((s, idx) => {
		const color = colors[idx % colors.length];
		ctx.strokeStyle = color;
		ctx.lineWidth = 1.6 * dpr;
		ctx.beginPath();
		let started = false;
		for (let i = 0; i < s.hz.length && i < s.magnitude.length; i++) {
			const f = s.hz[i];
			if (f <= 0)
				continue;
			const x = padL + ((Math.log10(f) - minLog) / logSpan) * plotW;
			const y = padT + ((maxDb - toDb(s.magnitude[i])) / dbSpan) * plotH;
			if (!started) {
				ctx.moveTo(x, y);
				started = true;
			}
			else {
				ctx.lineTo(x, y);
			}
		}
		ctx.stroke();
		// Legend
		ctx.fillStyle = color;
		ctx.fillText(s.label, padL + (idx * 105) * dpr, 12 * dpr);
	});
}

function syncParametricTargetOptions(mapped: MappedComponentSummary[]): void {
	const sweepable = mapped.filter(m => m.kind === 'passive' || /resistor|capacitor|inductor/i.test(m.litzType));
	const key = sweepable.map(m => `${m.litzId}:${m.designator}`).join('|');
	if (key === lastParamTargetKey)
		return;
	lastParamTargetKey = key;
	paramTargetSelect.innerHTML = '<option value="">选参数器件</option>';
	for (const m of sweepable) {
		const opt = document.createElement('option');
		opt.value = m.litzId;
		opt.textContent = `${m.designator} (${m.litzType.replace('litz-', '')})`;
		paramTargetSelect.appendChild(opt);
	}
}

function renderHealth(
	health: HealthReport | null,
	parasiticsCount: number,
	spiceDeck?: string,
	acSweep?: FidelityAc | null,
	parametricAc?: ParametricSweepResult | null,
	dcOp?: DcOpSummary | null,
	scopeFft?: ScopeFftReport | null,
	scopeMath?: ScopeMathReport | null,
	monteCarlo?: MonteCarloReport | null,
): void {
	parasiticSummaryEl.textContent = parasiticsCount > 0 ? `已注入 ${parasiticsCount} 条 PCB RLC 寄生网络` : '';
	dcOpHighlighted = Boolean(dcOp?.highlighted);
	btnDcOp.classList.toggle('active', dcOpHighlighted);

	const totalAlerts = health ? health.summary.errors + health.summary.warnings : 0;
	badgeHealthEl.textContent = String(totalAlerts);
	badgeHealthEl.className = `tab-badge ${health && health.summary.errors > 0 ? 'err' : totalAlerts > 0 ? 'warn' : ''}`;

	const renderKey = JSON.stringify({ health, spiceDeck, acSweep, parametricAc, dcOp, scopeFft, scopeMath, monteCarlo });
	if (renderKey === lastHealthRenderKey)
		return;
	lastHealthRenderKey = renderKey;

	drawBodePlot(acSweep, parametricAc);

	if (!health && !spiceDeck && !dcOp && !scopeFft && !scopeMath && !monteCarlo) {
		healthContentEl.innerHTML = '<div class="card-detail">运行仿真后将自动采集工作点、电流功耗与 PI/SI 健康状态。</div>';
		return;
	}

	healthContentEl.innerHTML = '';
	if (scopeFft) {
		const card = document.createElement('div');
		card.className = 'card';
		card.innerHTML = `<div class="card-head"><span>FFT 频谱 (${scopeFft.fftSize} 点 · ${Math.round(scopeFft.sampleRateHz)} Hz)</span><span class="card-detail">基波 ${scopeFft.fundamentalHz.toFixed(1)} Hz (${scopeFft.fundamentalMagDb.toFixed(1)} dBV) · THD ${scopeFft.thdPercent.toFixed(2)}% (${scopeFft.thdDb.toFixed(1)} dB) · DC ${scopeFft.dcVolts.toFixed(3)}V · RMS ${scopeFft.rmsVolts.toFixed(3)}V</span></div>`;
		const topBins = [...scopeFft.bins].sort((a, b) => b.magVolts - a.magVolts).slice(0, 8);
		if (topBins.length > 0) {
			const table = document.createElement('table');
			table.className = 'mini';
			const rows = topBins.map(b => `<tr><td>${b.hz.toFixed(1)} Hz</td><td>${b.magVolts.toFixed(4)} V</td><td>${b.magDbv.toFixed(1)} dBV</td><td>${b.phaseDeg.toFixed(1)}°</td></tr>`).join('');
			table.innerHTML = `<thead><tr><th>频率</th><th>幅值</th><th>dBV</th><th>相位</th></tr></thead><tbody>${rows}</tbody>`;
			card.appendChild(table);
		}
		healthContentEl.appendChild(card);
	}
	if (scopeMath) {
		const card = document.createElement('div');
		card.className = 'card';
		const st = scopeMath.stats;
		card.innerHTML = `<div class="card-head"><span>波形数学统计 (${st.count} 采样)</span><span class="card-detail">Min ${st.min.toFixed(3)}V · Max ${st.max.toFixed(3)}V · Vpp ${st.peakToPeak.toFixed(3)}V · Mean ${st.mean.toFixed(3)}V · RMS ${st.rms.toFixed(3)}V</span></div>`;
		healthContentEl.appendChild(card);
	}
	if (monteCarlo) {
		const card = document.createElement('div');
		card.className = 'card';
		card.innerHTML = `<div class="card-head"><span>蒙特卡洛容差分析 (${monteCarlo.runs} 次)</span><span class="card-detail">基准 ${monteCarlo.baseline.toFixed(3)}V · 均值 ${monteCarlo.mean.toFixed(3)}V · σ ${monteCarlo.stdDev.toFixed(4)}V · [P5, P95] [${monteCarlo.p5.toFixed(3)}, ${monteCarlo.p95.toFixed(3)}]V · [Min, Max] [${monteCarlo.min.toFixed(3)}, ${monteCarlo.max.toFixed(3)}]V</span></div>`;
		healthContentEl.appendChild(card);
	}
	if (spiceDeck) {
		const pre = document.createElement('pre');
		pre.className = 'term';
		pre.style.cssText = 'border:1px solid var(--line);background:#0f1110;max-height:110px;';
		pre.textContent = spiceDeck;
		healthContentEl.appendChild(pre);
	}

	if (dcOp && dcOp.nodes.length > 0) {
		const card = document.createElement('div');
		card.className = 'card';
		card.innerHTML = `<div class="card-head"><span>DC 直流工作点 (${dcOp.nodes.length} 节点)</span></div>`;
		const table = document.createElement('table');
		table.className = 'mini';
		const rows = dcOp.nodes.slice(0, 20).map(n => `<tr><td>${n.name}</td><td>${n.volts.toFixed(3)} V</td></tr>`).join('');
		table.innerHTML = `<thead><tr><th>节点</th><th>直流电压</th></tr></thead><tbody>${rows}</tbody>`;
		card.appendChild(table);
		healthContentEl.appendChild(card);
	}

	if (health) {
		for (const d of health.diagnostics) {
			const card = document.createElement('div');
			card.className = `card ${d.severity}`;
			const head = document.createElement('div');
			head.className = 'card-head';
			head.innerHTML = `<span>${d.title}</span>`;

			const btns = document.createElement('div');
			btns.style.display = 'flex';
			btns.style.gap = '4px';
			if (d.primitiveId) {
				const probeBtn = document.createElement('button');
				probeBtn.type = 'button';
				probeBtn.textContent = '定位器件';
				probeBtn.addEventListener('click', () => sendCmd({ cmd: 'cross-probe', primitiveId: d.primitiveId }));
				btns.appendChild(probeBtn);
			}
			if (d.action) {
				const act = d.action;
				const wbBtn = document.createElement('button');
				wbBtn.type = 'button';
				wbBtn.className = 'primary';
				wbBtn.textContent = act.label;
				wbBtn.addEventListener('click', () => sendCmd({
					cmd: 'apply-writeback',
					primitiveId: act.primitiveId,
					designator: act.designator,
					newValue: act.newValue,
				}));
				btns.appendChild(wbBtn);
			}
			head.appendChild(btns);
			card.appendChild(head);

			const detail = document.createElement('div');
			detail.className = 'card-detail';
			detail.textContent = d.detail;
			card.appendChild(detail);
			healthContentEl.appendChild(card);
		}

		if (health.readings.length > 0) {
			const table = document.createElement('table');
			table.className = 'mini';
			const rows = health.readings.slice(0, 30).map(r =>
				`<tr><td>${r.designator}</td><td>${r.litzType}</td><td>${r.voltageDiffV ?? '-'} V</td><td>${r.currentMa ?? '-'} mA</td><td>${r.powerMw ?? '-'} mW</td></tr>`,
			).join('');
			table.innerHTML = `<thead><tr><th>位号</th><th>模型</th><th>压差</th><th>电流</th><th>功耗</th></tr></thead><tbody>${rows}</tbody>`;
			healthContentEl.appendChild(table);
		}
	}
}

// --- Custom Part Modal (with .zip package support) ---
function formatPinMapText(pinMap?: Record<string, string>): string {
	if (!pinMap)
		return '';
	return Object.entries(pinMap).map(([k, v]) => `${k}=${v}`).join(', ');
}

function parsePinMapText(raw: string): Record<string, string> | undefined {
	const out: Record<string, string> = {};
	for (const seg of raw.split(/[,;\n]/)) {
		const trimmed = seg.trim();
		if (!trimmed)
			continue;
		const eqIdx = trimmed.indexOf('=');
		if (eqIdx <= 0)
			continue;
		const k = trimmed.slice(0, eqIdx).trim();
		const v = trimmed.slice(eqIdx + 1).trim();
		if (k && v)
			out[k] = v;
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

function resetCustomPartForm(prefillKey = '', prefillNote = '', pins: Array<{ number: string; name: string }> = []): void {
	selectedCustomPartKey = prefillKey;
	currentCustomTargetPins = pins;
	cpKeyInput.value = prefillKey;
	cpTypeInput.value = '';
	cpKindSelect.value = 'analog';
	cpFallbackSelect.value = '';
	cpPinMapInput.value = '';
	cpSpiceInput.value = '';
	cpNoteInput.value = prefillNote;
}

function loadCustomPartIntoForm(rule: CachedPartRule): void {
	selectedCustomPartKey = rule.key;
	cpKeyInput.value = rule.key;
	cpTypeInput.value = rule.litzType;
	cpKindSelect.value = rule.kind;
	cpFallbackSelect.value = rule.fallback ?? '';
	cpPinMapInput.value = formatPinMapText(rule.pinMap);
	cpSpiceInput.value = rule.vendorSpice?.libraryText ?? '';
	cpNoteInput.value = rule.note ?? '';
	lastCustomPartsRenderKey = '';
	renderCustomPartsList();
}

function renderCustomPartsList(): void {
	const q = cpSearchInput.value.trim().toLowerCase();
	const totalCount = cachedCustomParts.length + cachedPartPackages.length;
	btnOpenCustomParts.textContent = `Custom Part (${totalCount})`;

	const key = `${JSON.stringify(cachedCustomParts)}|${JSON.stringify(cachedPartPackages)}|${selectedCustomPartKey}|${q}`;
	if (key === lastCustomPartsRenderKey)
		return;
	lastCustomPartsRenderKey = key;

	const items = cachedCustomParts.filter(item =>
		!q || item.key.toLowerCase().includes(q) || item.litzType.toLowerCase().includes(q) || (item.note ?? '').toLowerCase().includes(q),
	);
	const pkgs = cachedPartPackages.filter(pkg =>
		!q || pkg.name.toLowerCase().includes(q) || pkg.types.some(t => t.toLowerCase().includes(q)),
	);

	cpListEl.innerHTML = '';
	for (const pkg of pkgs) {
		const row = document.createElement('div');
		row.className = 'cp-item';
		row.style.borderLeft = '3px solid var(--accent)';
		const head = document.createElement('div');
		head.className = 'cp-item-head';
		head.innerHTML = `<span>📦 ${pkg.name}</span>`;
		const delBtn = document.createElement('button');
		delBtn.type = 'button';
		delBtn.className = 'danger';
		delBtn.style.cssText = 'padding:1px 6px;font-size:10px;';
		delBtn.textContent = '卸载';
		delBtn.addEventListener('click', () => sendCmd({ cmd: 'remove-part-package', name: pkg.name }));
		head.appendChild(delBtn);
		row.appendChild(head);

		const meta = document.createElement('div');
		meta.className = 'cp-item-meta';
		meta.textContent = `${pkg.types.join(', ')}${pkg.spiceLabels.length ? ' · SPICE' : ''}`;
		row.appendChild(meta);
		cpListEl.appendChild(row);
	}

	if (items.length === 0 && pkgs.length === 0) {
		cpListEl.innerHTML = '<div class="card-detail" style="padding:6px;">暂无匹配的 Custom Part，可点击右上角「导入 Part 包 (.zip)」或右侧新建。</div>';
		return;
	}
	for (const item of items) {
		const row = document.createElement('div');
		row.className = `cp-item ${item.key === selectedCustomPartKey ? 'active' : ''}`;
		row.addEventListener('click', () => loadCustomPartIntoForm(item));

		const head = document.createElement('div');
		head.className = 'cp-item-head';
		head.innerHTML = `<span>${item.key}</span>`;
		const delBtn = document.createElement('button');
		delBtn.type = 'button';
		delBtn.className = 'danger';
		delBtn.style.cssText = 'padding:1px 6px;font-size:10px;';
		delBtn.textContent = '删除';
		delBtn.addEventListener('click', (ev) => {
			ev.stopPropagation();
			sendCmd({ cmd: 'delete-custom-part', cacheKey: item.key });
			if (selectedCustomPartKey === item.key)
				resetCustomPartForm();
		});
		head.appendChild(delBtn);
		row.appendChild(head);

		const tags = [item.kind, item.litzType];
		if (item.vendorSpice)
			tags.push('SPICE');
		else if (item.fallback)
			tags.push(item.fallback);
		const meta = document.createElement('div');
		meta.className = 'cp-item-meta';
		meta.textContent = tags.join(' · ');
		row.appendChild(meta);
		cpListEl.appendChild(row);
	}
}

function openCustomPartModal(prefill?: { key?: string; note?: string; pins?: Array<{ number: string; name: string }> }): void {
	cpModalEl.classList.add('open');
	if (prefill?.pins)
		currentCustomTargetPins = prefill.pins;
	if (prefill?.key) {
		const existing = cachedCustomParts.find(c => c.key === prefill.key.trim().toUpperCase());
		if (existing)
			loadCustomPartIntoForm(existing);
		else
			resetCustomPartForm(prefill.key, prefill.note ?? '', prefill.pins ?? []);
	}
	lastCustomPartsRenderKey = '';
	renderCustomPartsList();
}

function closeCustomPartModal(): void {
	cpModalEl.classList.remove('open');
}

// --- Mapper Tab (with dirty check) ---
function renderMapper(mapped: MappedComponentSummary[], unmapped: UnmappedComponentSummary[], customCount: number): void {
	latestUnmapped = unmapped;
	badgeUnmappedEl.textContent = String(unmapped.length);
	badgeUnmappedEl.className = `tab-badge ${unmapped.length > 0 ? 'warn' : ''}`;
	mapperSummaryEl.textContent = `已映射 ${mapped.length} 个 · 未映射 ${unmapped.length} 个 · Custom Part ${customCount} 条`;

	const key = `${JSON.stringify(mapped)}|${JSON.stringify(unmapped)}|${customCount}`;
	if (key === lastMapperRenderKey)
		return;
	lastMapperRenderKey = key;

	mapperListEl.innerHTML = '';
	for (const u of unmapped) {
		const card = document.createElement('div');
		card.className = 'card warn';
		const head = document.createElement('div');
		head.className = 'card-head';
		head.innerHTML = `<span>未映射 · ${u.designator} (${u.name})</span>`;
		const regBtn = document.createElement('button');
		regBtn.type = 'button';
		regBtn.textContent = '注册为 Custom Part';
		regBtn.addEventListener('click', () => {
			const k = u.lcscPart || u.manufacturerPart || u.name;
			sendCmd({ cmd: 'cross-probe', primitiveId: u.primitiveId });
			openCustomPartModal({ key: k, note: `${u.designator} (${u.footprint || u.name})`, pins: u.pins });
		});
		head.appendChild(regBtn);
		card.appendChild(head);

		const detail = document.createElement('div');
		detail.className = 'card-detail';
		detail.textContent = `LCSC: ${u.lcscPart || '无'} · 封装: ${u.footprint || '无'} · 引脚: ${u.pins.map(p => `${p.number}:${p.name}(${p.net || 'NC'})`).join(', ')}`;
		card.appendChild(detail);
		mapperListEl.appendChild(card);
	}

	if (mapped.length > 0) {
		const table = document.createElement('table');
		table.className = 'mini';
		const rows = mapped.map(m =>
			`<tr><td>${m.designator}</td><td>${m.litzType}</td><td>${m.source}</td><td>${m.lcscPart ?? '-'}</td></tr>`,
		).join('');
		table.innerHTML = `<thead><tr><th>位号</th><th>Litz 模型</th><th>来源</th><th>LCSC</th></tr></thead><tbody>${rows}</tbody>`;
		mapperListEl.appendChild(table);
	}
}

// --- Multi-board Serial Console ---
function syncSerialInputTarget(boards: SimStatePayload['boards']): void {
	if (boards.length <= 1) {
		boardSelect.style.display = 'none';
		serialInput.placeholder = '向 MCU UART0 / MicroPython REPL 发送命令…';
		return;
	}
	if (activeSerialTab === '__all__') {
		boardSelect.style.display = 'inline-flex';
		serialInput.placeholder = '向选中板卡 UART0 / MicroPython REPL 发送命令…';
	}
	else {
		boardSelect.style.display = 'none';
		boardSelect.value = activeSerialTab;
		serialInput.placeholder = `向 ${activeSerialTab} 发送命令…`;
	}
}

function renderSerialSubtabs(boards: SimStatePayload['boards']): void {
	if (boards.length <= 1) {
		serialSubtabsEl.classList.remove('visible');
		serialSubtabsEl.innerHTML = '';
		activeSerialTab = '__all__';
		lastSerialBoardsKey = '';
		syncSerialInputTarget(boards);
		return;
	}
	if (activeSerialTab !== '__all__' && !boards.some(b => b.id === activeSerialTab)) {
		activeSerialTab = '__all__';
	}
	if (boardSelect.options.length !== boards.length) {
		boardSelect.innerHTML = boards.map(b => `<option value="${b.id}">${b.id} (${b.name})</option>`).join('');
	}
	const key = `${boards.map(b => `${b.id}:${b.name}`).join(',')}|${activeSerialTab}|${Array.from(serialUnread).join(',')}`;
	if (key === lastSerialBoardsKey) {
		syncSerialInputTarget(boards);
		return;
	}
	lastSerialBoardsKey = key;
	serialSubtabsEl.classList.add('visible');
	serialSubtabsEl.innerHTML = '';

	const tabs: Array<{ id: string; label: string }> = [
		{ id: '__all__', label: '全部' },
		...boards.map(b => ({ id: b.id, label: b.name && b.name !== b.id ? `${b.id} (${b.name})` : b.id })),
	];
	for (const tab of tabs) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = `serial-subtab ${activeSerialTab === tab.id ? 'active' : ''} ${serialUnread.has(tab.id) ? 'unread' : ''}`;
		btn.textContent = tab.label;
		btn.addEventListener('click', () => {
			activeSerialTab = tab.id;
			serialUnread.delete(tab.id);
			lastSerialBoardsKey = '';
			renderSerialSubtabs(boards);
			serialEl.textContent = serialBuffers.get(activeSerialTab) ?? '';
			serialEl.scrollTop = serialEl.scrollHeight;
		});
		serialSubtabsEl.appendChild(btn);
	}
	syncSerialInputTarget(boards);
}

// --- Main State Sync ---
function applyState(state: SimStatePayload): void {
	currentSelectedBoardId = state.selectedBoardId;
	cachedCustomParts = state.customParts ?? [];
	cachedPartPackages = state.partPackages ?? [];

	if (!lastSpeedHydrated && state.speedMultiplier) {
		lastSpeedHydrated = true;
		const opt = Array.from(speedSelect.options).find(o => Number(o.value) === state.speedMultiplier);
		if (opt)
			speedSelect.value = opt.value;
	}
	if (!lastCliUrlHydrated && state.lastCliUrl && !cliUrlInput.value) {
		lastCliUrlHydrated = true;
		cliUrlInput.value = state.lastCliUrl;
	}

	setStatus(state.status, Boolean(state.error));
	runBtn.textContent = state.running ? '暂停' : '运行';
	runBtn.classList.toggle('running', state.running);
	solverPill.textContent = state.solverMode || (state.analog ? '自动: SPICE/MNA' : '自动: 数字高速');
	parasiticsToggle.checked = state.parasiticsEnabled;
	audioBtn.classList.toggle('active', state.audioActive);
	const readyBoards = state.boardSlots.filter(s => s.hasApp).length;
	btnBoardsShortcut.textContent = state.boardSlots.length > 0
		? `多板: ${readyBoards}/${state.boardSlots.length} 固件`
		: '多板固件';
	cliBuildBtn.textContent = state.selectedBoardId ? `CLI 编译推送 (--board ${state.selectedBoardId})` : 'CLI 编译推送';

	if (state.cliStatus.state === 'connected') {
		cliPill.textContent = `● CLI · ${state.cliStatus.project || 'projs'}`;
		cliPill.classList.add('connected');
	}
	else if (state.cliStatus.state === 'connecting') {
		cliPill.textContent = '● CLI 连接中…';
		cliPill.classList.remove('connected');
	}
	else {
		cliPill.textContent = '● 离线';
		cliPill.classList.remove('connected');
	}

	if (state.audioActive && state.audioChunkBase64) {
		playLiveAudioChunk(state.audioChunkBase64, state.audioSampleRate, state.audioChannels);
	}

	renderSerialSubtabs(state.boards);
	renderIoBar(state);
	renderDisplayFrame(state.displayFrame, state.hasTouch);
	scopeMetaEl.textContent = `${state.ms.toFixed(1)} ms · ${state.probes.length} 探针${state.heap ? ` · Heap ${Math.round(state.heap / 1024)}KB` : ''}`;
	renderProbeCandidates(state.probeCandidates ?? []);
	renderProbeBar(state.probes);
	drawScope(state.probes, state.ms, state.decodes);
	syncCodeEditorOnState(state.boardSlots);
	renderBoardsTab(state.boardSlots, state.selectedBoardId);
	renderStorageParts(state.storageParts ?? []);
	renderDecodes(state.decodes);
	renderDebugTab(state.debug, state.boards);
	syncParametricTargetOptions(state.mapped);
	renderHealth(
		state.health,
		state.injectedParasitics.length,
		state.spiceDeck,
		state.acSweep,
		state.parametricAc,
		state.dcOp,
		state.scopeFft,
		state.scopeMath,
		state.monteCarlo,
	);
	renderMapper(state.mapped, state.unmapped, cachedCustomParts.length + cachedPartPackages.length);
	renderCustomPartsList();

	let unreadChanged = false;
	if (state.serialChunk) {
		const prevAll = serialBuffers.get('__all__') ?? '';
		serialBuffers.set('__all__', (prevAll + state.serialChunk).slice(-16000));
	}
	if (state.serialChunks) {
		for (const [bId, chunk] of Object.entries(state.serialChunks)) {
			if (!chunk)
				continue;
			const prev = serialBuffers.get(bId) ?? '';
			serialBuffers.set(bId, (prev + chunk).slice(-16000));
			if (state.boards.length > 1 && bId !== activeSerialTab && !serialUnread.has(bId)) {
				serialUnread.add(bId);
				unreadChanged = true;
			}
		}
	}
	if (unreadChanged) {
		lastSerialBoardsKey = '';
		renderSerialSubtabs(state.boards);
	}
	const activeChunk = activeSerialTab === '__all__'
		? state.serialChunk
		: state.serialChunks?.[activeSerialTab];
	if (activeChunk) {
		serialEl.textContent = serialBuffers.get(activeSerialTab) ?? '';
		serialEl.scrollTop = serialEl.scrollHeight;
		parseSerialNumbers(activeChunk);
		drawSerialPlot();
	}
}

function boot(): void {
	log(`UI mounted · hasBus=${Boolean(eda?.sys_MessageBus)}`);
	setStatus('连接仿真引擎…');

	cpTypePresets.innerHTML = LITZ_BUILTIN_CATALOG
		.map(c => `<option value="${c.type}" label="${c.name} · ${c.description}"></option>`)
		.join('');

	eda?.sys_MessageBus?.subscribe('litz:sim-state', (msg: unknown) => {
		if (!msg)
			return;
		applyState(msg as SimStatePayload);
	});

	eda?.sys_MessageBus?.subscribe('litz:schematic-dirty', () => {
		dirtyPill.style.display = 'inline-flex';
	});

	eda?.sys_MessageBus?.subscribe('litz:canvas-selection', (msg: unknown) => {
		const sel = msg as { count?: number; designator?: string; net?: string };
		if (sel?.designator)
			log(`画布选中: ${sel.designator}${sel.net ? ` (${sel.net})` : ''}`);
	});

	eda?.sys_MessageBus?.subscribe('litz:open-modal', (msg: unknown) => {
		const payload = msg as { modal?: string };
		if (payload?.modal === 'custom-parts')
			openCustomPartModal();
	});

	eda?.sys_MessageBus?.subscribe('litz:sim-log', (msg: unknown) => {
		const payload = msg as { msg?: string };
		if (payload?.msg)
			log(payload.msg);
	});

	eda?.sys_MessageBus?.subscribe('litz:sim-export', (msg: unknown) => {
		const payload = msg as { kind?: string; filename?: string; text?: string; toml?: string; bytesBase64?: string };
		if (!payload)
			return;
		if (payload.bytesBase64 && payload.filename) {
			const mime = payload.kind === 'wav' ? 'audio/wav' : 'application/octet-stream';
			downloadBase64Binary(payload.filename, payload.bytesBase64, mime);
			return;
		}
		if (payload.text && payload.filename) {
			downloadTextFile(payload.filename, payload.text);
		}
		if (payload.toml) {
			downloadTextFile('litz.toml', payload.toml);
		}
	});

	sendCmd({ cmd: 'ready' });
}

parasiticsToggle.addEventListener('change', () => sendCmd({ cmd: 'set-parasitics', parasitics: parasiticsToggle.checked }));
speedSelect.addEventListener('change', () => sendCmd({ cmd: 'set-speed', speed: Number(speedSelect.value) }));
runBtn.addEventListener('click', () => sendCmd({ cmd: 'toggle-run' }));
stepTickBtn.addEventListener('click', () => sendCmd({ cmd: 'step-tick' }));
step1msBtn.addEventListener('click', () => sendCmd({ cmd: 'step-ms', stepMs: 1 }));
resetBtn.addEventListener('click', () => {
	serialBuffers.clear();
	serialUnread.clear();
	lastSerialBoardsKey = '';
	serialEl.textContent = '';
	serialPlotSeries.length = 0;
	cursorT1Ns = null;
	cursorT2Ns = null;
	sendCmd({ cmd: 'reset' });
});
audioBtn.addEventListener('click', () => sendCmd({ cmd: 'toggle-audio' }));
dirtyPill.addEventListener('click', () => {
	dirtyPill.style.display = 'none';
	sendCmd({ cmd: 'sync-schematic' });
});
btnBoardsShortcut.addEventListener('click', () => switchTab('boards'));
btnOpenCustomParts.addEventListener('click', () => openCustomPartModal());
btnMapperSync.addEventListener('click', () => {
	dirtyPill.style.display = 'none';
	sendCmd({ cmd: 'sync-schematic' });
});
btnSyncAllPages.addEventListener('click', () => {
	dirtyPill.style.display = 'none';
	sendCmd({ cmd: 'sync-all-pages' });
});
btnMapperCustomParts.addEventListener('click', () => openCustomPartModal());

// Top Menubar
function closeAllMenus(): void {
	document.querySelectorAll('.menu-item.open').forEach(el => el.classList.remove('open'));
}

document.querySelectorAll<HTMLButtonElement>('.menu-trigger').forEach((btn) => {
	btn.addEventListener('click', (ev) => {
		ev.stopPropagation();
		const item = btn.closest('.menu-item');
		const wasOpen = item?.classList.contains('open');
		closeAllMenus();
		if (!wasOpen)
			item?.classList.add('open');
	});
});

document.addEventListener('click', () => closeAllMenus());
document.addEventListener('keydown', (ev) => {
	if (ev.key === 'Escape') {
		closeAllMenus();
		closeCustomPartModal();
	}
});

document.querySelectorAll<HTMLButtonElement>('[data-menu-action]').forEach((btn) => {
	btn.addEventListener('click', () => {
		const act = btn.dataset.menuAction;
		closeAllMenus();
		const actions: Record<string, () => void> = {
			'sync-schematic': () => {
				dirtyPill.style.display = 'none';
				sendCmd({ cmd: 'sync-schematic' });
			},
			'sync-all-pages': () => {
				dirtyPill.style.display = 'none';
				sendCmd({ cmd: 'sync-all-pages' });
			},
			'export-proj': () => sendCmd({ cmd: 'export-litz-project' }),
			'export-bom-report': () => sendCmd({ cmd: 'export-bom-report' }),
			'export-csv': () => sendCmd({ cmd: 'export-csv' }),
			'export-vcd': () => sendCmd({ cmd: 'export-vcd' }),
			'export-wav': () => sendCmd({ cmd: 'export-wav' }),
			'toggle-run': () => sendCmd({ cmd: 'toggle-run' }),
			'step-tick': () => sendCmd({ cmd: 'step-tick' }),
			'step-1ms': () => sendCmd({ cmd: 'step-ms', stepMs: 1 }),
			'reset': () => resetBtn.click(),
			'toggle-parasitics': () => sendCmd({ cmd: 'set-parasitics', parasitics: !parasiticsToggle.checked }),
			'toggle-audio': () => sendCmd({ cmd: 'toggle-audio' }),
			'open-custom-parts': () => openCustomPartModal(),
			'run-health': () => {
				switchTab('health');
				sendCmd({ cmd: 'run-health' });
			},
			'view-spice-deck': () => {
				switchTab('health');
				sendCmd({ cmd: 'get-spice-deck' });
			},
			'open-cli': () => switchTab('cli'),
		};
		if (act && actions[act])
			actions[act]();
		else if (act?.startsWith('tab-'))
			switchTab(act.slice(4));
	});
});

toggleSerialPlotBtn.addEventListener('click', () => {
	showSerialPlot = !showSerialPlot;
	serialPlotCanvas.style.display = showSerialPlot ? 'block' : 'none';
	toggleSerialPlotBtn.classList.toggle('active', showSerialPlot);
	drawSerialPlot();
});

probeForm.addEventListener('submit', (e) => {
	e.preventDefault();
	const point = probePointInput.value.trim();
	if (!point)
		return;
	probePointInput.value = '';
	sendCmd({ cmd: 'add-probe', point });
});

probeFromSelBtn.addEventListener('click', () => {
	sendCmd({ cmd: 'add-probe-from-selection' });
});

decoderForm.addEventListener('submit', (e) => {
	e.preventDefault();
	const spec = decoderSpecInput.value.trim();
	if (!spec)
		return;
	decoderSpecInput.value = '';
	sendCmd({ cmd: 'add-decoder', spec });
});

debugBoardSelect.addEventListener('change', () => sendCmd({ cmd: 'debug-select-board', boardId: debugBoardSelect.value }));
debugStepBtn.addEventListener('click', () => sendCmd({ cmd: 'debug-step', boardId: debugBoardSelect.value }));
debugRunBtn.addEventListener('click', () => sendCmd({ cmd: 'debug-run', boardId: debugBoardSelect.value }));
debugBpAddBtn.addEventListener('click', () => {
	const raw = debugBpInput.value.trim();
	const addr = Number.parseInt(raw, raw.startsWith('0x') ? 16 : 10);
	if (Number.isFinite(addr))
		sendCmd({ cmd: 'debug-bp-add', boardId: debugBoardSelect.value, addr });
});
debugBpClearBtn.addEventListener('click', () => sendCmd({ cmd: 'debug-bp-clear', boardId: debugBoardSelect.value }));
debugMemBtn.addEventListener('click', () => {
	const raw = debugMemInput.value.trim() || '0x3fc80000';
	const addr = Number.parseInt(raw, raw.startsWith('0x') ? 16 : 10);
	if (Number.isFinite(addr))
		sendCmd({ cmd: 'debug-mem', boardId: debugBoardSelect.value, addr });
});

btnRunHealth.addEventListener('click', () => sendCmd({ cmd: 'run-health' }));
btnRunHealthDrc.addEventListener('click', () => sendCmd({ cmd: 'run-health-drc' }));
btnDcOp.addEventListener('click', () => sendCmd({ cmd: 'highlight-dc-op', enabled: !dcOpHighlighted }));
btnSpiceDeck.addEventListener('click', () => sendCmd({ cmd: 'get-spice-deck' }));
btnExportBom.addEventListener('click', () => sendCmd({ cmd: 'export-bom-report' }));

function parseSweepEndpoint(raw: string): { part: string; pin: string } | null {
	const s = raw.trim();
	const idx = s.indexOf(':');
	if (idx <= 0 || idx >= s.length - 1)
		return null;
	return { part: s.slice(0, idx).trim(), pin: s.slice(idx + 1).trim() };
}

btnRunAc.addEventListener('click', () => {
	const drive = parseSweepEndpoint(acDriveInput.value);
	const probe = parseSweepEndpoint(acProbeInput.value);
	if (!drive || !probe) {
		setStatus('请输入有效的激励源与探测点 (格式 part:pin)', true);
		return;
	}
	sendCmd({
		cmd: 'run-ac-sweep',
		drivePart: drive.part,
		drivePin: drive.pin,
		probePart: probe.part,
		probePin: probe.pin,
		startHz: Number(acStartInput.value) || 10,
		stopHz: Number(acStopInput.value) || 1_000_000,
		points: 64,
		sweep: acSweepSelect.value as 'decade' | 'octave' | 'linear',
	});
});

btnRunParam.addEventListener('click', () => {
	const targetId = paramTargetSelect.value;
	const values = paramValuesInput.value.split(/[,;\s]+/).map(v => v.trim()).filter(Boolean);
	const drive = parseSweepEndpoint(acDriveInput.value);
	const probe = parseSweepEndpoint(acProbeInput.value);
	if (!targetId || values.length === 0 || !drive || !probe) {
		setStatus('参数扫描需先选择器件、输入步进值，并填写激励源与探测点 (part:pin)', true);
		return;
	}
	sendCmd({
		cmd: 'run-parametric-sweep',
		targetId,
		values,
		drivePart: drive.part,
		drivePin: drive.pin,
		probePart: probe.part,
		probePin: probe.pin,
		startHz: Number(acStartInput.value) || 10,
		stopHz: Number(acStopInput.value) || 1_000_000,
		points: 48,
		sweep: acSweepSelect.value as 'decade' | 'octave' | 'linear',
	});
});

btnRunFft.addEventListener('click', () => {
	const probe = fftProbeInput.value.trim();
	if (!probe) {
		setStatus('请输入要进行 FFT 分析的探针名或 part:pin', true);
		return;
	}
	sendCmd({
		cmd: 'run-scope-fft',
		probe,
		fftSize: Number(fftSizeSelect.value) || 1024,
		hannWindow: fftHannToggle.checked,
	});
});

btnRunMath.addEventListener('click', () => {
	const left = mathLeftInput.value.trim();
	const op = mathOpSelect.value as 'add' | 'sub' | 'mul' | 'div' | 'abs';
	const right = mathRightInput.value.trim();
	if (!left || (op !== 'abs' && !right)) {
		setStatus('请输入有效的波形数学探针', true);
		return;
	}
	sendCmd({
		cmd: 'run-scope-math',
		left,
		...(right ? { right } : {}),
		op,
	});
});

btnRunMc.addEventListener('click', () => {
	const ep = parseSweepEndpoint(mcPointInput.value);
	if (!ep) {
		setStatus('请输入有效的蒙特卡洛探测点 (格式 part:pin)', true);
		return;
	}
	sendCmd({
		cmd: 'run-monte-carlo',
		part: ep.part,
		pin: ep.pin,
		runs: Number(mcRunsInput.value) || 50,
		tolerancePct: Number(mcTolInput.value) || 5,
		gaussian: true,
	});
});

cpCloseBtn.addEventListener('click', () => closeCustomPartModal());
cpModalEl.addEventListener('click', (ev) => {
	if (ev.target === cpModalEl)
		closeCustomPartModal();
});
cpSearchInput.addEventListener('input', () => renderCustomPartsList());
cpNewBtn.addEventListener('click', () => {
	resetCustomPartForm();
	lastCustomPartsRenderKey = '';
	renderCustomPartsList();
	cpKeyInput.focus();
});
cpResetBtn.addEventListener('click', () => resetCustomPartForm());

cpAutoPinmapBtn.addEventListener('click', () => {
	const keyUpper = cpKeyInput.value.trim().toUpperCase();
	const matchedUnmapped = latestUnmapped.find(u =>
		u.lcscPart.toUpperCase() === keyUpper
		|| u.manufacturerPart.toUpperCase() === keyUpper
		|| u.name.toUpperCase() === keyUpper,
	);
	const pins = currentCustomTargetPins.length > 0 ? currentCustomTargetPins : (matchedUnmapped?.pins ?? []);
	if (pins.length === 0) {
		setStatus('请先从「器件映射」点击未映射器件的「注册为 Custom Part」，以获取引脚列表', true);
		return;
	}
	const suggested = suggestPinMap(cpTypeInput.value.trim(), pins);
	const formatted = formatPinMapText(suggested);
	if (!formatted) {
		setStatus('未能自动匹配到引脚，请确认器件类型或手动填写', true);
		return;
	}
	cpPinMapInput.value = formatted;
	setStatus(`已自动匹配 ${Object.keys(suggested).length} 个引脚`);
});

cpHubInstallBtn.addEventListener('click', () => {
	const url = cpHubUrlInput.value.trim();
	if (!url) {
		setStatus('请输入 Litz Hub Part 包 .zip URL', true);
		return;
	}
	sendCmd({ cmd: 'install-hub-part', url });
});

cpForm.addEventListener('submit', (e) => {
	e.preventDefault();
	const key = cpKeyInput.value.trim();
	if (!key)
		return;
	sendCmd({
		cmd: 'register-part',
		cacheKey: key,
		litzType: cpTypeInput.value.trim() || 'litz-custom',
		kind: cpKindSelect.value,
		fallback: cpFallbackSelect.value || undefined,
		pinMap: parsePinMapText(cpPinMapInput.value),
		spiceText: cpSpiceInput.value.trim() || undefined,
		note: cpNoteInput.value.trim() || undefined,
	});
	selectedCustomPartKey = key.toUpperCase();
});

cpExportBtn.addEventListener('click', () => sendCmd({ cmd: 'export-cache' }));

cpImportZip.addEventListener('change', async () => {
	const file = cpImportZip.files?.[0];
	if (!file)
		return;
	const base64 = arrayBufferToBase64(await file.arrayBuffer());
	sendCmd({ cmd: 'install-part-package', name: file.name, base64 });
	cpImportZip.value = '';
});

cpImportFile.addEventListener('change', async () => {
	const file = cpImportFile.files?.[0];
	if (!file)
		return;
	const jsonText = await file.text();
	sendCmd({ cmd: 'import-cache', jsonText });
	cpImportFile.value = '';
});

cliForm.addEventListener('submit', (e) => {
	e.preventDefault();
	sendCmd({
		cmd: 'connect-cli',
		url: cliUrlInput.value.trim(),
		token: cliTokenInput.value.trim(),
	});
});
cliPresetMcpBtn.addEventListener('click', () => {
	cliUrlInput.value = 'ws://127.0.0.1:4193/ws';
	sendCmd({ cmd: 'connect-cli', url: cliUrlInput.value, token: cliTokenInput.value.trim() });
});
cliPresetCliBtn.addEventListener('click', () => {
	cliUrlInput.value = 'ws://127.0.0.1:4190';
	sendCmd({ cmd: 'connect-cli', url: cliUrlInput.value, token: cliTokenInput.value.trim() });
});

cliBuildBtn.addEventListener('click', () => sendCmd({ cmd: 'cli-build', boardId: currentSelectedBoardId ?? undefined }));
cliSaveBtn.addEventListener('click', () => sendCmd({ cmd: 'cli-save-project', projectName: 'easyeda-project' }));
cliDisconnectBtn.addEventListener('click', () => sendCmd({ cmd: 'disconnect-cli' }));

clearSerialBtn.addEventListener('click', () => {
	serialBuffers.set(activeSerialTab, '');
	serialEl.textContent = '';
	serialPlotSeries.length = 0;
	drawSerialPlot();
});

clearLogBtn.addEventListener('click', () => {
	bootLogEl.textContent = '';
});

serialForm.addEventListener('submit', (e) => {
	e.preventDefault();
	const text = serialInput.value;
	if (!text)
		return;
	const targetBoard = activeSerialTab !== '__all__'
		? activeSerialTab
		: (boardSelect.style.display !== 'none' && boardSelect.value ? boardSelect.value : undefined);
	sendCmd({
		cmd: 'serial-tx',
		text,
		...(targetBoard ? { boardId: targetBoard } : {}),
	});
	serialInput.value = '';
});

codeEditorEl.addEventListener('input', () => {
	if (!activeCodeTarget)
		return;
	codeDirty = true;
	updateCodeEditorHeader();
});

codeEditorEl.addEventListener('keydown', (ev) => {
	if (ev.key === 'Tab') {
		ev.preventDefault();
		const start = codeEditorEl.selectionStart;
		const end = codeEditorEl.selectionEnd;
		codeEditorEl.value = `${codeEditorEl.value.slice(0, start)}    ${codeEditorEl.value.slice(end)}`;
		codeEditorEl.selectionStart = start + 4;
		codeEditorEl.selectionEnd = start + 4;
		codeDirty = true;
		updateCodeEditorHeader();
	}
	else if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 's') {
		ev.preventDefault();
		saveActiveCode(false);
	}
	else if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
		ev.preventDefault();
		saveActiveCode(true);
	}
});

codeSaveBtn.addEventListener('click', () => saveActiveCode(false));
codeRunBtn.addEventListener('click', () => saveActiveCode(true));
codeExportBtn.addEventListener('click', () => {
	if (activeCodeTarget)
		downloadTextFile(activeCodeTarget.name, codeEditorEl.value);
});

boot();
