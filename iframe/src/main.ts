import type { ProbeRecord } from '@litz-sim/litz';
import type { SimStatePayload } from '../../src/engine';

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

const fwInput = document.querySelector<HTMLInputElement>('#firmware')!;
const fwLabel = document.querySelector<HTMLSpanElement>('#fw-label')!;
const analogToggle = document.querySelector<HTMLInputElement>('#analog')!;
const runBtn = document.querySelector<HTMLButtonElement>('#run')!;
const resetBtn = document.querySelector<HTMLButtonElement>('#reset')!;
const vcdBtn = document.querySelector<HTMLButtonElement>('#vcd')!;
const statusEl = document.querySelector<HTMLSpanElement>('#status')!;
const ioBarEl = document.querySelector<HTMLDivElement>('#io-bar')!;
const probeBarEl = document.querySelector<HTMLDivElement>('#probe-bar')!;
const probeForm = document.querySelector<HTMLFormElement>('#probe-form')!;
const probePointInput = document.querySelector<HTMLInputElement>('#probe-point')!;
const scopeCanvas = document.querySelector<HTMLCanvasElement>('#scope')!;
const scopeMetaEl = document.querySelector<HTMLSpanElement>('#scope-meta')!;
const serialEl = document.querySelector<HTMLPreElement>('#serial')!;
const clearSerialBtn = document.querySelector<HTMLButtonElement>('#clear-serial')!;
const serialForm = document.querySelector<HTMLFormElement>('#serial-form')!;
const serialInput = document.querySelector<HTMLInputElement>('#serial-input')!;
const logWrapEl = document.querySelector<HTMLDivElement>('#log-wrap')!;
const toggleLogBtn = document.querySelector<HTMLButtonElement>('#toggle-log')!;
const clearLogBtn = document.querySelector<HTMLButtonElement>('#clear-log')!;
const bootLogEl = document.querySelector<HTMLPreElement>('#boot-log')!;

let serialText = '';
let lastButtonsKey = '';
let lastLedsKey = '';

function setStatus(text: string, error = false): void {
	statusEl.textContent = text;
	statusEl.classList.toggle('error', error);
}

function sendCmd(payload: Record<string, unknown>): void {
	eda?.sys_MessageBus?.publish('litz:sim-cmd', payload);
}

function renderIoBar(
	leds: SimStatePayload['leds'],
	buttons: SimStatePayload['buttons'],
): void {
	const ledsKey = leds.map(l => l.id).join(',');
	const buttonsKey = buttons.map(b => b.id).join(',');
	if (ledsKey !== lastLedsKey || buttonsKey !== lastButtonsKey) {
		lastLedsKey = ledsKey;
		lastButtonsKey = buttonsKey;
		ioBarEl.innerHTML = '';
		for (const led of leds) {
			const span = document.createElement('span');
			span.className = 'io-item';
			span.innerHTML = `<span class="led-dot" data-dot="${led.id}"></span><span>${led.designator}</span>`;
			ioBarEl.appendChild(span);
		}
		for (const btn of buttons) {
			const pressBtn = document.createElement('button');
			pressBtn.type = 'button';
			pressBtn.textContent = `按住 ${btn.designator}`;
			pressBtn.style.cssText = 'padding:2px 7px;font-size:11px;';
			pressBtn.addEventListener('pointerdown', () => sendCmd({ cmd: 'press-button', id: btn.id, pressed: true }));
			pressBtn.addEventListener('pointerup', () => sendCmd({ cmd: 'press-button', id: btn.id, pressed: false }));
			pressBtn.addEventListener('pointerleave', () => sendCmd({ cmd: 'press-button', id: btn.id, pressed: false }));
			ioBarEl.appendChild(pressBtn);
		}
	}

	for (const led of leds) {
		const dot = ioBarEl.querySelector<HTMLElement>(`[data-dot="${led.id}"]`);
		if (dot)
			dot.classList.toggle('on', led.on);
	}
}

function renderProbeBar(records: ProbeRecord[]): void {
	probeBarEl.innerHTML = '';
	for (const rec of records) {
		const freq = rec.frequency_hz ? ` ${rec.frequency_hz.toFixed(1)}Hz` : '';
		const volts = rec.max_volts !== null && rec.max_volts !== undefined
			? ` ${rec.max_volts.toFixed(2)}V`
			: '';
		const pill = document.createElement('span');
		pill.className = 'probe-pill';
		pill.textContent = `${rec.point}${freq}${volts}`;
		probeBarEl.appendChild(pill);
	}
}

function drawScope(records: ProbeRecord[], ms: number): void {
	const dpr = window.devicePixelRatio || 1;
	const rect = scopeCanvas.getBoundingClientRect();
	const w = Math.max(200, Math.floor(rect.width * dpr));
	const h = Math.max(120, Math.floor(rect.height * dpr));
	if (scopeCanvas.width !== w || scopeCanvas.height !== h) {
		scopeCanvas.width = w;
		scopeCanvas.height = h;
	}
	const ctx = scopeCanvas.getContext('2d');
	if (!ctx)
		return;

	ctx.fillStyle = '#101210';
	ctx.fillRect(0, 0, w, h);

	if (records.length === 0) {
		ctx.fillStyle = '#7c847a';
		ctx.font = `${12 * dpr}px sans-serif`;
		ctx.fillText('在右上角添加探针（如 U1:GPIO8）即可查看实时波形', 16 * dpr, 28 * dpr);
		return;
	}

	const laneH = h / records.length;
	const colors = ['#4ade80', '#fbbf24', '#60a5fa', '#f472b6'];
	const windowNs = 20_000_000;
	const endNs = Math.max(windowNs, ms * 1_000_000);
	const startNs = endNs - windowNs;

	records.forEach((rec, idx) => {
		const y0 = idx * laneH;
		ctx.strokeStyle = '#222622';
		ctx.beginPath();
		ctx.moveTo(0, y0 + laneH);
		ctx.lineTo(w, y0 + laneH);
		ctx.stroke();

		ctx.fillStyle = colors[idx % colors.length];
		ctx.font = `${11 * dpr}px ui-monospace, monospace`;
		ctx.fillText(`${rec.name} (${rec.point})`, 8 * dpr, y0 + 16 * dpr);

		const topY = y0 + 24 * dpr;
		const botY = y0 + laneH - 10 * dpr;
		ctx.strokeStyle = colors[idx % colors.length];
		ctx.lineWidth = 1.5 * dpr;

		if (rec.volts.length >= 2) {
			ctx.beginPath();
			let started = false;
			for (const [t, v] of rec.volts) {
				if (t < startNs)
					continue;
				const x = ((t - startNs) / windowNs) * w;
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
		else if (rec.digital.length >= 1) {
			ctx.beginPath();
			let prevY = botY;
			ctx.moveTo(0, prevY);
			for (const [t, lvl] of rec.digital) {
				const x = Math.max(0, ((t - startNs) / windowNs) * w);
				const nextY = lvl === 1 ? topY : botY;
				ctx.lineTo(x, prevY);
				ctx.lineTo(x, nextY);
				prevY = nextY;
			}
			ctx.lineTo(w, prevY);
			ctx.stroke();
		}
	});
}

function applyState(state: SimStatePayload): void {
	setStatus(state.status, Boolean(state.error));
	runBtn.textContent = state.running ? '暂停' : '运行';
	runBtn.classList.toggle('running', state.running);
	analogToggle.checked = state.analog;
	if (state.firmwareName)
		fwLabel.textContent = state.firmwareName;

	renderIoBar(state.leds, state.buttons);
	scopeMetaEl.textContent = `${Math.round(state.ms)} ms · ${state.probes.length} 探针`;
	renderProbeBar(state.probes);
	drawScope(state.probes, state.ms);

	if (state.serialChunk) {
		serialText = (serialText + state.serialChunk).slice(-12000);
		serialEl.textContent = serialText;
		serialEl.scrollTop = serialEl.scrollHeight;
	}
}

function boot(): void {
	log(`UI mounted · hasBus=${Boolean(eda?.sys_MessageBus)}`);
	setStatus('连接仿真引擎…');

	eda?.sys_MessageBus?.subscribe('litz:sim-state', (msg: unknown) => {
		if (!msg)
			return;
		applyState(msg as SimStatePayload);
	});

	eda?.sys_MessageBus?.subscribe('litz:sim-log', (msg: unknown) => {
		const payload = msg as { msg?: string };
		if (payload?.msg)
			log(payload.msg);
	});

	eda?.sys_MessageBus?.subscribe('litz:sim-vcd', (msg: unknown) => {
		const payload = msg as { vcd?: string };
		if (!payload?.vcd)
			return;
		const blob = new Blob([payload.vcd], { type: 'text/plain' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = 'litz-easyeda.vcd';
		a.click();
		URL.revokeObjectURL(url);
	});

	sendCmd({ cmd: 'ready' });
}

fwInput.addEventListener('change', async () => {
	const file = fwInput.files?.[0];
	if (!file)
		return;
	const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
	fwLabel.textContent = file.name;
	sendCmd({ cmd: 'set-firmware', name: file.name, bytes });
});

analogToggle.addEventListener('change', () => {
	sendCmd({ cmd: 'set-analog', analog: analogToggle.checked });
});

runBtn.addEventListener('click', () => {
	sendCmd({ cmd: 'toggle-run' });
});

resetBtn.addEventListener('click', () => {
	serialText = '';
	serialEl.textContent = '';
	sendCmd({ cmd: 'reset' });
});

vcdBtn.addEventListener('click', () => {
	sendCmd({ cmd: 'export-vcd' });
});

probeForm.addEventListener('submit', (e) => {
	e.preventDefault();
	const point = probePointInput.value.trim();
	if (!point)
		return;
	probePointInput.value = '';
	sendCmd({ cmd: 'add-probe', point });
});

clearSerialBtn.addEventListener('click', () => {
	serialText = '';
	serialEl.textContent = '';
});

toggleLogBtn.addEventListener('click', () => {
	logWrapEl.classList.toggle('hidden');
});

clearLogBtn.addEventListener('click', () => {
	bootLogEl.textContent = '';
});

serialForm.addEventListener('submit', (e) => {
	e.preventDefault();
	const text = serialInput.value;
	if (!text)
		return;
	sendCmd({ cmd: 'serial-tx', text });
	serialInput.value = '';
});

boot();
