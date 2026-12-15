import type { NamedControlItem, SimDisplayFrame, SimStatePayload } from '../../src/engine';
import { onTabSwitch, sendCmd, switchTab } from './bridge';

const ioBarEl = document.querySelector<HTMLDivElement>('#io-bar')!;
const displayCanvas = document.querySelector<HTMLCanvasElement>('#display-canvas')!;
const screenMetaEl = document.querySelector<HTMLSpanElement>('#screen-meta')!;
const screenZoomOutBtn = document.querySelector<HTMLButtonElement>('#screen-zoom-out')!;
const screenZoomLabelEl = document.querySelector<HTMLSpanElement>('#screen-zoom-label')!;
const screenZoomInBtn = document.querySelector<HTMLButtonElement>('#screen-zoom-in')!;
const screenZoomFitBtn = document.querySelector<HTMLButtonElement>('#screen-zoom-fit')!;
const screenStageEl = document.querySelector<HTMLDivElement>('#screen-stage')!;
const screenCanvas = document.querySelector<HTMLCanvasElement>('#screen-canvas')!;

let lastIoKey = '';
let screenZoom: 'fit' | number = 'fit';
let screenHasFrame = false;
let screenTouchDown = false;
let screenHasTouch = false;

let audioCtx: AudioContext | null = null;
let nextAudioTime = 0;

export function playLiveAudioChunk(b64: string, sampleRate: number, channels: number): void {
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
			for (let i = 0; i < frames; i++)
				data[i] = pcm[i * ch + c] / 32768;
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

export function renderIoBar(state: SimStatePayload): void {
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

export function applyScreenZoom(): void {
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

export function renderDisplayFrame(frame?: SimDisplayFrame, hasTouch = false): void {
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
		for (let i = 0; i < bin.length && i < imgData.data.length; i++)
			imgData.data[i] = bin.charCodeAt(i);
		ctx.putImageData(imgData, 0, 0);
	}
	screenMetaEl.textContent = `${frame.width} × ${frame.height}${screenHasTouch ? ' · 支持触摸' : ''}`;
	applyScreenZoom();
}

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

export function initScreen(): void {
	onTabSwitch((tabName) => {
		if (tabName === 'screen')
			applyScreenZoom();
	});

	displayCanvas.addEventListener('click', () => switchTab('screen'));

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
}
