import type { BoardSlotSummary, FirmwareImageKind } from '../../src/boardManager';
import type { StoragePartInfo } from '../../src/engine';
import type { RuntimeMode } from '../../src/python';
import { arrayBufferToBase64, downloadBase64Binary, downloadTextFile, sendCmd } from './bridge';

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

let lastBoardsRenderKey = '';
let lastStorageRenderKey = '';
let latestBoardSlots: BoardSlotSummary[] = [];
let latestSelectedBoardId: string | null = null;
let activeCodeTarget: { boardId: string; kind: 'file' | 'asm'; name: string } | null = null;
let codeDirty = false;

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
	renderBoardsTab(latestBoardSlots, latestSelectedBoardId);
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

export function syncCodeEditorOnState(slots: BoardSlotSummary[], selectedId: string | null): void {
	latestBoardSlots = slots;
	latestSelectedBoardId = selectedId;
	if (activeCodeTarget) {
		const slot = slots.find(s => s.boardId === activeCodeTarget?.boardId);
		if (!slot) {
			activeCodeTarget = null;
			codeEditorEl.value = '';
			codeDirty = false;
			updateCodeEditorHeader();
		}
		else if (activeCodeTarget.kind === 'asm') {
			if (!codeDirty && codeEditorEl.value !== (slot.asmSource ?? ''))
				codeEditorEl.value = slot.asmSource ?? '';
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

export function renderBoardsTab(slots: BoardSlotSummary[], selectedId: string | null): void {
	latestBoardSlots = slots;
	latestSelectedBoardId = selectedId;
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

export function renderStorageParts(parts: StoragePartInfo[]): void {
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

export function initBoardsTab(getSelectedBoardId: () => string | null): void {
	btnExportFlash.addEventListener('click', () => {
		sendCmd({ cmd: 'export-flash-image', boardId: getSelectedBoardId() ?? undefined });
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
}
