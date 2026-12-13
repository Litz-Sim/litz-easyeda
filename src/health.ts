/**
 * Electrical stress, thermal overload, Power Integrity (PI), Signal Integrity (SI),
 * and native EasyEDA DRC diagnostics with one-click schematic write-back actions.
 */
import type { ProbeRecord, Session } from '@litz-sim/litz';
import type { LitzMappingResult, MappedComponentSummary } from './mapper.ts';

export type DiagnosticSeverity = 'error' | 'warn' | 'info';

export interface SchematicWritebackAction {
	label: string;
	primitiveId: string;
	designator: string;
	newValue: string;
}

export interface HealthDiagnostic {
	id: string;
	category: 'stress' | 'pi' | 'si' | 'conflict' | 'drc';
	severity: DiagnosticSeverity;
	title: string;
	detail: string;
	primitiveId?: string;
	designator?: string;
	x?: number;
	y?: number;
	action?: SchematicWritebackAction;
}

export interface MultimeterReading {
	litzId: string;
	designator: string;
	litzType: string;
	voltageDiffV: number | null;
	currentMa: number | null;
	powerMw: number | null;
}

export interface HealthReport {
	generatedAt: number;
	summary: {
		errors: number;
		warnings: number;
		infos: number;
	};
	diagnostics: HealthDiagnostic[];
	readings: MultimeterReading[];
}

function readPinVoltage(
	opParts: Record<string, Record<string, number>>,
	session: Session,
	id: string,
	pin: string,
): number | null {
	const opVal = opParts[id]?.[pin];
	if (typeof opVal === 'number' && Number.isFinite(opVal))
		return opVal;
	const live = session.partVoltage(id, pin);
	return typeof live === 'number' && Number.isFinite(live) ? live : null;
}

export function analyzeCircuitHealth(
	session: Session,
	mapping: LitzMappingResult | null,
	probes: ProbeRecord[] = [],
	extraDiagnostics: HealthDiagnostic[] = [],
): HealthReport {
	const diagnostics: HealthDiagnostic[] = [...extraDiagnostics];
	const readings: MultimeterReading[] = [];

	// 1. Electrical conflicts from Litz kernel
	for (const conflict of session.conflicts()) {
		diagnostics.push({
			id: `conflict-${diagnostics.length + 1}`,
			category: 'conflict',
			severity: 'error',
			title: '电气冲突 / 引脚竞争',
			detail: conflict,
		});
	}

	let opParts: Record<string, Record<string, number>> = {};
	try {
		opParts = session.fidelityOp().parts ?? {};
	}
	catch {
		opParts = {};
	}

	const mappedList: MappedComponentSummary[] = mapping?.mapped ?? [];
	for (const item of mappedList) {
		const iAmps = session.partCurrent(item.litzId);
		const iMa = typeof iAmps === 'number' && Number.isFinite(iAmps) ? iAmps * 1000 : null;

		let vDiff: number | null = null;
		if (item.litzType === 'litz-resistor' || item.litzType === 'litz-capacitor' || item.litzType === 'litz-inductor') {
			const v1 = readPinVoltage(opParts, session, item.litzId, '1');
			const v2 = readPinVoltage(opParts, session, item.litzId, '2');
			if (v1 !== null && v2 !== null)
				vDiff = Math.abs(v1 - v2);
		}
		else if (item.litzType === 'litz-led') {
			const va = readPinVoltage(opParts, session, item.litzId, 'A');
			const vc = readPinVoltage(opParts, session, item.litzId, 'C');
			if (va !== null && vc !== null)
				vDiff = va - vc;
		}

		const powerMw = vDiff !== null && iMa !== null ? Math.abs(vDiff * iMa) : null;

		readings.push({
			litzId: item.litzId,
			designator: item.designator,
			litzType: item.litzType,
			voltageDiffV: vDiff !== null ? Number(vDiff.toFixed(3)) : null,
			currentMa: iMa !== null ? Number(iMa.toFixed(3)) : null,
			powerMw: powerMw !== null ? Number(powerMw.toFixed(3)) : null,
		});

		// Resistor thermal / power rating check
		if (item.litzType === 'litz-resistor' && powerMw !== null) {
			const ratedW = item.passiveMeta?.ratedPowerW ?? 0.1; // default 0603 0.1W
			const ratedMw = ratedW * 1000;
			if (powerMw > ratedMw * 0.8) {
				const sev: DiagnosticSeverity = powerMw > ratedMw ? 'error' : 'warn';
				diagnostics.push({
					id: `stress-r-${item.litzId}`,
					category: 'stress',
					severity: sev,
					title: `${item.designator} 电阻功耗过载 (${powerMw.toFixed(1)} mW / 额定 ${ratedMw.toFixed(0)} mW)`,
					detail: `封装 ${item.passiveMeta?.packageCode ?? '0603'} 建议降额至 80% 以下，可增大阻值或换用更大封装。`,
					primitiveId: item.primitiveId,
					designator: item.designator,
					x: item.x,
					y: item.y,
				});
			}
		}

		// Capacitor overvoltage check
		if (item.litzType === 'litz-capacitor' && vDiff !== null && item.passiveMeta?.ratedVoltageV) {
			const ratedV = item.passiveMeta.ratedVoltageV;
			if (vDiff > ratedV * 0.85) {
				diagnostics.push({
					id: `stress-c-${item.litzId}`,
					category: 'stress',
					severity: vDiff > ratedV ? 'error' : 'warn',
					title: `${item.designator} 电容耐压告警 (${vDiff.toFixed(2)} V / 额定 ${ratedV} V)`,
					detail: `直流偏压接近或超过额定耐压，X5R/X7R 电容将出现明显容值衰减。`,
					primitiveId: item.primitiveId,
					designator: item.designator,
					x: item.x,
					y: item.y,
				});
			}
		}

		// LED overcurrent check (> 20 mA)
		if (item.litzType === 'litz-led' && iMa !== null && Math.abs(iMa) > 20) {
			diagnostics.push({
				id: `stress-led-${item.litzId}`,
				category: 'stress',
				severity: Math.abs(iMa) > 30 ? 'error' : 'warn',
				title: `${item.designator} LED 过流 (${Math.abs(iMa).toFixed(1)} mA)`,
				detail: `常规指示 LED 建议工作电流 5~20 mA，请检查限流电阻阻值。`,
				primitiveId: item.primitiveId,
				designator: item.designator,
				x: item.x,
				y: item.y,
			});
		}
	}

	// 2. PI check: look for power rail brownouts / missing decoupling on MCU
	const mcus = mappedList.filter(m => m.kind === 'mcu');
	const caps = mappedList.filter(m => m.litzType === 'litz-capacitor');
	if (mcus.length > 0 && caps.length === 0) {
		diagnostics.push({
			id: 'pi-decoupling-missing',
			category: 'pi',
			severity: 'warn',
			title: 'PI 电源完整性提示：未检测到去耦电容',
			detail: 'MCU 电源引脚附近建议放置 100nF (X7R/X5R) + 4.7uF 去耦电容以抑制瞬态压降。',
			primitiveId: mcus[0].primitiveId,
			designator: mcus[0].designator,
			x: mcus[0].x,
			y: mcus[0].y,
		});
	}

	for (const probe of probes) {
		const isPowerProbe = /^(?:VCC|VDD|3V3|5V|VBAT|VSYS)/i.test(probe.name);
		if (isPowerProbe && probe.min_volts !== null && probe.max_volts !== null) {
			const ripple = probe.max_volts - probe.min_volts;
			if (ripple > 0.25) {
				diagnostics.push({
					id: `pi-ripple-${probe.name}`,
					category: 'pi',
					severity: ripple > 0.5 ? 'error' : 'warn',
					title: `${probe.name} 电源纹波过大 (${(ripple * 1000).toFixed(0)} mVpp)`,
					detail: `观测到最低电压 ${probe.min_volts.toFixed(2)}V、最高 ${probe.max_volts.toFixed(2)}V，建议增加大容量储能/去耦电容。`,
				});
			}
		}
	}

	// 3. SI check: I2C pull-up resistor sizing
	if (mapping) {
		for (const [netName, eps] of Object.entries(mapping.netEndpoints)) {
			if (!/SDA|SCL|I2C/i.test(netName))
				continue;
			const attachedResistors = mappedList.filter(
				m => m.litzType === 'litz-resistor' && eps.some(ep => ep.startsWith(`${m.litzId}:`)),
			);
			if (attachedResistors.length === 0) {
				diagnostics.push({
					id: `si-i2c-nopullup-${netName}`,
					category: 'si',
					severity: 'warn',
					title: `SI 总线完整性：${netName} 缺少上拉电阻`,
					detail: 'I2C 为开漏总线，标准模式 (100kHz) 建议 4.7kΩ，快速模式 (400kHz) 建议 2.2kΩ 上拉至 VDD。',
				});
			}
			else {
				for (const r of attachedResistors) {
					const ohms = r.passiveMeta?.numericValue;
					if (ohms !== undefined && (ohms > 12000 || ohms < 1000)) {
						const recommended = ohms > 12000 ? '4.7k' : '2.2k';
						diagnostics.push({
							id: `si-i2c-pullup-${r.litzId}`,
							category: 'si',
							severity: 'warn',
							title: `SI 总线完整性：${netName} 上拉电阻 ${r.designator} 阻值欠佳`,
							detail: ohms > 12000
								? `当前阻值偏大 (${ohms}Ω)，上升沿过缓可能导致 I2C 通信丢帧，建议调整为 ${recommended}Ω。`
								: `当前阻值过小 (${ohms}Ω)，灌电流过大可能拉低逻辑低电平，建议调整为 ${recommended}Ω。`,
							primitiveId: r.primitiveId,
							designator: r.designator,
							x: r.x,
							y: r.y,
							action: {
								label: `一键修改 ${r.designator} 为 ${recommended}`,
								primitiveId: r.primitiveId,
								designator: r.designator,
								newValue: recommended,
							},
						});
					}
				}
			}
		}
	}

	return {
		generatedAt: Date.now(),
		summary: {
			errors: diagnostics.filter(d => d.severity === 'error').length,
			warnings: diagnostics.filter(d => d.severity === 'warn').length,
			infos: diagnostics.filter(d => d.severity === 'info').length,
		},
		diagnostics,
		readings,
	};
}

/**
 * Collect native EasyEDA Pro schematic & PCB DRC errors/warnings and convert them
 * into unified `HealthDiagnostic` items.
 */
export async function collectNativeDrcDiagnostics(): Promise<HealthDiagnostic[]> {
	const out: HealthDiagnostic[] = [];
	if (typeof eda === 'undefined')
		return out;

	const flattenDrc = (raw: unknown, sourceLabel: string): void => {
		if (!Array.isArray(raw))
			return;
		const visit = (node: unknown): void => {
			if (!node || typeof node !== 'object')
				return;
			const obj = node as Record<string, unknown>;
			if (Array.isArray(obj.children) && obj.children.length > 0) {
				for (const c of obj.children)
					visit(c);
				return;
			}
			const msg = String(obj.errorInfo ?? obj.message ?? obj.name ?? obj.ruleName ?? '').trim();
			if (!msg)
				return;
			const rawType = String(obj.type ?? obj.level ?? 'warn').toLowerCase();
			const severity: DiagnosticSeverity = rawType.includes('error') || rawType.includes('fatal')
				? 'error'
				: 'warn';
			out.push({
				id: `drc-${sourceLabel}-${out.length + 1}`,
				category: 'drc',
				severity,
				title: `${sourceLabel} DRC: ${String(obj.ruleName ?? obj.errorType ?? '规则检查')}`,
				detail: msg,
			});
		};
		for (const item of raw)
			visit(item);
	};

	const [schDrc, pcbDrc] = await Promise.all([
		eda.sch_Drc?.check?.(true, false, true).catch(() => []) ?? Promise.resolve([]),
		eda.pcb_Drc?.check?.(true, false, true).catch(() => []) ?? Promise.resolve([]),
	]);
	flattenDrc(schDrc, '原理图');
	flattenDrc(pcbDrc, 'PCB');
	return out;
}
