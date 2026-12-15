import type { DecodeRecord, ProbeRecord } from '@litz-sim/litz';
import type { SimStatePayload } from '../../src/engine';
import { sendCmd } from './bridge';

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
const scopeEmptyEl = document.querySelector<HTMLDivElement>('#scope-empty');
const scopeQuickListEl = document.querySelector<HTMLDivElement>('#scope-quick-list');

const TRACE_COLORS = ['#4ade80', '#fbbf24', '#60a5fa', '#f472b6', '#a78bfa', '#2dd4bf'];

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

let lastProbeBarStructKey = '';
let lastProbeCandidatesKey = '';

const scopeBaseCanvas = document.createElement('canvas');
const scopeBaseCtx = scopeBaseCanvas.getContext('2d');
let scopeRafId = 0;
let scopeWaveformDirty = true;
let cachedScopeViewW = 0;
let cachedScopeCssW = 0;
let cachedScopeCssH = 0;
let cachedScopeSpacerW = -1;
let cachedScopeStartNs = Number.NaN;
let cachedScopeSpanNs = Number.NaN;

export function setScopeMeta(text: string): void {
	scopeMetaEl.textContent = text;
}

export function resetScopeCursors(): void {
	cursorT1Ns = null;
	cursorT2Ns = null;
	cursorReadoutEl.textContent = '';
}

export function renderProbeCandidates(candidates: SimStatePayload['probeCandidates']): void {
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
	if (scopeQuickListEl) {
		scopeQuickListEl.innerHTML = '';
		for (const c of candidates.slice(0, 6)) {
			const btn = document.createElement('button');
			btn.type = 'button';
			btn.textContent = `+ ${c.label || c.point}`;
			btn.addEventListener('click', () => sendCmd({ cmd: 'add-probe', point: c.point }));
			scopeQuickListEl.appendChild(btn);
		}
		if (candidates.length === 0) {
			const selBtn = document.createElement('button');
			selBtn.type = 'button';
			selBtn.textContent = '从原理图选中添加探针';
			selBtn.addEventListener('click', () => sendCmd({ cmd: 'add-probe-from-selection' }));
			scopeQuickListEl.appendChild(selBtn);
		}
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

export function renderProbeBar(records: ProbeRecord[]): void {
	scopeEmptyEl?.classList.toggle('hidden', records.length > 0);
	const structKey = records.map(r => `${r.point}:${r.name}`).join('|');
	if (structKey !== lastProbeBarStructKey) {
		lastProbeBarStructKey = structKey;
		probeBarEl.innerHTML = '';
		records.forEach((rec, idx) => {
			const pill = document.createElement('span');
			pill.className = 'probe-pill';
			pill.dataset.probePoint = rec.point;
			const dot = document.createElement('span');
			dot.className = 'probe-dot';
			dot.style.background = TRACE_COLORS[idx % TRACE_COLORS.length];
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
			rmBtn.addEventListener('click', (ev) => {
				ev.stopPropagation();
				sendCmd({ cmd: 'remove-probe', point: rec.point });
			});
			pill.appendChild(dot);
			pill.appendChild(label);
			pill.appendChild(stat);
			pill.appendChild(rmBtn);
			probeBarEl.appendChild(pill);
		});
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

function upperBoundTuple(pts: ReadonlyArray<readonly [number, number]>, targetNs: number): number {
	let lo = 0;
	let hi = pts.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (pts[mid][0] <= targetNs)
			lo = mid + 1;
		else
			hi = mid;
	}
	return lo;
}

function lowerBoundTuple(pts: ReadonlyArray<readonly [number, number]>, targetNs: number): number {
	let lo = 0;
	let hi = pts.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (pts[mid][0] < targetNs)
			lo = mid + 1;
		else
			hi = mid;
	}
	return lo;
}

function sampleProbeValueAt(rec: ProbeRecord, tNs: number): string | null {
	if (rec.volts.length > 0) {
		const idx = Math.max(0, upperBoundTuple(rec.volts, tNs) - 1);
		return `${rec.volts[idx][1].toFixed(2)}V`;
	}
	if (rec.digital.length > 0) {
		const idx = Math.max(0, upperBoundTuple(rec.digital, tNs) - 1);
		return rec.digital[idx][1] ? 'H (1)' : 'L (0)';
	}
	return null;
}

function drawAnalogWaveformDecimated(
	ctx: CanvasRenderingContext2D,
	pts: ReadonlyArray<readonly [number, number]>,
	startNs: number,
	endNs: number,
	spanNs: number,
	gutterPx: number,
	plotW: number,
	topY: number,
	botY: number,
): void {
	if (pts.length < 2)
		return;
	const padNs = spanNs * 0.15;
	const minT = startNs - padNs;
	const maxT = endNs + padNs;
	const startIdx = Math.max(0, lowerBoundTuple(pts, minT) - 1);
	const endIdx = Math.min(pts.length, upperBoundTuple(pts, maxT) + 1);
	if (endIdx - startIdx < 2)
		return;

	const heightSpan = botY - topY;
	const invSpan = plotW / spanNs;
	const toY = (v: number) => {
		const norm = v <= 0 ? 0 : v >= 5 ? 1 : v / 5;
		return botY - norm * heightSpan;
	};

	ctx.beginPath();
	if (endIdx - startIdx <= plotW * 2) {
		for (let i = startIdx; i < endIdx; i++) {
			const x = gutterPx + (pts[i][0] - startNs) * invSpan;
			const y = toY(pts[i][1]);
			if (i === startIdx)
				ctx.moveTo(x, y);
			else
				ctx.lineTo(x, y);
		}
		ctx.stroke();
		return;
	}

	let started = false;
	let curCol = Number.NaN;
	let minY = 0;
	let maxY = 0;
	let lastY = 0;
	let colCount = 0;

	const flushCol = () => {
		if (colCount === 0)
			return;
		if (colCount > 1) {
			if (minY !== lastY)
				ctx.lineTo(curCol, minY);
			if (maxY !== minY)
				ctx.lineTo(curCol, maxY);
			ctx.lineTo(curCol, lastY);
		}
	};

	for (let i = startIdx; i < endIdx; i++) {
		const col = Math.floor(gutterPx + (pts[i][0] - startNs) * invSpan);
		const y = toY(pts[i][1]);
		if (col !== curCol) {
			flushCol();
			curCol = col;
			minY = y;
			maxY = y;
			lastY = y;
			colCount = 1;
			if (!started) {
				ctx.moveTo(col, y);
				started = true;
			}
			else {
				ctx.lineTo(col, y);
			}
		}
		else {
			if (y < minY)
				minY = y;
			if (y > maxY)
				maxY = y;
			lastY = y;
			colCount++;
		}
	}
	flushCol();
	ctx.stroke();
}

function drawDigitalWaveformDecimated(
	ctx: CanvasRenderingContext2D,
	pts: ReadonlyArray<readonly [number, number]>,
	startNs: number,
	endNs: number,
	spanNs: number,
	gutterPx: number,
	plotW: number,
	w: number,
	topY: number,
	botY: number,
): void {
	if (pts.length === 0)
		return;
	const startIdx = lowerBoundTuple(pts, startNs);
	let prevY = startIdx > 0 ? (pts[startIdx - 1][1] === 1 ? topY : botY) : botY;
	const invSpan = plotW / spanNs;

	ctx.beginPath();
	ctx.moveTo(gutterPx, prevY);

	let curCol = Number.NaN;
	let hasToggleInCol = false;
	let exitY = prevY;

	const flushDigitalCol = () => {
		if (Number.isNaN(curCol))
			return;
		if (hasToggleInCol) {
			ctx.lineTo(curCol, topY);
			ctx.lineTo(curCol, botY);
		}
		ctx.lineTo(curCol, exitY);
		prevY = exitY;
	};

	for (let i = startIdx; i < pts.length; i++) {
		const [t, lvl] = pts[i];
		if (t > endNs)
			break;
		const col = Math.max(gutterPx, Math.min(w, Math.floor(gutterPx + (t - startNs) * invSpan)));
		const nextY = lvl === 1 ? topY : botY;
		if (col !== curCol) {
			flushDigitalCol();
			curCol = col;
			ctx.lineTo(col, prevY);
			hasToggleInCol = false;
			exitY = nextY;
			if (nextY !== prevY) {
				ctx.lineTo(col, nextY);
				prevY = nextY;
			}
		}
		else {
			if (nextY !== exitY)
				hasToggleInCol = true;
			exitY = nextY;
		}
	}
	flushDigitalCol();
	ctx.lineTo(w, prevY);
	ctx.stroke();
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

function getScopeViewportWidth(): number {
	if (cachedScopeViewW <= 0)
		cachedScopeViewW = scopeViewportEl.clientWidth || 600;
	return Math.max(240, cachedScopeViewW);
}

function syncScopeViewport(totalNs: number): { startNs: number; endNs: number; viewW: number } {
	const viewW = getScopeViewportWidth();
	const plotW = Math.max(100, viewW - SCOPE_GUTTER_W);
	const totalPlotW = Math.max(plotW, Math.round((totalNs / scopeSpanNs) * plotW));
	const spacerW = SCOPE_GUTTER_W + totalPlotW;
	if (spacerW !== cachedScopeSpacerW) {
		cachedScopeSpacerW = spacerW;
		scopeSpacerEl.style.width = `${spacerW}px`;
	}

	if (scopeFollow) {
		const targetScroll = Math.max(0, spacerW - viewW);
		if (Math.abs(scopeViewportEl.scrollLeft - targetScroll) > 0.5)
			scopeViewportEl.scrollLeft = targetScroll;
	}
	const scrollLeft = scopeViewportEl.scrollLeft;
	const startNs = (scrollLeft / Math.max(1, totalPlotW)) * totalNs;
	const endNs = startNs + scopeSpanNs;
	const spanText = formatTimeAxis(scopeSpanNs);
	if (scopeSpanEl.textContent !== spanText)
		scopeSpanEl.textContent = spanText;
	return { startNs, endNs, viewW };
}

function scheduleScopeDraw(waveformDirty = true): void {
	if (waveformDirty)
		scopeWaveformDirty = true;
	if (scopeRafId !== 0)
		return;
	scopeRafId = requestAnimationFrame(() => {
		scopeRafId = 0;
		renderScopeFrame();
	});
}

function renderScopeFrame(): void {
	const records = lastProbes;
	const decodes = lastDecodes;
	const ms = lastMs;

	const totalNs = computeTotalSpanNs(records, ms);
	const { startNs, endNs } = syncScopeViewport(totalNs);

	const dpr = window.devicePixelRatio || 1;
	if (cachedScopeCssW <= 0 || cachedScopeCssH <= 0) {
		const rect = scopeCanvas.getBoundingClientRect();
		cachedScopeCssW = rect.width;
		cachedScopeCssH = rect.height;
	}
	const w = Math.max(240, Math.floor(cachedScopeCssW * dpr));
	const h = Math.max(130, Math.floor(cachedScopeCssH * dpr));
	const sizeChanged = scopeCanvas.width !== w || scopeCanvas.height !== h;
	if (sizeChanged) {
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

	const viewportChanged = startNs !== cachedScopeStartNs || scopeSpanNs !== cachedScopeSpanNs;
	if (scopeWaveformDirty || sizeChanged || viewportChanged || scopeBaseCanvas.width !== w || scopeBaseCanvas.height !== h) {
		scopeWaveformDirty = false;
		cachedScopeStartNs = startNs;
		cachedScopeSpanNs = scopeSpanNs;
		if (scopeBaseCanvas.width !== w || scopeBaseCanvas.height !== h) {
			scopeBaseCanvas.width = w;
			scopeBaseCanvas.height = h;
		}
		const bctx = scopeBaseCtx ?? ctx;
		bctx.fillStyle = '#0f1110';
		bctx.fillRect(0, 0, w, h);

		bctx.fillStyle = '#141715';
		bctx.fillRect(0, 0, gutterPx, h);
		bctx.strokeStyle = '#2b302c';
		bctx.lineWidth = 1;
		bctx.beginPath();
		bctx.moveTo(gutterPx, 0);
		bctx.lineTo(gutterPx, h);
		bctx.moveTo(0, axisPx);
		bctx.lineTo(w, axisPx);
		bctx.stroke();

		const stepNs = niceStepNs(scopeSpanNs, Math.max(3, Math.floor(plotW / (95 * dpr))));
		const firstTick = Math.ceil(startNs / stepNs) * stepNs;
		bctx.font = `${10 * dpr}px ui-monospace, monospace`;
		for (let t = firstTick; t <= endNs; t += stepNs) {
			const x = gutterPx + ((t - startNs) / scopeSpanNs) * plotW;
			if (x < gutterPx || x > w)
				continue;
			bctx.strokeStyle = '#1c211d';
			bctx.beginPath();
			bctx.moveTo(x, axisPx);
			bctx.lineTo(x, h);
			bctx.stroke();
			bctx.fillStyle = '#8b9487';
			bctx.fillText(formatTimeAxis(t), x + 3 * dpr, axisPx - 6 * dpr);
		}

		if (records.length === 0) {
			bctx.fillStyle = '#7c847a';
			bctx.font = `${12 * dpr}px sans-serif`;
			bctx.fillText('示波器就绪：请在右上角添加探针，或点击「从画布选中添加」', gutterPx + 14 * dpr, axisPx + 28 * dpr);
		}
		else {
			const activeDecodes = decodes.filter(d => d.frames.length > 0).slice(0, 2);
			const decodeTotalH = activeDecodes.length * 24 * dpr;
			const lanesH = Math.max(40, plotH - decodeTotalH);
			const laneH = lanesH / records.length;
			const colors = ['#4ade80', '#fbbf24', '#60a5fa', '#f472b6', '#a78bfa', '#2dd4bf'];

			records.forEach((rec, idx) => {
				const y0 = axisPx + idx * laneH;
				const color = colors[idx % colors.length];

				bctx.strokeStyle = '#1f2420';
				bctx.lineWidth = 1;
				bctx.beginPath();
				bctx.moveTo(0, y0 + laneH);
				bctx.lineTo(w, y0 + laneH);
				bctx.stroke();

				bctx.fillStyle = color;
				bctx.font = `600 ${10.5 * dpr}px ui-monospace, monospace`;
				const dispName = rec.name.length > 13 ? `${rec.name.slice(0, 12)}…` : rec.name;
				bctx.fillText(dispName, 6 * dpr, y0 + 15 * dpr);
				bctx.fillStyle = '#8b9487';
				bctx.font = `${9.5 * dpr}px ui-monospace, monospace`;
				const latestVal = sampleProbeValueAt(rec, endNs) ?? rec.point;
				bctx.fillText(latestVal, 6 * dpr, y0 + 28 * dpr);

				const topY = y0 + 6 * dpr;
				const botY = y0 + laneH - 6 * dpr;

				const ref = lockedRefProbes?.find(r => r.point === rec.point);
				if (ref) {
					bctx.save();
					bctx.beginPath();
					bctx.rect(gutterPx, y0, plotW, laneH);
					bctx.clip();
					bctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
					bctx.lineWidth = 1.2 * dpr;
					bctx.setLineDash([4 * dpr, 3 * dpr]);
					if (ref.volts.length >= 2)
						drawAnalogWaveformDecimated(bctx, ref.volts, startNs, endNs, scopeSpanNs, gutterPx, plotW, topY, botY);
					else if (ref.digital.length >= 1)
						drawDigitalWaveformDecimated(bctx, ref.digital, startNs, endNs, scopeSpanNs, gutterPx, plotW, w, topY, botY);
					bctx.restore();
				}

				bctx.save();
				bctx.beginPath();
				bctx.rect(gutterPx, y0, plotW, laneH);
				bctx.clip();
				bctx.strokeStyle = color;
				bctx.lineWidth = 1.6 * dpr;
				if (rec.volts.length >= 2)
					drawAnalogWaveformDecimated(bctx, rec.volts, startNs, endNs, scopeSpanNs, gutterPx, plotW, topY, botY);
				else if (rec.digital.length >= 1)
					drawDigitalWaveformDecimated(bctx, rec.digital, startNs, endNs, scopeSpanNs, gutterPx, plotW, w, topY, botY);
				bctx.restore();
			});

			activeDecodes.forEach((dec, idx) => {
				const y0 = axisPx + lanesH + idx * 24 * dpr;
				bctx.fillStyle = '#141715';
				bctx.fillRect(0, y0, gutterPx, 24 * dpr);
				bctx.fillStyle = '#60a5fa';
				bctx.font = `${10 * dpr}px ui-monospace, monospace`;
				bctx.fillText(`${dec.kind.toUpperCase()}`, 6 * dpr, y0 + 15 * dpr);
				bctx.strokeStyle = '#222622';
				bctx.beginPath();
				bctx.moveTo(0, y0);
				bctx.lineTo(w, y0);
				bctx.stroke();

				for (const fr of dec.frames) {
					if (fr.at < startNs || fr.at > endNs)
						continue;
					const x = gutterPx + ((fr.at - startNs) / scopeSpanNs) * plotW;
					bctx.fillStyle = fr.error ? 'rgba(224, 82, 72, 0.28)' : 'rgba(96, 165, 250, 0.2)';
					bctx.fillRect(x, y0 + 3 * dpr, 46 * dpr, 18 * dpr);
					bctx.fillStyle = '#e6eae4';
					bctx.fillText(fr.text.slice(0, 8), x + 3 * dpr, y0 + 15 * dpr);
				}
			});

			const drawCursor = (tNs: number, color: string, label: string) => {
				if (tNs < startNs || tNs > endNs)
					return;
				const x = gutterPx + ((tNs - startNs) / scopeSpanNs) * plotW;
				bctx.strokeStyle = color;
				bctx.lineWidth = 1.2 * dpr;
				bctx.setLineDash([4 * dpr, 3 * dpr]);
				bctx.beginPath();
				bctx.moveTo(x, axisPx);
				bctx.lineTo(x, h);
				bctx.stroke();
				bctx.setLineDash([]);
				bctx.fillStyle = color;
				bctx.font = `600 ${10 * dpr}px ui-monospace, monospace`;
				bctx.fillText(label, x + 3 * dpr, axisPx + 12 * dpr);
			};
			if (cursorT1Ns !== null)
				drawCursor(cursorT1Ns, '#60a5fa', 'T1');
			if (cursorT2Ns !== null)
				drawCursor(cursorT2Ns, '#f472b6', 'T2');
		}
	}

	if (scopeBaseCtx)
		ctx.drawImage(scopeBaseCanvas, 0, 0);

	if (cursorT1Ns !== null && cursorT2Ns !== null) {
		const dtNs = Math.abs(cursorT2Ns - cursorT1Ns);
		const freqHz = dtNs > 0 ? 1e9 / dtNs : 0;
		cursorReadoutEl.textContent = `Δt = ${formatTimeAxis(dtNs)} (${freqHz.toFixed(1)} Hz)`;
	}
	else if (cursorT1Ns !== null) {
		cursorReadoutEl.textContent = `T1 = ${formatTimeAxis(cursorT1Ns)} · 再点设 T2`;
	}

	if (records.length > 0 && hoverX !== null && hoverY !== null) {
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

export function drawScope(records: ProbeRecord[], ms: number, decodes: DecodeRecord[] = lastDecodes): void {
	lastProbes = records;
	lastDecodes = decodes;
	lastMs = ms;
	scheduleScopeDraw(true);
}

export function initScope(): void {
	if (typeof ResizeObserver !== 'undefined') {
		const scopeResizeObserver = new ResizeObserver((entries) => {
			for (const entry of entries) {
				if (entry.target === scopeViewportEl) {
					cachedScopeViewW = entry.contentRect.width;
					scheduleScopeDraw(true);
				}
				else if (entry.target === scopeCanvas) {
					cachedScopeCssW = entry.contentRect.width;
					cachedScopeCssH = entry.contentRect.height;
					scheduleScopeDraw(true);
				}
			}
		});
		scopeResizeObserver.observe(scopeViewportEl);
		scopeResizeObserver.observe(scopeCanvas);
	}

	scopeCanvas.addEventListener('mousemove', (ev) => {
		const rect = scopeCanvas.getBoundingClientRect();
		cachedScopeCssW = rect.width;
		cachedScopeCssH = rect.height;
		hoverX = ev.clientX - rect.left;
		hoverY = ev.clientY - rect.top;
		scheduleScopeDraw(false);
	});
	scopeCanvas.addEventListener('mouseleave', () => {
		hoverX = null;
		hoverY = null;
		scheduleScopeDraw(false);
	});
	scopeCanvas.addEventListener('click', (ev) => {
		const rect = scopeCanvas.getBoundingClientRect();
		cachedScopeCssW = rect.width;
		cachedScopeCssH = rect.height;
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
		scheduleScopeDraw(true);
	});
	scopeViewportEl.addEventListener('wheel', (ev) => {
		if (ev.ctrlKey || ev.metaKey || ev.altKey) {
			ev.preventDefault();
			const factor = ev.deltaY < 0 ? 1 / SCOPE_ZOOM_STEP : SCOPE_ZOOM_STEP;
			scopeSpanNs = Math.max(SCOPE_MIN_SPAN_NS, Math.min(SCOPE_MAX_SPAN_NS, scopeSpanNs * factor));
			scopeFollow = false;
			scopeFollowBtn.classList.remove('active');
			scheduleScopeDraw(true);
		}
		else if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX) && ev.shiftKey) {
			ev.preventDefault();
			scopeFollow = false;
			scopeFollowBtn.classList.remove('active');
			scopeViewportEl.scrollLeft += ev.deltaY;
			scheduleScopeDraw(true);
		}
	}, { passive: false });
	scopeViewportEl.addEventListener('scroll', () => {
		if (!scopeFollow)
			scheduleScopeDraw(true);
	});

	scopeZoomInBtn.addEventListener('click', () => {
		scopeSpanNs = Math.max(SCOPE_MIN_SPAN_NS, scopeSpanNs / SCOPE_ZOOM_STEP);
		scheduleScopeDraw(true);
	});
	scopeZoomOutBtn.addEventListener('click', () => {
		scopeSpanNs = Math.min(SCOPE_MAX_SPAN_NS, scopeSpanNs * SCOPE_ZOOM_STEP);
		scheduleScopeDraw(true);
	});
	scopeFitBtn.addEventListener('click', () => {
		const totalNs = computeTotalSpanNs(lastProbes, lastMs);
		scopeSpanNs = Math.max(SCOPE_MIN_SPAN_NS, totalNs);
		scopeFollow = true;
		scopeFollowBtn.classList.add('active');
		scheduleScopeDraw(true);
	});
	scopeFollowBtn.addEventListener('click', () => {
		scopeFollow = !scopeFollow;
		scopeFollowBtn.classList.toggle('active', scopeFollow);
		scheduleScopeDraw(true);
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
		scheduleScopeDraw(true);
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
}
