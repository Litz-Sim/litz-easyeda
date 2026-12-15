import type { SimStatePayload } from '../../src/engine';
import { initBoardsTab, renderBoardsTab, renderStorageParts, syncCodeEditorOnState } from './boards';
import { hasEdaBus, initNavigation, log, sendCmd, setStatus, subscribeEdaBus, switchTab } from './bridge';
import { initDiagnostics, renderDebugTab, renderDecodes, renderHealth, syncParametricTargetOptions } from './diagnostics';
import { closeCustomPartModal, initPartsModal, openCustomPartModal, renderCustomPartsList, renderMapper, updateCustomPartsState } from './partsModal';
import { drawScope, initScope, renderProbeBar, renderProbeCandidates, resetScopeCursors, setScopeMeta } from './scope';
import { initScreen, playLiveAudioChunk, renderDisplayFrame, renderIoBar } from './screen';
import { clearSerialState, initSerialConsole, renderSerialSubtabs, updateSerialFromState } from './serialPlot';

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
const cliPill = document.querySelector<HTMLSpanElement>('#cli-pill')!;
const btnMapperSync = document.querySelector<HTMLButtonElement>('#btn-mapper-sync')!;
const btnSyncAllPages = document.querySelector<HTMLButtonElement>('#btn-sync-all-pages')!;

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
const preflightBarEl = document.querySelector<HTMLDivElement>('#preflight-bar');
const workspaceResizerEl = document.querySelector<HTMLDivElement>('#workspace-resizer');
const bottomPaneEl = document.querySelector<HTMLElement>('.bottom-pane');

let currentSelectedBoardId: string | null = null;
let lastSpeedHydrated = false;
let lastCliUrlHydrated = false;
let lastPreflightKey = '';

function renderPreflightBar(state: SimStatePayload): void {
	if (!preflightBarEl)
		return;
	const missingFw = state.boardSlots.filter(s => !s.hasApp);
	const unmappedCount = state.unmapped.length;
	const errCount = state.health?.summary.errors ?? 0;
	const warnCount = state.health?.summary.warnings ?? 0;
	const key = `${missingFw.map(b => b.boardId).join(',')}|${unmappedCount}|${errCount}|${warnCount}`;
	if (key === lastPreflightKey)
		return;
	lastPreflightKey = key;

	preflightBarEl.innerHTML = '';
	const hasAny = missingFw.length > 0 || unmappedCount > 0 || errCount > 0 || warnCount > 0;
	preflightBarEl.classList.toggle('visible', hasAny);
	preflightBarEl.classList.toggle('err', errCount > 0);
	if (!hasAny)
		return;

	if (missingFw.length > 0) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'preflight-chip';
		btn.textContent = `⚠ ${missingFw.length} 个 MCU 未载入固件 (${missingFw.map(b => b.designator).join(', ')}) · 去选择/编写`;
		btn.addEventListener('click', () => switchTab('boards'));
		preflightBarEl.appendChild(btn);
	}
	if (unmappedCount > 0) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'preflight-chip';
		btn.textContent = `⚠ ${unmappedCount} 个器件未映射 · 查看/绑定`;
		btn.addEventListener('click', () => switchTab('mapper'));
		preflightBarEl.appendChild(btn);
	}
	if (errCount > 0 || warnCount > 0) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = `preflight-chip${errCount > 0 ? ' err' : ''}`;
		btn.textContent = `● 健康检查: ${errCount} 错误 / ${warnCount} 警告 · 查看诊断`;
		btn.addEventListener('click', () => switchTab('health'));
		preflightBarEl.appendChild(btn);
	}
}

function initWorkspaceResizer(): void {
	if (!workspaceResizerEl || !bottomPaneEl)
		return;
	let dragging = false;
	let startY = 0;
	let startH = 275;

	workspaceResizerEl.addEventListener('pointerdown', (ev) => {
		dragging = true;
		startY = ev.clientY;
		startH = bottomPaneEl.getBoundingClientRect().height;
		workspaceResizerEl.classList.add('dragging');
		workspaceResizerEl.setPointerCapture(ev.pointerId);
	});
	workspaceResizerEl.addEventListener('pointermove', (ev) => {
		if (!dragging)
			return;
		const nextH = Math.max(140, Math.min(480, Math.round(startH + (startY - ev.clientY))));
		bottomPaneEl.style.height = `${nextH}px`;
	});
	const endDrag = () => {
		if (!dragging)
			return;
		dragging = false;
		workspaceResizerEl.classList.remove('dragging');
	};
	workspaceResizerEl.addEventListener('pointerup', endDrag);
	workspaceResizerEl.addEventListener('pointercancel', endDrag);
}

function applyState(state: SimStatePayload): void {
	currentSelectedBoardId = state.selectedBoardId;
	const customTotal = updateCustomPartsState(state.customParts ?? [], state.partPackages ?? []);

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

	if (state.audioActive && state.audioChunkBase64)
		playLiveAudioChunk(state.audioChunkBase64, state.audioSampleRate, state.audioChannels);

	renderSerialSubtabs(state.boards);
	renderIoBar(state);
	renderDisplayFrame(state.displayFrame, state.hasTouch);
	setScopeMeta(`${state.ms.toFixed(1)} ms · ${state.probes.length} 探针${state.heap ? ` · Heap ${Math.round(state.heap / 1024)}KB` : ''}`);
	renderProbeCandidates(state.probeCandidates ?? []);
	renderProbeBar(state.probes);
	drawScope(state.probes, state.ms, state.decodes);
	syncCodeEditorOnState(state.boardSlots, state.selectedBoardId);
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
	renderMapper(state.mapped, state.unmapped, customTotal);
	renderCustomPartsList();
	updateSerialFromState(state);
	renderPreflightBar(state);
}

function handleReset(): void {
	clearSerialState();
	resetScopeCursors();
	sendCmd({ cmd: 'reset' });
}

function boot(): void {
	log(`UI mounted · hasBus=${hasEdaBus()}`);
	setStatus('连接仿真引擎…');

	initScope();
	initWorkspaceResizer();
	initSerialConsole();
	initScreen();
	initBoardsTab(() => currentSelectedBoardId);
	initDiagnostics();
	initPartsModal();

	initNavigation(
		{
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
			'reset': handleReset,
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
		},
		closeCustomPartModal,
	);

	cliPill.addEventListener('click', () => switchTab('cli'));
	parasiticsToggle.addEventListener('change', () => sendCmd({ cmd: 'set-parasitics', parasitics: parasiticsToggle.checked }));
	speedSelect.addEventListener('change', () => sendCmd({ cmd: 'set-speed', speed: Number(speedSelect.value) }));
	runBtn.addEventListener('click', () => sendCmd({ cmd: 'toggle-run' }));
	stepTickBtn.addEventListener('click', () => sendCmd({ cmd: 'step-tick' }));
	step1msBtn.addEventListener('click', () => sendCmd({ cmd: 'step-ms', stepMs: 1 }));
	resetBtn.addEventListener('click', handleReset);
	audioBtn.addEventListener('click', () => sendCmd({ cmd: 'toggle-audio' }));
	dirtyPill.addEventListener('click', () => {
		dirtyPill.style.display = 'none';
		sendCmd({ cmd: 'sync-schematic' });
	});
	btnBoardsShortcut.addEventListener('click', () => switchTab('boards'));
	btnMapperSync.addEventListener('click', () => {
		dirtyPill.style.display = 'none';
		sendCmd({ cmd: 'sync-schematic' });
	});
	btnSyncAllPages.addEventListener('click', () => {
		dirtyPill.style.display = 'none';
		sendCmd({ cmd: 'sync-all-pages' });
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
	clearLogBtn.addEventListener('click', () => {
		bootLogEl.textContent = '';
	});

	subscribeEdaBus({
		onSimState: msg => applyState(msg as SimStatePayload),
		onSchematicDirty: () => {
			dirtyPill.style.display = 'inline-flex';
		},
		onOpenCustomParts: () => openCustomPartModal(),
	});

	sendCmd({ cmd: 'ready' });
}

boot();
