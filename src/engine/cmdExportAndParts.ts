import type { SimCmdMessage } from './types.ts';
import { exportPartCacheJson, importPartCacheJson, removePartCacheRule, savePartCacheRule } from '../cache.ts';
import { installPartPackageFromBase64 } from '../partPackages.ts';
import { buildBomReviewMarkdown } from '../report.ts';
import { parseSpiceSubcircuits } from '../spice.ts';
import { saveStudioPrefs } from '../studioPrefs.ts';
import { modifySchematicComponent } from '../writeback.ts';
import { buildLitzToml, buildScopeCsv, encodeBase64Bytes, encodeWavPcm16 } from './exports.ts';
import { editorLink, publishState, syncFromActiveSchematic } from './session.ts';
import { boardManager, emitLog, engineState } from './state.ts';
import { TOPIC_SIM_EXPORT } from './types.ts';

export async function handleExportAndPartsCmd(msg: SimCmdMessage): Promise<boolean> {
	const s = () => engineState.session;
	switch (msg.cmd) {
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
			return true;
		}
		case 'register-part': {
			const key = (msg.cacheKey ?? '').trim();
			if (!key)
				return true;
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
			return true;
		}
		case 'delete-custom-part': {
			const key = (msg.cacheKey ?? '').trim();
			if (!key)
				return true;
			await removePartCacheRule(key);
			emitLog(`已删除自定义器件规则: ${key}`);
			await syncFromActiveSchematic();
			publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			return true;
		}
		case 'export-cache': {
			eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
				kind: 'cache-json',
				filename: 'litz-part-cache.json',
				text: exportPartCacheJson(),
			});
			return true;
		}
		case 'import-cache': {
			if (msg.jsonText) {
				const count = await importPartCacheJson(msg.jsonText);
				emitLog(`已导入 ${count} 条 LCSC 映射缓存`);
				await syncFromActiveSchematic();
			}
			return true;
		}
		case 'connect-cli': {
			if (msg.url) {
				engineState.lastCliUrl = msg.url;
				saveStudioPrefs({ lastCliUrl: engineState.lastCliUrl });
				editorLink.connect(msg.url, msg.token ?? '');
			}
			return true;
		}
		case 'disconnect-cli': {
			editorLink.disconnect();
			return true;
		}
		case 'cli-build': {
			editorLink.triggerBuild(msg.boardId);
			emitLog(`已向 CLI 发送编译请求${msg.boardId ? ` (${msg.boardId})` : ''}`);
			return true;
		}
		case 'cli-list-projects': {
			try {
				engineState.cachedCliProjects = await editorLink.listProjects();
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
			}
			catch (err) {
				emitLog(`CLI 列出项目失败: ${err instanceof Error ? err.message : String(err)}`);
			}
			return true;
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
			return true;
		}
		case 'export-vcd': {
			if (s()) {
				eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
					kind: 'vcd',
					filename: 'litz-easyeda.vcd',
					text: s()!.trace.vcd(),
				});
			}
			return true;
		}
		case 'export-csv': {
			if (s()) {
				eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
					kind: 'csv',
					filename: 'litz-scope.csv',
					text: buildScopeCsv(s()!.scope().probes),
				});
			}
			return true;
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
			return true;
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
			return true;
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
			return true;
		}
		case 'export-litz-project': {
			const chip = s()?.chip().name ?? 'esp32c3';
			eda.sys_MessageBus.publish(TOPIC_SIM_EXPORT, {
				kind: 'litz-project',
				filename: 'diagram.json',
				text: engineState.currentDiagram,
				toml: buildLitzToml(chip, engineState.firmwareName),
			});
			return true;
		}
		default:
			return false;
	}
}
