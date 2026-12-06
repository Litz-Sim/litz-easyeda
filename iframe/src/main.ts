import type { Litz, Session } from '@litz-sim/litz';
import { loadLitz } from '@litz-sim/litz';

const runButton = document.querySelector<HTMLButtonElement>('#run')!;
const resetButton = document.querySelector<HTMLButtonElement>('#reset')!;
const led = document.querySelector<HTMLDivElement>('#led')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;
const serial = document.querySelector<HTMLPreElement>('#serial')!;

let litz: Litz | null = null;
let session: Session | null = null;
let running = false;
let lastFrame = 0;
let serialText = '';

function setStatus(text: string, error = false): void {
	status.textContent = text;
	status.classList.toggle('error', error);
}

function setRunning(next: boolean): void {
	running = next;
	runButton.textContent = running ? '暂停' : '运行';
	runButton.classList.toggle('paused', running);
}

function render(): void {
	if (!session)
		return;
	const part = session.part('led1') as { state?: string } | null;
	led.classList.toggle('on', part?.state === 'on');
	const serialNow = session.serial.take();
	if (serialNow) {
		serialText = (serialText + serialNow).slice(-8000);
		serial.textContent = serialText;
		serial.scrollTop = serial.scrollHeight;
	}
}

function frame(now: number): void {
	if (session && running) {
		const elapsed = Math.min(Math.max(now - lastFrame, 0), 50);
		lastFrame = now;
		if (elapsed > 0)
			session.advance(elapsed);
		render();
	}
	requestAnimationFrame(frame);
}

async function createSession(): Promise<void> {
	const [diagram, firmware] = await Promise.all([
		fetch(new URL('./blinky.diagram.json', import.meta.url)).then((response) => {
			if (!response.ok)
				throw new Error(`读取电路失败：${response.status}`);
			return response.text();
		}),
		fetch(new URL('./blinky.bin', import.meta.url)).then((response) => {
			if (!response.ok)
				throw new Error(`读取固件失败：${response.status}`);
			return response.arrayBuffer();
		}),
	]);

	session?.close();
	session = litz!.createSession({ diagram, app: new Uint8Array(firmware) });
	serialText = '';
	serial.textContent = '';
	led.classList.remove('on');
	setRunning(true);
	lastFrame = performance.now();
	render();
}

async function boot(): Promise<void> {
	try {
		setStatus('加载 Litz 引擎…');
		litz = await loadLitz({ wasm: new URL('./litz_wasm.wasm', import.meta.url) });
		await createSession();
		setStatus(`Blinky · ${session!.chip().name} · ${Math.round(session!.ms)} ms`);
		requestAnimationFrame(frame);
	}
	catch (error) {
		setRunning(false);
		setStatus(error instanceof Error ? error.message : String(error), true);
	}
}

runButton.addEventListener('click', () => {
	if (!session)
		return;
	setRunning(!running);
	if (running)
		lastFrame = performance.now();
});

resetButton.addEventListener('click', () => {
	void createSession().then(() => {
		setStatus(`Blinky · ${session!.chip().name} · 已复位`);
	});
});

setInterval(() => {
	if (session)
		setStatus(`Blinky · ${session.chip().name} · ${Math.round(session.ms)} ms`);
}, 500);

void boot();
