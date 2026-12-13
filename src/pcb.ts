/**
 * Read-only PCB trace & via geometry reader for lumped parasitic extraction.
 * Uses EasyEDA Pro PCB APIs (`dmt_Pcb`, `pcb_PrimitiveLine`, `pcb_PrimitiveVia`)
 * without modifying any PCB layout primitives.
 */

export interface PcbTraceSegment {
	primitiveId: string;
	net: string;
	layer: string;
	lengthMil: number;
	lengthMm: number;
	widthMil: number;
	widthMm: number;
}

export interface PcbViaInfo {
	primitiveId: string;
	net: string;
	holeDiameterMm: number;
	diameterMm: number;
}

export interface PcbNetGeometry {
	net: string;
	totalLengthMm: number;
	avgWidthMm: number;
	minWidthMm: number;
	segmentCount: number;
	viaCount: number;
	layers: string[];
}

export interface PcbGeometrySnapshot {
	pcbUuid?: string;
	pcbName?: string;
	nets: PcbNetGeometry[];
	segments: PcbTraceSegment[];
	vias: PcbViaInfo[];
	extractedAt: number;
}

const MIL_TO_MM = 0.0254;

export function aggregateTraceSegments(
	segments: PcbTraceSegment[],
	vias: PcbViaInfo[] = [],
): PcbNetGeometry[] {
	const byNet = new Map<string, PcbTraceSegment[]>();
	const viasByNet = new Map<string, number>();

	for (const seg of segments) {
		if (!seg.net || seg.lengthMm <= 0)
			continue;
		const list = byNet.get(seg.net) ?? [];
		list.push(seg);
		byNet.set(seg.net, list);
	}

	for (const via of vias) {
		if (!via.net)
			continue;
		viasByNet.set(via.net, (viasByNet.get(via.net) ?? 0) + 1);
		if (!byNet.has(via.net))
			byNet.set(via.net, []);
	}

	const result: PcbNetGeometry[] = [];
	for (const [net, list] of byNet.entries()) {
		let totalLengthMm = 0;
		let weightedWidth = 0;
		let minWidthMm = Infinity;
		const layers = new Set<string>();
		for (const seg of list) {
			totalLengthMm += seg.lengthMm;
			weightedWidth += seg.widthMm * seg.lengthMm;
			if (seg.widthMm > 0 && seg.widthMm < minWidthMm)
				minWidthMm = seg.widthMm;
			if (seg.layer)
				layers.add(seg.layer);
		}
		result.push({
			net,
			totalLengthMm,
			avgWidthMm: totalLengthMm > 0 ? weightedWidth / totalLengthMm : 0.25,
			minWidthMm: Number.isFinite(minWidthMm) ? minWidthMm : 0.25,
			segmentCount: list.length,
			viaCount: viasByNet.get(net) ?? 0,
			layers: [...layers],
		});
	}

	return result.sort((a, b) => b.totalLengthMm - a.totalLengthMm);
}

export async function extractPcbTraceGeometry(): Promise<PcbGeometrySnapshot> {
	const [pcbInfo, rawLines, rawVias] = await Promise.all([
		eda.dmt_Pcb.getCurrentPcbInfo().catch(() => undefined),
		eda.pcb_PrimitiveLine.getAll().catch(() => []),
		eda.pcb_PrimitiveVia?.getAll?.().catch(() => []) ?? Promise.resolve([]),
	]);

	const segments: PcbTraceSegment[] = [];
	for (const line of rawLines ?? []) {
		const net = String((line as unknown as { getState_Net?: () => string }).getState_Net?.() ?? '').trim();
		if (!net)
			continue;
		const primitiveId = String((line as unknown as { getState_PrimitiveId?: () => string }).getState_PrimitiveId?.() ?? '');
		const sx = Number((line as unknown as { getState_StartX?: () => number }).getState_StartX?.() ?? 0);
		const sy = Number((line as unknown as { getState_StartY?: () => number }).getState_StartY?.() ?? 0);
		const ex = Number((line as unknown as { getState_EndX?: () => number }).getState_EndX?.() ?? 0);
		const ey = Number((line as unknown as { getState_EndY?: () => number }).getState_EndY?.() ?? 0);
		const widthMil = Number((line as unknown as { getState_LineWidth?: () => number }).getState_LineWidth?.() ?? 10);
		const layer = String((line as unknown as { getState_Layer?: () => string | number }).getState_Layer?.() ?? 'TOP');

		const lengthMil = Math.hypot(ex - sx, ey - sy);
		if (lengthMil <= 0)
			continue;

		segments.push({
			primitiveId,
			net,
			layer,
			lengthMil,
			lengthMm: lengthMil * MIL_TO_MM,
			widthMil,
			widthMm: widthMil * MIL_TO_MM,
		});
	}

	const vias: PcbViaInfo[] = [];
	for (const via of rawVias ?? []) {
		const net = String((via as unknown as { getState_Net?: () => string }).getState_Net?.() ?? '').trim();
		if (!net)
			continue;
		const primitiveId = String((via as unknown as { getState_PrimitiveId?: () => string }).getState_PrimitiveId?.() ?? '');
		const holeMil = Number((via as unknown as { getState_HoleDiameter?: () => number }).getState_HoleDiameter?.() ?? 12);
		const diamMil = Number((via as unknown as { getState_Diameter?: () => number }).getState_Diameter?.() ?? 24);
		vias.push({
			primitiveId,
			net,
			holeDiameterMm: holeMil * MIL_TO_MM,
			diameterMm: diamMil * MIL_TO_MM,
		});
	}

	return {
		...(pcbInfo ? { pcbUuid: pcbInfo.uuid, pcbName: pcbInfo.name } : {}),
		nets: aggregateTraceSegments(segments, vias),
		segments,
		vias,
		extractedAt: Date.now(),
	};
}
