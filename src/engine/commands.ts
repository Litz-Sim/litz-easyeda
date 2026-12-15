import type { DcOpSummary, SimCmdMessage } from './types.ts';
import { exportPartCacheJson, importPartCacheJson, removePartCacheRule, savePartCacheRule } from '../cache.ts';
import { analyzeCircuitHealth, collectNativeDrcDiagnostics } from '../health.ts';
import { installPartPackageFromBase64, removePartPackage } from '../partPackages.ts';
import { buildBomReviewMarkdown } from '../report.ts';
import { parseSpiceSubcircuits } from '../spice.ts';
import { saveStudioPrefs } from '../studioPrefs.ts';
import { runFidelityMonteCarlo, runScopeFft, runScopeMath } from '../wasmAbi.ts';
import { clearCrossProbeMarkers, crossProbeComponents, highlightVoltageHotspots, modifySchematicComponent } from '../writeback.ts';
import { buildLitzToml, buildScopeCsv, decodeBase64Bytes, encodeBase64Bytes, encodeWavPcm16, formatMemoryHex } from './exports.ts';
import { buildEffectiveDiagram } from './schematicSync.ts';
import {
	drainSerialChannels,
	editorLink,
	publishState,
	runHealthCheckOnCanvas,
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
			if (engineState.running)
				startLoop();
			else
				stopLoop();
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
		case 'run-ac-sweep': {
			if (s() && msg.drivePart && msg.drivePin && msg.probePart && msg.probePin) {
				try {
					engineState.cachedAcSweep = s()!.fidelityAc({
						drive: { part: msg.drivePart, pin: msg.drivePin },
						probe: { part: msg.probePart, pin: msg.probePin },
						points: msg.points && msg.points > 4 ? msg.points : 64,
						startHz: msg.startHz && msg.startHz > 0 ? msg.startHz : 10,
						stopHz: msg.stopHz && msg.stopHz > 0 ? msg.stopHz : 1_000_000,
						sweep: msg.sweep ?? 'decade',
					});
				}
				catch (err) {
					emitLog(`AC sweep error: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
			}
			break;
		}
		case 'run-parametric-sweep': {
			if (engineState.litz && engineState.currentDiagram && msg.targetId && msg.values?.length && msg.drivePart && msg.drivePin && msg.probePart && msg.probePin) {
				try {
					const baseDoc = JSON.parse(await buildEffectiveDiagram()) as {
						parts?: Array<{ id: string; attrs?: Record<string, string> }>;
					};
					const targetComp = engineState.currentMapping?.mapped.find(m => m.litzId === msg.targetId);
					const series: Array<{ label: string; hz: number[]; magnitude: number[] }> = [];
					for (const val of msg.values.slice(0, 6)) {
						const cloned = JSON.parse(JSON.stringify(baseDoc)) as typeof baseDoc;
						const partObj = cloned.parts?.find(p => p.id === msg.targetId);
						if (partObj) {
							partObj.attrs = { ...(partObj.attrs ?? {}), value: val };
						}
						const tmp = engineState.litz.createSession({
							diagram: JSON.stringify(cloned),
							analog: true,
						});
						try {
							const ac = tmp.fidelityAc({
								drive: { part: msg.drivePart, pin: msg.drivePin },
								probe: { part: msg.probePart, pin: msg.probePin },
								points: msg.points && msg.points > 4 ? msg.points : 48,
								startHz: msg.startHz && msg.startHz > 0 ? msg.startHz : 10,
								stopHz: msg.stopHz && msg.stopHz > 0 ? msg.stopHz : 1_000_000,
								sweep: msg.sweep ?? 'decade',
							});
							series.push({ label: `${targetComp?.designator ?? msg.targetId} = ${val}`, hz: ac.hz, magnitude: ac.magnitude });
						}
						finally {
							tmp.close();
						}
					}
					engineState.cachedParametricAc = {
						targetId: msg.targetId,
						designator: targetComp?.designator ?? msg.targetId,
						series,
					};
					emitLog(`参数扫描完成: ${series.length} 条曲线`);
				}
				catch (err) {
					emitLog(`参数扫描失败: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			break;
		}
		case 'highlight-dc-op': {
			if (msg.enabled === false) {
				if (engineState.cachedDcOp)
					engineState.cachedDcOp = { ...engineState.cachedDcOp, highlighted: false };
				await clearCrossProbeMarkers();
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
				break;
			}
			if (s()) {
				try {
					const op = s()!.fidelityOp();
					const nodes = Object.entries(op.nodes).map(([name, volts]) => ({ name, volts }));
					const parts: DcOpSummary['parts'] = [];
					const hotspots: Array<{ x: number; y: number; severity: 'error' | 'warn' | 'ok' }> = [];
					for (const [id, pins] of Object.entries(op.parts)) {
						const comp = engineState.currentMapping?.mapped.find(m => m.litzId === id);
						const vals = Object.values(pins);
						const vDiff = vals.length >= 2 ? Math.abs(Math.max(...vals) - Math.min(...vals)) : Math.abs(vals[0] ?? 0);
						let powerMw: number | undefined;
						try {
							const iAmp = s()!.partCurrent(id);
							if (typeof iAmp === 'number')
								powerMw = Math.abs(iAmp * vDiff) * 1000;
						}
						catch {
							// ignore
						}
						parts.push({ id, designator: comp?.designator ?? id, pins, ...(powerMw !== undefined ? { powerMw } : {}) });
						if (comp && typeof comp.x === 'number' && typeof comp.y === 'number') {
							const ratedV = comp.passiveMeta?.ratedVoltageV;
							const ratedW = comp.passiveMeta?.ratedPowerW;
							const overVolt = Boolean(ratedV && vDiff > ratedV * 0.9);
							const overPower = Boolean(ratedW && powerMw !== undefined && powerMw / 1000 > ratedW * 0.8);
							hotspots.push({
								x: comp.x,
								y: comp.y,
								severity: overVolt || overPower ? 'error' : vDiff > 3.6 ? 'warn' : 'ok',
							});
						}
					}
					engineState.cachedDcOp = { nodes, parts, highlighted: true };
					if (hotspots.length > 0)
						await highlightVoltageHotspots(hotspots);
					emitLog(`DC 工作点已计算: ${nodes.length} 节点, ${parts.length} 器件`);
				}
				catch (err) {
					emitLog(`DC 工作点失败: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
			}
			break;
		}
		case 'run-scope-fft': {
			if (engineState.litz && s() && msg.probe) {
				try {
					engineState.cachedScopeFft = runScopeFft(engineState.litz, s()!, {
						probe: msg.probe,
						fftSize: msg.fftSize,
						hannWindow: msg.hannWindow,
					});
				}
				catch (err) {
					emitLog(`FFT error: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
			}
			break;
		}
		case 'run-scope-math': {
			if (engineState.litz && s() && msg.left && msg.op) {
				try {
					engineState.cachedScopeMath = runScopeMath(engineState.litz, s()!, {
						left: msg.left,
						right: msg.right,
						op: msg.op,
					});
				}
				catch (err) {
					emitLog(`Scope math error: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
			}
			break;
		}
		case 'run-monte-carlo': {
			if (engineState.litz && s() && msg.part && msg.pin) {
				try {
					engineState.cachedMonteCarlo = runFidelityMonteCarlo(engineState.litz, s()!, {
						part: msg.part,
						pin: msg.pin,
						runs: msg.runs,
						tolerancePct: msg.tolerancePct,
						seed: msg.seed,
						gaussian: msg.gaussian,
					});
				}
				catch (err) {
					emitLog(`Monte Carlo error: ${err instanceof Error ? err.message : String(err)}`);
				}
				publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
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
		case 'run-health': {
			runHealthCheckOnCanvas();
			break;
		}
		case 'cross-probe': {
			if (msg.primitiveId) {
				await crossProbeComponents([msg.primitiveId], { zoom: true });
			}
			break;
		}
		case 'apply-writeback': {
			if (msg.primitiveId && msg.newValue !== undefined) {
				const res = await modifySchematicComponent({
					primitiveId: msg.primitiveId,
					designator: msg.designator,
					value: msg.newValue,
				});
				if (res.ok) {
					emitLog(`已写回原理图: ${res.designator} = ${msg.newValue}`);
					await syncFromActiveSchematic();
				}
				else {
					emitLog(`写回失败: ${res.error}`);
				}
			}
			break;
		}
		case 'register-part': {
			const key = (msg.cacheKey ?? '').trim();
			if (!key)
				return;
			let vendorSpice;
			if (msg.spiceText?.trim()) {
				const parsed = parseSpiceSubcircuits(msg.spiceText);
				if (parsed[0]) {
					vendorSpice = {
						libraryName: `${key}.lib`,
						libraryText: msg.spiceText,
						subcircuit: parsed[0].name,
						mapping: parsed[0].pins.map(p => [p, p] as [string, string]),
					};
				}
			}
			await savePartCacheRule({
				key,
				litzType: (msg.litzType ?? 'litz-custom').trim(),
				kind: msg.kind ?? 'analog',
				...(msg.pinMap && Object.keys(msg.pinMap).length > 0 ? { pinMap: msg.pinMap } : {}),
				...(msg.note?.trim() ? { note: msg.note.trim() } : {}),
				vendorSpice,
				fallback: msg.fallback,
			});
			emitLog(`已保存自定义器件规则: ${key}`);
			await syncFromActiveSchematic();
			publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			break;
		}
		case 'delete-custom-part': {
			const key = (msg.cacheKey ?? '').trim();
			if (!key)
				return;
			await removePartCacheRule(key);
			emitLog(`已删除自定义器件规则: ${key}`);
			await syncFromActiveSchematic();
			publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			break;
		}
		case 'export-cache': {
			eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
				kind: 'cache-json',
				filename: 'litz-part-cache.json',
				text: exportPartCacheJson(),
			});
			break;
		}
		case 'import-cache': {
			if (msg.jsonText) {
				const count = await importPartCacheJson(msg.jsonText);
				emitLog(`已导入 ${count} 条 LCSC 映射缓存`);
				await syncFromActiveSchematic();
			}
			break;
		}
		case 'connect-cli': {
			if (msg.url) {
				engineState.lastCliUrl = msg.url;
				saveStudioPrefs({ lastCliUrl: engineState.lastCliUrl });
				editorLink.connect(msg.url, msg.token ?? '');
			}
			break;
		}
		case 'disconnect-cli': {
			editorLink.disconnect();
			break;
		}
		case 'cli-build': {
			editorLink.triggerBuild(msg.boardId);
			emitLog(`已向 CLI 发送编译请求${msg.boardId ? ` (${msg.boardId})` : ''}`);
			break;
		}
		case 'cli-list-projects': {
			try {
				engineState.cachedCliProjects = await editorLink.listProjects();
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			catch (err) {
				emitLog(`CLI 列出项目失败: ${err instanceof Error ? err.message : String(err)}`);
			}
			break;
		}
		case 'cli-save-project': {
			const name = (msg.projectName ?? 'easyeda-project').trim();
			try {
				const payload = JSON.stringify({
					diagram: JSON.parse(engineState.currentDiagram || '{}'),
					boards: boardManager.getSummaries(),
				}, null, 2);
				await editorLink.writeProject(name, payload);
				emitLog(`已保存工程到 CLI 库: ${name}`);
			}
			catch (err) {
				emitLog(`CLI 保存失败: ${err instanceof Error ? err.message : String(err)}`);
			}
			break;
		}
		case 'export-vcd': {
			if (s()) {
				eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
					kind: 'vcd',
					filename: 'litz-easyeda.vcd',
					text: s()!.trace.vcd(),
				});
			}
			break;
		}
		case 'export-csv': {
			if (s()) {
				eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
					kind: 'csv',
					filename: 'litz-scope.csv',
					text: buildScopeCsv(s()!.scope().probes),
				});
			}
			break;
		}
		case 'export-wav': {
			if (engineState.audioPcmChunks.length > 0) {
				const totalLen = engineState.audioPcmChunks.reduce((acc, c) => acc + c.length, 0);
				const merged = new Int16Array(totalLen);
				let offset = 0;
				for (const c of engineState.audioPcmChunks) {
					merged.set(c, offset);
					offset += c.length;
				}
				const wav = encodeWavPcm16(merged, engineState.audioSampleRate, engineState.audioChannels);
				eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
					kind: 'wav',
					filename: 'litz-audio.wav',
					bytesBase64: encodeBase64Bytes(wav),
				});
			}
			break;
		}
		case 'sync-all-pages': {
			await syncFromActiveSchematic(true);
			publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			break;
		}
		case 'run-health-drc': {
			if (!s())
				return;
			const scope = s()!.scope();
			const drcDiags = await collectNativeDrcDiagnostics();
			const report = analyzeCircuitHealth(s()!, engineState.currentMapping, scope.probes, drcDiags);
			engineState.lastHealthReport = report;
			const markers = report.diagnostics
				.filter(d => typeof d.x === 'number' && typeof d.y === 'number')
				.map(d => ({
					x: d.x!,
					y: d.y!,
					severity: d.severity === 'error' ? 'error' as const : 'warn' as const,
				}));
			if (markers.length > 0) {
				void highlightVoltageHotspots(markers);
			}
			emitLog(`健康检查 + 原生 DRC 完成: ${report.summary.errors} 错误, ${report.summary.warnings} 警告`);
			publishState(`${s()!.chip().name} · ${Math.round(s()!.ms)} ms`);
			break;
		}
		case 'export-bom-report': {
			if (engineState.currentSnapshot && engineState.currentMapping) {
				const md = buildBomReviewMarkdown(engineState.currentSnapshot, engineState.currentMapping, engineState.lastHealthReport);
				eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
					kind: 'bom-report',
					filename: 'litz-bom-review.md',
					text: md,
				});
			}
			break;
		}
		case 'install-hub-part': {
			if (msg.url) {
				try {
					const resp = await fetch(msg.url);
					if (!resp.ok)
						throw new Error(`HTTP ${resp.status}`);
					const buf = new Uint8Array(await resp.arrayBuffer());
					const pkg = await installPartPackageFromBase64(encodeBase64Bytes(buf), msg.name ?? 'hub-part.zip');
					emitLog(`已从 Litz Hub 安装 Part 包: ${pkg.name} (${pkg.parts.map(p => p.type).join(', ')})`);
					await syncFromActiveSchematic();
					publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
				}
				catch (err) {
					const errMsg = err instanceof Error ? err.message : String(err);
					emitLog(`从 Hub 安装 Part 包失败: ${errMsg}`);
					publishState(errMsg, true);
				}
			}
			break;
		}
		case 'export-litz-project': {
			const chip = s()?.chip().name ?? 'esp32c3';
			eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
				kind: 'litz-project',
				filename: 'diagram.json',
				text: engineState.currentDiagram,
				toml: buildLitzToml(chip, engineState.firmwareName),
			});
			break;
		}
	}
}
