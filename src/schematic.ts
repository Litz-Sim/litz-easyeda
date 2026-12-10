/**
 * Extracts components, pin metadata, and netlist connectivity from the active
 * EasyEDA Pro schematic document.
 */

export interface EdaPinInfo {
	number: string;
	name: string;
	net: string;
}

export interface EdaComponentInfo {
	primitiveId: string;
	designator: string;
	name: string;
	value: string;
	manufacturerPart: string;
	litzPart: string;
	pins: EdaPinInfo[];
}

export interface EdaNetNode {
	designator: string;
	pinNumber: string;
}

export interface EdaNetInfo {
	name: string;
	nodes: EdaNetNode[];
}

export interface EdaSchematicSnapshot {
	components: EdaComponentInfo[];
	nets: EdaNetInfo[];
	extractedAt: number;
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
				nets.push({ name: currentName, nodes: currentNodes });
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

export async function extractActiveSchematic(): Promise<EdaSchematicSnapshot> {
	const [rawComponents, protel2Raw] = await Promise.all([
		eda.sch_PrimitiveComponent.getAll(),
		eda.sch_Netlist.getNetlist(ESYS_NetlistType.PROTEL2).catch(() => ''),
	]);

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
		const props = comp.getState_OtherProperty();
		const value = readProp(props, ['Value', 'value', 'Resistance', 'Capacitance', 'Inductance']);
		const manufacturerPart = readProp(props, ['Manufacturer Part', 'Supplier Part', 'Device', 'Model', 'LCSC Part Name']);
		const rawName = (comp.getState_Name() ?? '').trim();
		const name = rawName && !rawName.startsWith('={') ? rawName : (manufacturerPart || rawName);
		const litzPart = readProp(props, ['Litz Part', 'LitzPart', 'litz_part', 'Litz Type', 'litz_type']);

		const rawPins = (await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(primitiveId).catch(() => [])) ?? [];
		const pins: EdaPinInfo[] = rawPins.map((pin) => {
			const number = (pin.getState_PinNumber() ?? '').trim();
			const pinName = (pin.getState_PinName() ?? '').trim();
			const directNet = (pin as unknown as { getState_Net?: () => string }).getState_Net?.() ?? '';
			const net = directNet || (pinNetLookup.get(`${designator}:${number}`) ?? '');
			return { number, name: pinName, net };
		});

		components.push({
			primitiveId,
			designator,
			name,
			value,
			manufacturerPart,
			litzPart,
			pins,
		});
	}

	return {
		components,
		nets,
		extractedAt: Date.now(),
	};
}
