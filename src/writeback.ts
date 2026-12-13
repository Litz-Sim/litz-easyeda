/**
 * Schematic write-back and bi-directional cross-probing utilities.
 * All mutations go through EasyEDA Pro's native `sch_PrimitiveComponent` /
 * `sch_PrimitiveWire` APIs so they integrate with the editor undo stack.
 */

export interface SchematicModifyRequest {
	primitiveId?: string;
	designator?: string;
	value?: string;
	litzPart?: string;
	otherProperty?: Record<string, string | number | boolean | null>;
}

export interface CrossProbeOptions {
	zoom?: boolean;
	color?: { r: number; g: number; b: number; alpha: number };
	radius?: number;
}

export async function modifySchematicComponent(req: SchematicModifyRequest): Promise<{
	ok: boolean;
	primitiveId?: string;
	designator?: string;
	error?: string;
}> {
	let targetId = req.primitiveId;
	let comp = targetId ? await eda.sch_PrimitiveComponent.get(targetId).catch(() => undefined) : undefined;

	if (!comp && req.designator) {
		const all = await eda.sch_PrimitiveComponent.getAll(ESCH_PrimitiveComponentType.COMPONENT, true).catch(() => []);
		comp = (all ?? []).find(c => (c.getState_Designator() ?? '').trim().toUpperCase() === req.designator!.trim().toUpperCase());
		targetId = comp?.getState_PrimitiveId();
	}

	if (!comp || !targetId) {
		return { ok: false, error: `找不到目标器件: ${req.designator ?? req.primitiveId ?? 'unknown'}` };
	}

	const existing = { ...(comp.getState_OtherProperty() ?? {}) } as Record<string, string | number | boolean>;
	if (req.value !== undefined) {
		existing.Value = req.value;
	}
	if (req.litzPart !== undefined) {
		if (req.litzPart.trim())
			existing['Litz Part'] = req.litzPart.trim();
		else
			delete existing['Litz Part'];
	}
	if (req.otherProperty) {
		for (const [k, v] of Object.entries(req.otherProperty)) {
			if (v === null)
				delete existing[k];
			else
				existing[k] = v;
		}
	}

	const updated = await eda.sch_PrimitiveComponent.modify(targetId, { otherProperty: existing });
	if (!updated) {
		return { ok: false, primitiveId: targetId, error: 'sch_PrimitiveComponent.modify 返回空' };
	}

	return {
		ok: true,
		primitiveId: targetId,
		designator: (updated.getState_Designator() ?? comp.getState_Designator() ?? '').trim(),
	};
}

export async function clearCrossProbeMarkers(): Promise<void> {
	await eda.dmt_EditorControl.removeIndicatorMarkers().catch(() => false);
	eda.sch_SelectControl.clearSelected();
}

export async function crossProbeComponents(
	primitiveIds: string[],
	options: CrossProbeOptions = {},
): Promise<boolean> {
	if (!primitiveIds.length)
		return false;

	await eda.dmt_EditorControl.removeIndicatorMarkers().catch(() => false);
	eda.sch_SelectControl.clearSelected();
	await eda.sch_SelectControl.doSelectPrimitives(primitiveIds);

	const markers: IDMT_IndicatorMarkerShape[] = [];
	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;

	for (const id of primitiveIds) {
		const comp = await eda.sch_PrimitiveComponent.get(id).catch(() => undefined);
		if (!comp)
			continue;
		const x = (comp as unknown as { getState_X?: () => number }).getState_X?.();
		const y = (comp as unknown as { getState_Y?: () => number }).getState_Y?.();
		if (typeof x === 'number' && typeof y === 'number') {
			markers.push({
				type: 'circle' as EDMT_IndicatorMarkerType,
				x,
				y,
				r: options.radius ?? 60,
			});
			if (x < minX)
				minX = x;
			if (x > maxX)
				maxX = x;
			if (y < minY)
				minY = y;
			if (y > maxY)
				maxY = y;
		}
	}

	if (markers.length > 0) {
		const color = options.color ?? { r: 53, g: 208, b: 110, alpha: 0.9 };
		await eda.dmt_EditorControl.generateIndicatorMarkers(markers, color, 3, Boolean(options.zoom)).catch(() => false);
		if (options.zoom && Number.isFinite(minX)) {
			const pad = 220;
			await eda.dmt_EditorControl.zoomToRegion(minX - pad, maxX + pad, minY - pad, maxY + pad).catch(() => false);
		}
	}

	return true;
}

export async function highlightVoltageHotspots(
	items: Array<{ x: number; y: number; severity: 'error' | 'warn' | 'ok' }>,
): Promise<void> {
	await eda.dmt_EditorControl.removeIndicatorMarkers().catch(() => false);
	const groups: Record<'error' | 'warn' | 'ok', IDMT_IndicatorMarkerShape[]> = {
		error: [],
		warn: [],
		ok: [],
	};
	for (const item of items) {
		groups[item.severity].push({
			type: 'circle' as EDMT_IndicatorMarkerType,
			x: item.x,
			y: item.y,
			r: 55,
		});
	}
	if (groups.error.length > 0) {
		await eda.dmt_EditorControl.generateIndicatorMarkers(groups.error, { r: 224, g: 82, b: 72, alpha: 0.95 }, 4, false).catch(() => false);
	}
	else if (groups.warn.length > 0) {
		await eda.dmt_EditorControl.generateIndicatorMarkers(groups.warn, { r: 251, g: 191, b: 36, alpha: 0.9 }, 3, false).catch(() => false);
	}
	else if (groups.ok.length > 0) {
		await eda.dmt_EditorControl.generateIndicatorMarkers(groups.ok, { r: 53, g: 208, b: 110, alpha: 0.85 }, 2, false).catch(() => false);
	}
}
