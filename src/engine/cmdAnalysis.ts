import type { DcOpSummary, SimCmdMessage } from './types.ts';
import { analyzeCircuitHealth, collectNativeDrcDiagnostics } from '../health.ts';
import { runFidelityMonteCarlo, runScopeFft, runScopeMath } from '../wasmAbi.ts';
import { clearCrossProbeMarkers, crossProbeComponents, highlightVoltageHotspots } from '../writeback.ts';
import { buildEffectiveDiagram } from './schematicSync.ts';
import { publishState, runHealthCheckOnCanvas } from './session.ts';
import { emitLog, engineState } from './state.ts';

export async function handleAnalysisCmd(msg: SimCmdMessage): Promise<boolean> {
	const s = () => engineState.session;
	switch (msg.cmd) {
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
			return true;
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
			return true;
		}
		case 'highlight-dc-op': {
			if (msg.enabled === false) {
				if (engineState.cachedDcOp)
					engineState.cachedDcOp = { ...engineState.cachedDcOp, highlighted: false };
				await clearCrossProbeMarkers();
				publishState(s() ? `${s()!.chip().name} · ${Math.round(s()!.ms)} ms` : '就绪');
				return true;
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
			return true;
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
			return true;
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
			return true;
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
			return true;
		}
		case 'run-health': {
			runHealthCheckOnCanvas();
			return true;
		}
		case 'run-health-drc': {
			if (!s())
				return true;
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
			return true;
		}
		case 'cross-probe': {
			if (msg.primitiveId) {
				await crossProbeComponents([msg.primitiveId], { zoom: true });
			}
			return true;
		}
		default:
			return false;
	}
}
