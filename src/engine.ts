import type { Litz, ProbeRecord, Session } from '@litz-sim/litz';
import type { LitzMappingResult } from './mapper';
import { loadLitz } from '@litz-sim/litz';
import { mapSchematicToLitz } from './mapper';
import { extractActiveSchematic } from './schematic';

export const TOPIC_SIM_STATE = 'litz:sim-state';
export const TOPIC_SIM_CMD = 'litz:sim-cmd';
export const TOPIC_SIM_VCD = 'litz:sim-vcd';
export const TOPIC_SIM_LOG = 'litz:sim-log';

export interface SimStatePayload {
	status: string;
	error?: boolean;
	running: boolean;
	analog: boolean;
	firmwareName?: string;
	ms: number;
	chipName: string;
	leds: Array<{ id: string; designator: string; on: boolean }>;
	buttons: Array<{ id: string; designator: string }>;
	probes: ProbeRecord[];
	serialChunk?: string;
}

let litz: Litz | null = null;
let session: Session | null = null;
let running = false;
let analog = true;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let lastTick = 0;

let currentDiagram = '';
let currentMapping: LitzMappingResult | null = null;
let currentFirmware: Uint8Array | null = null;
let firmwareName = '';
let probes: Array<{ name: string; point: string }> = [];

function emitLog(msg: string): void {
	eda.sys_MessageBus.publish(TOPIC_SIM_LOG, { msg });
}

function stopLoop(): void {
	if (tickTimer !== null) {
		clearInterval(tickTimer);
		tickTimer = null;
	}
}

function publishState(status: string, error = false, serialChunk?: string): void {
	const ledsMeta = currentMapping?.mapped.filter(m => m.litzType === 'litz-led') ?? [
		{ litzId: 'led1', designator: 'LED1' },
	];
	const buttonsMeta = currentMapping?.mapped.filter(m => m.litzType === 'litz-pushbutton') ?? [];

	const leds = ledsMeta.map((l) => {
		const part = session?.part(l.litzId) as { state?: string } | null;
		return { id: l.litzId, designator: l.designator, on: part?.state === 'on' };
	});

	const scope = session ? session.scope() : { ms: 0, probes: [] as ProbeRecord[] };
	const payload: SimStatePayload = {
		status,
		error,
		running,
		analog,
		firmwareName: firmwareName || undefined,
		ms: scope.ms,
		chipName: session ? session.chip().name : 'Litz',
		leds,
		buttons: buttonsMeta.map(b => ({ id: b.litzId, designator: b.designator })),
		probes: scope.probes,
		serialChunk,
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
		const elapsed = Math.min(Math.max(now - lastTick, 1), 40);
		lastTick = now;
		try {
			session.advance(elapsed);
			const serialNow = session.serial.take();
			publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`, false, serialNow || undefined);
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

export async function startOrRestartSession(): Promise<void> {
	const engine = await ensureLitz();
	const needsFirmware = (currentMapping?.boardIds.length ?? 1) > 0;
	if (!currentDiagram)
		return;
	if (needsFirmware && !currentFirmware) {
		running = false;
		stopLoop();
		publishState(`已同步 ${currentMapping?.mapped.length ?? 0} 个器件，请导入固件 (.bin/.elf)`);
		return;
	}

	try {
		stopLoop();
		session?.close();
		session = engine.createSession({
			diagram: currentDiagram,
			...(needsFirmware && currentFirmware ? { app: currentFirmware } : {}),
			analog,
		});
		for (const p of probes) {
			try {
				session.probe.add(p.name, p.point);
			}
			catch {
				// Ignore unresolvable probe point
			}
		}
		session.trace.start();
		running = true;
		startLoop();
		const serialNow = session.serial.take();
		publishState(`${session.chip().name} · ${Math.round(session.ms)} ms`, false, serialNow || undefined);
		emitLog(`session started: ${session.chip().name}, probes=${probes.length}, analog=${analog}`);
	}
	catch (err) {
		running = false;
		stopLoop();
		const msg = err instanceof Error ? err.message : String(err);
		emitLog(`createSession error: ${msg}`);
		publishState(msg, true);
	}
}

export async function loadDemoAndStart(): Promise<void> {
	const [diagramBytes, firmwareBytes] = await Promise.all([
		readExtBytes('iframe/blinky.diagram.json'),
		readExtBytes('iframe/blinky.bin'),
	]);
	currentMapping = null;
	currentDiagram = new TextDecoder().decode(diagramBytes);
	currentFirmware = firmwareBytes;
	firmwareName = 'blinky.bin';
	probes = [{ name: 'LED', point: 'led1:A' }];
	await startOrRestartSession();
}

export async function syncFromActiveSchematic(): Promise<void> {
	try {
		const snapshot = await extractActiveSchematic();
		const mapped = mapSchematicToLitz(snapshot);
		if (mapped.mapped.length === 0) {
			emitLog('schematic has 0 mapped parts, keeping current/demo circuit');
			return;
		}
		currentMapping = mapped;
		currentDiagram = mapped.diagramJson;
		probes = mapped.defaultProbes;
		if (mapped.analogRecommended)
			analog = true;
		emitLog(`schematic synced: ${mapped.mapped.length} mapped, ${mapped.unmapped.length} unmapped`);
		await startOrRestartSession();
	}
	catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		emitLog(`schematic sync skipped: ${msg}`);
	}
}

export function setHostFirmware(name: string, bytes: Uint8Array): void {
	currentFirmware = bytes;
	firmwareName = name;
	emitLog(`firmware loaded: ${name} (${bytes.byteLength} B)`);
	void startOrRestartSession();
}

export async function handleSimCmd(msg: {
	cmd?: string;
	analog?: boolean;
	name?: string;
	bytes?: number[];
	point?: string;
	id?: string;
	pressed?: boolean;
	text?: string;
}): Promise<void> {
	switch (msg?.cmd) {
		case 'ready': {
			try {
				await ensureLitz();
				if (!currentDiagram) {
					await loadDemoAndStart();
				}
				await syncFromActiveSchematic();
				publishState(
					session ? `${session.chip().name} · ${Math.round(session.ms)} ms` : '就绪',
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
		case 'reset': {
			await startOrRestartSession();
			break;
		}
		case 'set-analog': {
			analog = Boolean(msg.analog);
			await startOrRestartSession();
			break;
		}
		case 'set-firmware': {
			if (msg.bytes?.length) {
				setHostFirmware(msg.name ?? 'firmware.bin', new Uint8Array(msg.bytes));
			}
			break;
		}
		case 'add-probe': {
			const pt = (msg.point ?? '').trim();
			if (!pt)
				return;
			probes = [...probes, { name: pt, point: pt }];
			if (session) {
				try {
					session.probe.add(pt, pt);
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
				(session.part(msg.id) as { press?: (v: boolean) => void } | null)?.press?.(Boolean(msg.pressed));
			}
			break;
		}
		case 'serial-tx': {
			if (msg.text && session) {
				session.serial.write(`${msg.text}\n`);
			}
			break;
		}
		case 'export-vcd': {
			if (session) {
				eda.sys_MessageBus.publish(TOPIC_SIM_VCD, { vcd: session.trace.vcd() });
			}
			break;
		}
	}
}
