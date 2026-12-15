import type { SimStatePayload } from '../../src/engine';
import { sendCmd } from './bridge';

const serialSubtabsEl = document.querySelector<HTMLDivElement>('#serial-subtabs')!;
const serialEl = document.querySelector<HTMLPreElement>('#serial')!;
const serialPlotCanvas = document.querySelector<HTMLCanvasElement>('#serial-plot')!;
const toggleSerialPlotBtn = document.querySelector<HTMLButtonElement>('#toggle-serial-plot')!;
const boardSelect = document.querySelector<HTMLSelectElement>('#board-select')!;
const clearSerialBtn = document.querySelector<HTMLButtonElement>('#clear-serial')!;
const serialForm = document.querySelector<HTMLFormElement>('#serial-form')!;
const serialInput = document.querySelector<HTMLInputElement>('#serial-input')!;

const serialBuffers = new Map<string, string>();
const serialUnread = new Set<string>();
const serialPlotSeries: number[][] = [];
let activeSerialTab = '__all__';
let lastSerialBoardsKey = '';
let showSerialPlot = false;
let serialPlotRafId = 0;
let cachedSerialCssW = 0;
let cachedSerialCssH = 0;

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
	if (cachedSerialCssW <= 0 || cachedSerialCssH <= 0) {
		const rect = serialPlotCanvas.getBoundingClientRect();
		cachedSerialCssW = rect.width;
		cachedSerialCssH = rect.height;
	}
	const dpr = window.devicePixelRatio || 1;
	const w = Math.max(160, Math.floor(cachedSerialCssW * dpr));
	const h = Math.max(100, Math.floor(cachedSerialCssH * dpr));
	if (serialPlotCanvas.width !== w || serialPlotCanvas.height !== h) {
		serialPlotCanvas.width = w;
		serialPlotCanvas.height = h;
	}
	const ctx = serialPlotCanvas.getContext('2d');
	if (!ctx)
		return;
	ctx.fillStyle = '#0f1110';
	ctx.fillRect(0, 0, w, h);
	let totalCount = 0;
	let minV = Infinity;
	let maxV = -Infinity;
	for (const arr of serialPlotSeries) {
		totalCount += arr.length;
		for (const v of arr) {
			if (v < minV)
				minV = v;
			if (v > maxV)
				maxV = v;
		}
	}
	if (totalCount < 2) {
		ctx.fillStyle = '#7c847a';
		ctx.font = `${11 * dpr}px sans-serif`;
		ctx.fillText('等待串口输出数值 (如 3.28 或 100,200)…', 10 * dpr, 22 * dpr);
		return;
	}
	const span = Math.max(1e-6, maxV - minV);
	const colors = ['#4ade80', '#fbbf24', '#60a5fa', '#f472b6'];
	serialPlotSeries.forEach((arr, idx) => {
		if (arr.length < 2)
			return;
		ctx.strokeStyle = colors[idx % colors.length];
		ctx.lineWidth = 1.5 * dpr;
		ctx.beginPath();
		const denom = Math.max(1, arr.length - 1);
		const plotH = h - 20 * dpr;
		const baseY = h - 10 * dpr;
		for (let i = 0; i < arr.length; i++) {
			const x = (i / denom) * w;
			const y = baseY - ((arr[i] - minV) / span) * plotH;
			if (i === 0)
				ctx.moveTo(x, y);
			else
				ctx.lineTo(x, y);
		}
		ctx.stroke();
	});
}

function scheduleSerialPlotDraw(): void {
	if (!showSerialPlot || serialPlotRafId !== 0)
		return;
	serialPlotRafId = requestAnimationFrame(() => {
		serialPlotRafId = 0;
		drawSerialPlot();
	});
}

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

export function renderSerialSubtabs(boards: SimStatePayload['boards']): void {
	if (boards.length <= 1) {
		serialSubtabsEl.classList.remove('visible');
		serialSubtabsEl.innerHTML = '';
		activeSerialTab = '__all__';
		lastSerialBoardsKey = '';
		syncSerialInputTarget(boards);
		return;
	}
	if (activeSerialTab !== '__all__' && !boards.some(b => b.id === activeSerialTab))
		activeSerialTab = '__all__';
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

export function updateSerialFromState(state: SimStatePayload): void {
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
		scheduleSerialPlotDraw();
	}
}

export function clearSerialState(): void {
	serialBuffers.clear();
	serialUnread.clear();
	lastSerialBoardsKey = '';
	serialEl.textContent = '';
	serialPlotSeries.length = 0;
}

export function initSerialConsole(): void {
	if (typeof ResizeObserver !== 'undefined') {
		const obs = new ResizeObserver((entries) => {
			for (const entry of entries) {
				if (entry.target === serialPlotCanvas) {
					cachedSerialCssW = entry.contentRect.width;
					cachedSerialCssH = entry.contentRect.height;
					scheduleSerialPlotDraw();
				}
			}
		});
		obs.observe(serialPlotCanvas);
	}

	toggleSerialPlotBtn.addEventListener('click', () => {
		showSerialPlot = !showSerialPlot;
		serialPlotCanvas.style.display = showSerialPlot ? 'block' : 'none';
		toggleSerialPlotBtn.classList.toggle('active', showSerialPlot);
		scheduleSerialPlotDraw();
	});

	clearSerialBtn.addEventListener('click', () => {
		serialBuffers.set(activeSerialTab, '');
		serialEl.textContent = '';
		serialPlotSeries.length = 0;
		scheduleSerialPlotDraw();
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
}
