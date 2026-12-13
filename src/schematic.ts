/**
 * Multi-sheet & hierarchical schematic extractor for EasyEDA Pro.
 * Reads components, pin metadata, power nets, net ports, buses, and Protel2
 * connectivity across all schematic pages in the active project.
 */
import { enrichComponentsWithLcsc } from './catalog.ts';

export interface ExtractSchematicOptions {
	/** Open all schematic pages sequentially so EasyEDA loads unopened sheets before reading. */
	loadAllPages?: boolean;
	/** Enrich missing footprint / MPN from `eda.lib_Device.getByLcscIds`. Default true. */
	enrichLcsc?: boolean;
}

export interface EdaPinInfo {
	number: string;
	name: string;
	net: string;
	x?: number;
	y?: number;
}

export interface EdaComponentInfo {
	primitiveId: string;
	designator: string;
	name: string;
	value: string;
	manufacturerPart: string;
	lcscPart?: string;
	footprint?: string;
	litzPart: string;
	pageUuid?: string;
	pageName?: string;
	x?: number;
	y?: number;
	rotation?: number;
	mirror?: boolean;
	otherProperty?: Record<string, string | number | boolean>;
	pins: EdaPinInfo[];
}

export interface EdaNetNode {
	designator: string;
	pinNumber: string;
}

export interface EdaNetInfo {
	name: string;
	nodes: EdaNetNode[];
	isPower?: boolean;
	isGround?: boolean;
	busGroup?: string;
}

export interface EdaSchematicPageSummary {
	uuid: string;
	name: string;
}

export interface EdaSchematicSnapshot {
	pages?: EdaSchematicPageSummary[];
	components: EdaComponentInfo[];
	nets: EdaNetInfo[];
	extractedAt: number;
}

const GROUND_NET_RE = /^(?:GND|AGND|DGND|PGND|VSS|GNDA|GNDD|GND_\w+)$/i;
const POWER_NET_RE = /^(?:VCC|VDD|VBUS|VIN|VBAT|VSYS|AVCC|DVDD|3V3|3\.3V|5V|12V|1V8|1\.8V|\+\d+(?:\.\d+)?V\d*)$/i;
const BUS_NET_RE = /^([A-Z_]+)\[?\d+\]?$/i;

export function classifyNetName(name: string): { isGround: boolean; isPower: boolean; busGroup?: string } {
	const trimmed = name.trim();
	const isGround = GROUND_NET_RE.test(trimmed);
	const isPower = !isGround && POWER_NET_RE.test(trimmed);
	const busMatch = BUS_NET_RE.exec(trimmed);
	const busGroup = busMatch && !isGround && !isPower ? busMatch[1] : undefined;
	return { isGround, isPower, ...(busGroup ? { busGroup } : {}) };
}

/**
 * Parse a Protel2 netlist string returned by `eda.sch_Netlist.getNetlist('Protel2')`.
 * Protel2 netlists contain `(` ... `)` blocks for nets:
 *   (
 *   NetName
 *   U1-8
 *   R1-1
 *   )
 * and `[` ... `]` blocks for components.
 */
export function parseProtel2Netlist(raw: string): EdaNetInfo[] {
	const nets: EdaNetInfo[] = [];
	if (!raw)
		return nets;

	const lines = raw.split(/\r?\n/).map(l => l.trim());
	let inNet = false;
	let currentName = '';
	let currentNodes: EdaNetNode[] = [];

	for (const line of lines) {
		if (line === '(') {
			inNet = true;
			currentName = '';
			currentNodes = [];
			continue;
		}
		if (line === ')') {
			if (inNet && currentName && currentNodes.length > 0) {
				const meta = classifyNetName(currentName);
				nets.push({ name: currentName, nodes: currentNodes, ...meta });
			}
			inNet = false;
			continue;
		}
		if (!inNet || !line)
			continue;

		if (!currentName) {
			currentName = line;
			continue;
		}

		const token = line.split(/\s+/)[0] ?? '';
		const dashIdx = token.lastIndexOf('-');
		if (dashIdx > 0) {
			const designator = token.slice(0, dashIdx).trim();
			const pinNumber = token.slice(dashIdx + 1).trim();
			if (designator && pinNumber) {
				currentNodes.push({ designator, pinNumber });
			}
		}
	}

	return nets;
}

function readProp(props: Record<string, string | number | boolean> | undefined, keys: string[]): string {
	if (!props)
		return '';
	for (const k of keys) {
		const val = props[k];
		if (val !== undefined && val !== null && String(val).trim()) {
			return String(val).trim();
		}
	}
	return '';
}

function extractLcscPart(props: Record<string, string | number | boolean> | undefined): string {
	const raw = readProp(props, ['Supplier Part', 'LCSC Part', 'LCSC Part #', 'LCSC', 'JLCPCB Part']);
	if (!raw)
		return '';
	const match = /\b(C\d{4,})\b/i.exec(raw);
	return match ? match[1].toUpperCase() : raw;
}

export async function extractActiveSchematic(options: ExtractSchematicOptions = {}): Promise<EdaSchematicSnapshot> {
	const pagesRaw = await eda.dmt_Schematic.getAllSchematicPagesInfo().catch(() => []);
	const currentPageRaw = await eda.dmt_Schematic.getCurrentSchematicPageInfo().catch(() => undefined);

	if (options.loadAllPages && Array.isArray(pagesRaw) && pagesRaw.length > 1) {
		for (const page of pagesRaw) {
			if (page?.uuid && page.uuid !== currentPageRaw?.uuid) {
				await eda.dmt_EditorControl.openDocument(page.uuid).catch(() => false);
			}
		}
		if (currentPageRaw?.uuid) {
			await eda.dmt_EditorControl.openDocument(currentPageRaw.uuid).catch(() => false);
		}
	}

	const [allPageComponents, protel2Raw] = await Promise.all([
		eda.sch_PrimitiveComponent.getAll(ESCH_PrimitiveComponentType.COMPONENT, true).catch(() => []),
		eda.sch_Netlist.getNetlist(ESYS_NetlistType.PROTEL2).catch(() => ''),
	]);

	const rawComponents = (allPageComponents && allPageComponents.length > 0)
		? allPageComponents
		: await eda.sch_PrimitiveComponent.getAll().catch(() => []);

	const pages: EdaSchematicPageSummary[] = (pagesRaw ?? []).map(p => ({
		uuid: p.uuid,
		name: p.name,
	}));

	const nets = parseProtel2Netlist(protel2Raw);
	const pinNetLookup = new Map<string, string>();
	for (const net of nets) {
		for (const node of net.nodes) {
			pinNetLookup.set(`${node.designator}:${node.pinNumber}`, net.name);
		}
	}

	const components: EdaComponentInfo[] = [];
	for (const comp of rawComponents ?? []) {
		const designator = (comp.getState_Designator() ?? '').trim();
		if (!designator)
			continue;

		const primitiveId = comp.getState_PrimitiveId();
		const props = comp.getState_OtherProperty() as Record<string, string | number | boolean> | undefined;
		const value = readProp(props, ['Value', 'value', 'Resistance', 'Capacitance', 'Inductance', 'Frequency']);
		const manufacturerPart = readProp(props, ['Manufacturer Part', 'Device', 'Model', 'LCSC Part Name']);
		const lcscPart = extractLcscPart(props);
		const footprint = readProp(props, ['Footprint', 'Package', '封装'])
			|| String((comp as unknown as { getState_Footprint?: () => { name?: string } }).getState_Footprint?.()?.name ?? '').trim();
		const rawName = (comp.getState_Name() ?? '').trim();
		const name = rawName && !rawName.startsWith('={') ? rawName : (manufacturerPart || rawName);
		const litzPart = readProp(props, ['Litz Part', 'LitzPart', 'litz_part', 'Litz Type', 'litz_type']);

		const x = (comp as unknown as { getState_X?: () => number }).getState_X?.();
		const y = (comp as unknown as { getState_Y?: () => number }).getState_Y?.();
		const rotation = (comp as unknown as { getState_Rotation?: () => number }).getState_Rotation?.();
		const mirror = (comp as unknown as { getState_Mirror?: () => boolean }).getState_Mirror?.();

		const rawPins = (await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(primitiveId).catch(() => [])) ?? [];
		const pins: EdaPinInfo[] = rawPins.map((pin) => {
			const number = (pin.getState_PinNumber() ?? '').trim();
			const pinName = (pin.getState_PinName() ?? '').trim();
			const directNet = (pin as unknown as { getState_Net?: () => string }).getState_Net?.() ?? '';
			const net = directNet || (pinNetLookup.get(`${designator}:${number}`) ?? '');
			const px = (pin as unknown as { getState_X?: () => number }).getState_X?.();
			const py = (pin as unknown as { getState_Y?: () => number }).getState_Y?.();
			return {
				number,
				name: pinName,
				net,
				...(typeof px === 'number' ? { x: px } : {}),
				...(typeof py === 'number' ? { y: py } : {}),
			};
		});

		components.push({
			primitiveId,
			designator,
			name,
			value,
			manufacturerPart,
			lcscPart,
			footprint,
			litzPart,
			...(currentPageRaw?.uuid ? { pageUuid: currentPageRaw.uuid, pageName: currentPageRaw.name } : {}),
			...(typeof x === 'number' ? { x } : {}),
			...(typeof y === 'number' ? { y } : {}),
			...(typeof rotation === 'number' ? { rotation } : {}),
			...(typeof mirror === 'boolean' ? { mirror } : {}),
			...(props ? { otherProperty: { ...props } } : {}),
			pins,
		});
	}

	if (options.enrichLcsc !== false) {
		await enrichComponentsWithLcsc(components);
	}

	return {
		pages,
		components,
		nets,
		extractedAt: Date.now(),
	};
}
