import type { SimCmdMessage } from './types.ts';
import { installPartPackageFromBase64, removePartPackage } from '../partPackages.ts';
import { saveStudioPrefs } from '../studioPrefs.ts';
import { handleAnalysisCmd } from './cmdAnalysis.ts';
import { handleExportAndPartsCmd } from './cmdExportAndParts.ts';
import { decodeBase64Bytes, encodeBase64Bytes, formatMemoryHex } from './exports.ts';
import {
	drainSerialChannels,
	publishState,
	setHostFirmware,
	startLoop,
	startOrRestartSession,
	syncFromActiveSchematic,
} from './session.ts';
import {
	boardManager,
	drainAudioIfActive,
	emitLog,
	engineState,
	ensureLitz,
	hydrateStudioPrefsOnce,
	persistStoragePrefs,
	stopLoop,
} from './state.ts';
import { TOPIC_SIM_EXPORT } from './types.ts';

export async function handleSimCmd(msg: SimCmdMessage): Promise<void> {
	if (await handleAnalysisCmd(msg))
		return;
	if (await handleExportAndPartsCmd(msg))
		return;
	const s = () => engineState.session;
	switch (msg?.cmd) {
		case 'sync-schematic': {
			await syncFromActiveSchematic();
			publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			break;
		}
		case 'ready': {
			try {
				hydrateStudioPrefsOnce();
				await ensureLitz();
				if (!s() && !engineState.currentDiagram) {
					await syncFromActiveSchematic();
				}
				publishState(
					s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '请先在原理图中打开或同步电路',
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
			if (!s())
				return;
			engineState.running = !engineState.running;
			if (engineState.running) {
				startLoop();
			}
			else {
				stopLoop();
				emitLog('[profiler] loop stopped');
			}
			publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
			break;
		}
		case 'step-tick': {
			if (!s())
				return;
			engineState.running = false;
			stopLoop();
			s()!.run(1);
			const serialNow = drainSerialChannels();
			publishState(
				`${s()!.chip().name} · ${s()!.ms.toFixed(3)} ms (单步)`,
				false,
				serialNow.merged || undefined,
				undefined,
				serialNow.hasByBoard ? serialNow.byBoard : undefined,
			);
			break;
		}
		case 'step-ms': {
			if (!s())
				return;
			engineState.running = false;
			stopLoop();
			const stepMs = typeof msg.stepMs === 'number' && msg.stepMs > 0 ? msg.stepMs : 1;
			s()!.advance(stepMs);
			drainAudioIfActive();
			const serialNow = drainSerialChannels();
			publishState(
				`${s()!.chip().name} · ${s()!.ms.toFixed(1)} ms (+${stepMs}ms)`,
				false,
				serialNow.merged || undefined,
				undefined,
				serialNow.hasByBoard ? serialNow.byBoard : undefined,
			);
			break;
		}
		case 'set-profiler': {
			engineState.profilerEnabled = Boolean(msg.profiler);
			if (engineState.profilerEnabled)
				emitLog('[profiler] enabled; collecting 2s runtime samples');
			else
				emitLog('[profiler] disabled');
			publishState(s() ? `${s()!.chip().name} · ${s()!.ms.toFixed(1)} ms` : '就绪');
			break;
		}
		case 'set-speed': {
			if (typeof msg.speed === 'number' && msg.speed > 0) {
				engineState.speedMultiplier = msg.speed;
				saveStudioPrefs({ speedMultiplier: engineState.speedMultiplier });
				publishState(s() ? `${s()!.chip().name} · ${s()!.ms.toFixed(1)} ms` : '就绪');
			}
			break;
		}
		case 'reset': {
			await startOrRestartSession();
			break;
		}
		case 'set-analog': {
			engineState.analog = Boolean(msg.analog);
			await startOrRestartSession();
			break;
		}
		case 'set-parasitics': {
			engineState.parasiticsEnabled = Boolean(msg.parasitics);
			saveStudioPrefs({ parasiticsEnabled: engineState.parasiticsEnabled });
			await startOrRestartSession();
			break;
		}
		case 'select-board': {
			if (msg.boardId) {
				boardManager.setSelectedBoardId(msg.boardId);
				engineState.debugBoardId = msg.boardId;
				saveStudioPrefs({ selectedBoardId: msg.boardId });
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'set-firmware':
		case 'set-board-firmware': {
			if (msg.bytes?.length) {
				setHostFirmware(
					msg.name ?? 'firmware.bin',
					new Uint8Array(msg.bytes),
					msg.boardId,
					msg.imageKind ?? 'app',
				);
			}
			break;
		}
		case 'set-board-meta': {
			if (msg.boardId) {
				boardManager.setMeta(msg.boardId, {
					mac: msg.mac,
					flashSize: msg.flashSize,
					asmSource: msg.asmSource,
				});
				await startOrRestartSession();
			}
			break;
		}
		case 'set-board-runtime': {
			if (msg.boardId && msg.runtime) {
				boardManager.setRuntime(msg.boardId, msg.runtime);
				await startOrRestartSession();
			}
			break;
		}
		case 'use-bundled-firmware':
		case 'clear-board-firmware': {
			if (msg.boardId) {
				boardManager.useBundledFirmware(msg.boardId);
				engineState.firmwareName = boardManager.getSummaries().map(b => `${b.boardId}:${b.appName || '-'}`).join(' + ');
				await startOrRestartSession();
			}
			break;
		}
		case 'add-board-file': {
			if (msg.boardId && msg.name) {
				boardManager.addBoardFile(msg.boardId, msg.name, msg.text ?? '');
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'save-board-file': {
			if (msg.boardId && msg.name && msg.text !== undefined) {
				boardManager.setBoardFile(msg.boardId, msg.name, msg.text);
				if (msg.restart) {
					await startOrRestartSession();
				}
				else {
					publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
				}
			}
			break;
		}
		case 'delete-board-file': {
			if (msg.boardId && msg.name) {
				boardManager.removeBoardFile(msg.boardId, msg.name);
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'save-board-asm': {
			if (msg.boardId && msg.asmSource !== undefined) {
				boardManager.setMeta(msg.boardId, { asmSource: msg.asmSource });
				if (msg.restart) {
					await startOrRestartSession();
				}
				else {
					publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
				}
			}
			break;
		}
		case 'clear-board-asm': {
			if (msg.boardId) {
				boardManager.setMeta(msg.boardId, { asmSource: '' });
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'add-probe': {
			const rawPt = (msg.point ?? '').trim();
			if (!rawPt)
				return;
			let pt = rawPt;
			let name = rawPt;
			if (!pt.includes(':') && engineState.currentMapping?.netEndpoints[pt]?.[0]) {
				pt = engineState.currentMapping.netEndpoints[pt][0];
				name = `${rawPt} (${pt})`;
			}
			if (!engineState.probes.some(p => p.point === pt)) {
				engineState.probes = [...engineState.probes, { name, point: pt }];
				saveStudioPrefs({ probes: engineState.probes });
			}
			if (s()) {
				try {
					s()!.probe.add(name, pt);
					publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
				}
				catch (err) {
					engineState.probes = engineState.probes.filter(p => p.point !== pt);
					saveStudioPrefs({ probes: engineState.probes });
					publishState(err instanceof Error ? err.message : String(err), true);
				}
			}
			break;
		}
		case 'remove-probe': {
			const pt = (msg.point ?? '').trim();
			if (!pt)
				return;
			engineState.probes = engineState.probes.filter(p => p.point !== pt && p.name !== pt);
			saveStudioPrefs({ probes: engineState.probes });
			if (s()) {
				const wasRunning = engineState.running;
				await startOrRestartSession();
				if (!wasRunning && s()) {
					engineState.running = false;
					stopLoop();
					publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
				}
			}
			else {
				publishState('就绪');
			}
			break;
		}
		case 'add-probe-from-selection': {
			try {
				const selected = await eda.sch_SelectControl.getAllSelectedPrimitives();
				if (!selected || selected.length === 0) {
					emitLog('从画布添加探针：请先在原理图画布中选中器件、引脚或网络');
					publishState('请先在原理图画布中选中器件或网络', true);
					return;
				}
				const toAdd: Array<{ name: string; point: string }> = [];
				for (const prim of selected) {
					const p = prim as unknown as {
						getState_PrimitiveId?: () => string;
						getState_Net?: () => string;
					};
					const pid = p.getState_PrimitiveId?.();
					const netName = (p.getState_Net?.() ?? '').trim();
					if (netName && engineState.currentMapping?.netEndpoints[netName]?.[0]) {
						const ep = engineState.currentMapping.netEndpoints[netName][0];
						toAdd.push({ name: netName, point: ep });
						continue;
					}
					const mappedComp = pid ? engineState.currentMapping?.mapped.find(m => m.primitiveId === pid) : undefined;
					if (mappedComp && engineState.currentMapping) {
						const prefix = `${mappedComp.litzId}:`;
						const candidates: Array<{ name: string; point: string }> = [];
						for (const [net, eps] of Object.entries(engineState.currentMapping.netEndpoints)) {
							if (/^(?:GND|AGND|DGND|VSS)$/i.test(net))
								continue;
							for (const ep of eps) {
								if (ep.startsWith(prefix)) {
									candidates.push({ name: net || ep, point: ep });
								}
							}
						}
						toAdd.push(...candidates.slice(0, 2));
					}
				}
				let added = 0;
				for (const item of toAdd) {
					if (engineState.probes.some(pr => pr.point === item.point))
						continue;
					try {
						s()?.probe.add(item.name, item.point);
						engineState.probes = [...engineState.probes, item];
						added += 1;
					}
					catch {
						// skip unresolvable pin
					}
				}
				if (added > 0) {
					saveStudioPrefs({ probes: engineState.probes });
					emitLog(`已从画布选中添加 ${added} 个探针`);
					publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
				}
				else {
					emitLog('选中的图元未找到可添加的新探针');
					publishState('选中图元无可添加的新探针');
				}
			}
			catch (err) {
				const errMsg = err instanceof Error ? err.message : String(err);
				emitLog(`从画布添加探针失败: ${errMsg}`);
				publishState(errMsg, true);
			}
			break;
		}
		case 'add-decoder': {
			const spec = (msg.spec ?? '').trim();
			if (!spec)
				return;
			if (!engineState.decoderSpecs.includes(spec)) {
				engineState.decoderSpecs = [...engineState.decoderSpecs, spec];
				saveStudioPrefs({ decoderSpecs: engineState.decoderSpecs });
			}
			if (s()) {
				try {
					s()!.decode.add(spec);
					publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
				}
				catch (err) {
					publishState(err instanceof Error ? err.message : String(err), true);
				}
			}
			break;
		}
		case 'press-button': {
			if (msg.id && s()) {
				s()!.press(msg.id, Boolean(msg.pressed));
			}
			break;
		}
		case 'set-pot': {
			if (msg.id && typeof msg.value === 'number') {
				engineState.potValues.set(msg.id, msg.value);
				s()?.setControl(msg.id, msg.value);
			}
			break;
		}
		case 'serial-tx': {
			if (msg.text && s()) {
				if (msg.boardId)
					s()!.serial.writeBoard(msg.boardId, `${msg.text}\n`);
				else
					s()!.serial.write(`${msg.text}\n`);
			}
			break;
		}
		case 'debug-select-board': {
			if (msg.boardId) {
				engineState.debugBoardId = msg.boardId;
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'debug-step': {
			const bId = msg.boardId || engineState.debugBoardId || s()?.boards()[0]?.id;
			if (s() && bId && s()!.debug.available(bId)) {
				engineState.running = false;
				stopLoop();
				engineState.lastDebugStop = s()!.debug.step(bId);
				publishState(`${s()!.chip().name} · ${s()!.ms.toFixed(3)} ms (调试单步)`);
			}
			break;
		}
		case 'debug-run': {
			const bId = msg.boardId || engineState.debugBoardId || s()?.boards()[0]?.id;
			if (s() && bId && s()!.debug.available(bId)) {
				engineState.running = false;
				stopLoop();
				engineState.lastDebugStop = s()!.debug.run(bId, 200_000);
				publishState(`${s()!.chip().name} · ${s()!.ms.toFixed(3)} ms (${engineState.lastDebugStop})`);
			}
			break;
		}
		case 'debug-bp-add': {
			const bId = msg.boardId || engineState.debugBoardId || s()?.boards()[0]?.id;
			if (bId && typeof msg.addr === 'number') {
				const addr = msg.addr >>> 0;
				const list = engineState.boardBreakpoints.get(bId) ?? [];
				if (!list.includes(addr)) {
					const next = [...list, addr].sort((a, b) => a - b);
					engineState.boardBreakpoints.set(bId, next);
					if (s()?.debug.available(bId))
						s()!.debug.setBreakpoints(bId, next);
				}
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'debug-bp-clear': {
			const bId = msg.boardId || engineState.debugBoardId || s()?.boards()[0]?.id;
			if (bId) {
				engineState.boardBreakpoints.set(bId, []);
				if (s()?.debug.available(bId))
					s()!.debug.setBreakpoints(bId, []);
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'debug-mem': {
			const bId = msg.boardId || engineState.debugBoardId || s()?.boards()[0]?.id;
			if (s() && bId && s()!.debug.available(bId) && typeof msg.addr === 'number') {
				engineState.debugMemoryAddr = msg.addr >>> 0;
				try {
					const mem = s()!.debug.memory(bId, engineState.debugMemoryAddr, 64);
					engineState.debugMemoryHex = formatMemoryHex(engineState.debugMemoryAddr, mem);
				}
				catch (err) {
					engineState.debugMemoryHex = err instanceof Error ? err.message : String(err);
				}
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'get-spice-deck': {
			if (s()) {
				try {
					engineState.cachedSpiceDeck = s()!.fidelityDeck();
				}
				catch (err) {
					engineState.cachedSpiceDeck = `* 无法生成 SPICE 网表: ${err instanceof Error ? err.message : String(err)}`;
				}
				publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
			}
			break;
		}
		case 'touch': {
			if (s() && typeof msg.x === 'number' && typeof msg.y === 'number') {
				s()!.touch(msg.x, msg.y, Boolean(msg.down));
			}
			break;
		}
		case 'set-named-control': {
			if (msg.id && msg.control && msg.controlValue !== undefined) {
				const key = `${msg.id}:${msg.control}`;
				engineState.namedControlValues.set(key, msg.controlValue);
				try {
					s()?.setNamedControl(msg.id, msg.control, msg.controlValue);
				}
				catch (err) {
					emitLog(`setNamedControl error: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'install-part-package': {
			if (msg.base64) {
				try {
					const pkg = await installPartPackageFromBase64(msg.base64, msg.name ?? 'custom-part.zip');
					emitLog(`已导入 Part 包: ${pkg.name} (${pkg.parts.map(p => p.type).join(', ')})`);
					await syncFromActiveSchematic();
					publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
				}
				catch (err) {
					const errMsg = err instanceof Error ? err.message : String(err);
					emitLog(`导入 Part 包失败: ${errMsg}`);
					publishState(errMsg, true);
				}
			}
			break;
		}
		case 'remove-part-package': {
			if (msg.name) {
				await removePartPackage(msg.name);
				emitLog(`已移除 Part 包: ${msg.name}`);
				await syncFromActiveSchematic();
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'add-storage-file': {
			if (msg.partId && msg.path) {
				const bytes = msg.base64
					? decodeBase64Bytes(msg.base64)
					: new TextEncoder().encode(msg.text ?? '');
				const list = engineState.stagedStorageFiles.get(msg.partId) ?? [];
				const next = [...list.filter(f => f.path !== msg.path), { path: msg.path, bytes }];
				engineState.stagedStorageFiles.set(msg.partId, next);
				persistStoragePrefs();
				emitLog(`已预置虚拟存储文件 ${msg.partId}: ${msg.path} (${bytes.byteLength} B)`);
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'remove-storage-file': {
			if (msg.partId && msg.path) {
				const list = engineState.stagedStorageFiles.get(msg.partId) ?? [];
				engineState.stagedStorageFiles.set(msg.partId, list.filter(f => f.path !== msg.path));
				persistStoragePrefs();
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'read-storage-files': {
			if (s() && msg.partId) {
				try {
					const files = s()!.storageFiles(msg.partId);
					engineState.readbackStorageFiles.set(
						msg.partId,
						files.map((f) => {
							const isText = /\.(?:py|txt|json|csv|ini|toml|log|md)$/i.test(f.path);
							return {
								path: f.path,
								size: f.data.byteLength,
								...(isText ? { textPreview: new TextDecoder().decode(f.data.slice(0, 2048)) } : {}),
								base64: encodeBase64Bytes(f.data),
							};
						}),
					);
					emitLog(`读取 ${msg.partId} 存储卷: ${files.length} 个文件`);
				}
				catch (err) {
					emitLog(`读取存储卷失败: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
			}
			break;
		}
		case 'export-flash-image': {
			if (s()) {
				const bId = msg.boardId || boardManager.getSelectedBoardId() || undefined;
				const img = s()!.flashImage(bId);
				if (img && img.byteLength > 0) {
					eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
						kind: 'flash-bin',
						filename: `litz-${bId || 'mcu'}-flash.bin`,
						bytesBase64: encodeBase64Bytes(img),
					});
				}
				else {
					emitLog('当前板卡无可导出的 Flash 镜像');
				}
			}
			break;
		}
		case 'toggle-audio': {
			engineState.audioActive = !engineState.audioActive;
			if (s() && engineState.audioActive) {
				try {
					s()!.startAudioCapture();
					engineState.audioSampleRate = s()!.audioRate();
					engineState.audioChannels = s()!.audioChannels();
				}
				catch (err) {
					engineState.audioActive = false;
					emitLog(`audio error: ${err instanceof Error ? err.message : String(err)}`);
				}
			}
			publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			break;
		}
		case 'sync-all-pages': {
			await syncFromActiveSchematic(true);
			publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			break;
		}
	}
}
