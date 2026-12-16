import { afterStaging } from '../python.ts';
import { emitLog, engineState } from './state.ts';

function filterBoardOutput(boardId: string, chunk: string): string {
	const plan = engineState.pythonPlans.get(boardId);
	if (!plan || !plan.quiet)
		return chunk;
	const simMs = engineState.session?.ms ?? 0;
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
	const plan = engineState.pythonPlans.get(boardId);
	if (!plan || !engineState.session || plan.phase === 'done' || plan.phase === 'error')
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
				engineState.session.serial.writeBoard(boardId, '\x03');
				plan.lastNudge = now;
			}
			if ((engineState.session.ms ?? 0) - plan.startedMs > 15_000) {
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
		engineState.session.serial.writeBoard(boardId, next);
		plan.offset += 16;
	}
	if (plan.offset >= plan.payload.length) {
		plan.phase = 'done';
		plan.quietUntil = (engineState.session.ms ?? 0) + 1500;
		emitLog(`${boardId}: 已自动写入并启动 ${plan.entry}`);
	}
}

export function drainSerialChannels(): { merged: string; byBoard: Record<string, string>; hasByBoard: boolean } {
	if (!engineState.session)
		return { merged: '', byBoard: {}, hasByBoard: false };
	const boards = engineState.session.boards();
	if (boards.length <= 1) {
		const singleId = boards[0]?.id ?? 'esp';
		const raw = boards.length === 1 ? engineState.session.serial.takeBoard(singleId) : engineState.session.serial.take();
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
		const chunk = engineState.session.serial.takeBoard(b.id);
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
