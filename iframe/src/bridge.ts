export interface EdaBus {
	publish: (topic: string, message: unknown) => void;
	subscribe: (topic: string, cb: (message: unknown) => void) => unknown;
}

declare const eda: { sys_MessageBus?: EdaBus } | undefined;

declare global {
	interface Window {
		__litzLog?: (msg: string) => void;
	}
}

const statusEl = document.querySelector<HTMLSpanElement>('#status')!;
const tabSwitchListeners: Array<(tabName: string) => void> = [];

export function log(msg: string): void {
	window.__litzLog?.(msg);
}

export function hasEdaBus(): boolean {
	return Boolean(eda?.sys_MessageBus);
}

export function setStatus(text: string, error = false): void {
	statusEl.textContent = text;
	statusEl.classList.toggle('error', error);
}

export function sendCmd(payload: Record<string, unknown>): void {
	eda?.sys_MessageBus?.publish('litz:sim-cmd', payload);
}

export function downloadTextFile(filename: string, text: string): void {
	const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.click();
	URL.revokeObjectURL(url);
}

export function downloadBase64Binary(filename: string, b64: string, mime = 'application/octet-stream'): void {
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

export function arrayBufferToBase64(buf: ArrayBuffer): string {
	const bytes = new Uint8Array(buf);
	let bin = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(bin);
}

export function onTabSwitch(cb: (tabName: string) => void): void {
	tabSwitchListeners.push(cb);
}

export function switchTab(tabName: string): void {
	document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
		btn.classList.toggle('active', btn.dataset.tab === tabName);
	});
	document.querySelectorAll<HTMLDivElement>('.tab-panel').forEach((panel) => {
		panel.classList.toggle('active', panel.id === `tab-${tabName}`);
	});
	for (const cb of tabSwitchListeners)
		cb(tabName);
}

export function closeAllMenus(): void {
	document.querySelectorAll('.menu-item.open').forEach(el => el.classList.remove('open'));
}

export function initNavigation(menuActions: Record<string, () => void>, onEscape?: () => void): void {
	document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
		btn.addEventListener('click', () => {
			if (btn.dataset.tab)
				switchTab(btn.dataset.tab);
		});
	});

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
			onEscape?.();
		}
	});

	document.querySelectorAll<HTMLButtonElement>('[data-menu-action]').forEach((btn) => {
		btn.addEventListener('click', () => {
			const act = btn.dataset.menuAction;
			closeAllMenus();
			if (act && menuActions[act])
				menuActions[act]();
			else if (act?.startsWith('tab-'))
				switchTab(act.slice(4));
		});
	});
}

export interface BusHandlers {
	onSimState: (msg: unknown) => void;
	onSchematicDirty: () => void;
	onOpenCustomParts: () => void;
}

export function subscribeEdaBus(handlers: BusHandlers): void {
	eda?.sys_MessageBus?.subscribe('litz:sim-state', (msg: unknown) => {
		if (msg)
			handlers.onSimState(msg);
	});

	eda?.sys_MessageBus?.subscribe('litz:schematic-dirty', () => {
		handlers.onSchematicDirty();
	});

	eda?.sys_MessageBus?.subscribe('litz:canvas-selection', (msg: unknown) => {
		const sel = msg as { count?: number; designator?: string; net?: string };
		if (sel?.designator)
			log(`画布选中: ${sel.designator}${sel.net ? ` (${sel.net})` : ''}`);
	});

	eda?.sys_MessageBus?.subscribe('litz:open-modal', (msg: unknown) => {
		const payload = msg as { modal?: string };
		if (payload?.modal === 'custom-parts')
			handlers.onOpenCustomParts();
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
		if (payload.text && payload.filename)
			downloadTextFile(payload.filename, payload.text);
		if (payload.toml)
			downloadTextFile('litz.toml', payload.toml);
	});
}
