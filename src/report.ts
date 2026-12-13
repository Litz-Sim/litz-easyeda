/**
 * BOM + Simulation Stress Review Report generator (Markdown / CSV).
 * Combines EasyEDA schematic BOM fields with Litz DC/transient operating
 * readings and health diagnostics for pre-fabrication design reviews.
 */
import type { HealthReport } from './health.ts';
import type { LitzMappingResult } from './mapper.ts';
import type { EdaSchematicSnapshot } from './schematic.ts';

export interface BomReviewRow {
	designator: string;
	name: string;
	value: string;
	footprint: string;
	lcscPart: string;
	litzType: string;
	voltageDiffV: number | null;
	currentMa: number | null;
	powerMw: number | null;
	ratedPowerMw: number | null;
	deratingPct: number | null;
	status: 'OK' | 'WARN' | 'ERROR' | 'UNMAPPED';
}

export function buildBomReviewRows(
	snapshot: EdaSchematicSnapshot,
	mapping: LitzMappingResult,
	health: HealthReport | null,
): BomReviewRow[] {
	const mappedByPrim = new Map(mapping.mapped.map(m => [m.primitiveId, m]));
	const readingById = new Map((health?.readings ?? []).map(r => [r.litzId, r]));
	const diagByPrim = new Map<string, Array<'error' | 'warn' | 'info'>>();
	for (const d of health?.diagnostics ?? []) {
		if (!d.primitiveId)
			continue;
		const list = diagByPrim.get(d.primitiveId) ?? [];
		list.push(d.severity);
		diagByPrim.set(d.primitiveId, list);
	}

	return snapshot.components.map((comp) => {
		const m = mappedByPrim.get(comp.primitiveId);
		if (!m) {
			return {
				designator: comp.designator,
				name: comp.name || comp.manufacturerPart || '-',
				value: comp.value || '-',
				footprint: comp.footprint || '-',
				lcscPart: comp.lcscPart || '-',
				litzType: 'UNMAPPED',
				voltageDiffV: null,
				currentMa: null,
				powerMw: null,
				ratedPowerMw: null,
				deratingPct: null,
				status: 'UNMAPPED',
			};
		}

		const r = readingById.get(m.litzId);
		const ratedPowerMw = m.passiveMeta?.ratedPowerW ? m.passiveMeta.ratedPowerW * 1000 : null;
		const powerMw = r?.powerMw ?? null;
		const deratingPct = powerMw !== null && ratedPowerMw !== null && ratedPowerMw > 0
			? Number(((powerMw / ratedPowerMw) * 100).toFixed(1))
			: null;

		const sevs = diagByPrim.get(comp.primitiveId) ?? [];
		const status: BomReviewRow['status'] = sevs.includes('error')
			? 'ERROR'
			: sevs.includes('warn')
				? 'WARN'
				: 'OK';

		return {
			designator: comp.designator,
			name: comp.name || comp.manufacturerPart || m.litzType,
			value: comp.value || '-',
			footprint: comp.footprint || '-',
			lcscPart: comp.lcscPart || '-',
			litzType: m.litzType,
			voltageDiffV: r?.voltageDiffV ?? null,
			currentMa: r?.currentMa ?? null,
			powerMw,
			ratedPowerMw,
			deratingPct,
			status,
		};
	});
}

export function buildBomReviewMarkdown(
	snapshot: EdaSchematicSnapshot,
	mapping: LitzMappingResult,
	health: HealthReport | null,
): string {
	const rows = buildBomReviewRows(snapshot, mapping, health);
	const lines: string[] = [
		'# Litz 仿真应力与 BOM 评审报告',
		'',
		`- 生成时间: ${new Date().toISOString()}`,
		`- 器件总数: ${snapshot.components.length}（已映射 ${mapping.mapped.length} / 未映射 ${mapping.unmapped.length}）`,
		`- 诊断汇总: ${health ? `${health.summary.errors} 错误, ${health.summary.warnings} 警告` : '尚未运行健康检查'}`,
		'',
		'| 位号 | 名称/型号 | 参数 | 封装 | LCSC 料号 | Litz 模型 | 压降 (V) | 电流 (mA) | 功耗 (mW) | 降额比 (%) | 状态 |',
		'| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |',
	];

	for (const row of rows) {
		lines.push(
			`| ${row.designator} | ${row.name} | ${row.value} | ${row.footprint} | ${row.lcscPart} | \`${row.litzType}\` | ${row.voltageDiffV ?? '-'} | ${row.currentMa ?? '-'} | ${row.powerMw ?? '-'} | ${row.deratingPct !== null ? `${row.deratingPct}%` : '-'} | ${row.status} |`,
		);
	}

	if (health && health.diagnostics.length > 0) {
		lines.push('', '## 诊断详情', '');
		for (const d of health.diagnostics) {
			lines.push(`- **[${d.severity.toUpperCase()} / ${d.category}]** ${d.title}: ${d.detail}`);
		}
	}

	return lines.join('\n');
}
