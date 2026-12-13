/**
 * Optional PCB trace lumped RLC (pi-model) parasitic injector.
 * Converts read-only PCB trace geometry (`PcbNetGeometry`) into series R + L
 * and shunt C elements in `diagram.json` without modifying the PCB layout.
 */
import type { LitzConnection, LitzPartSpec } from './mapper.ts';
import type { PcbNetGeometry } from './pcb.ts';

export interface ParasiticInjectionOptions {
	/** Minimum trace length in mm to inject parasitics (default 5mm). */
	minLengthMm?: number;
	/** Copper thickness in oz (default 1 oz = 35 um). */
	copperOz?: number;
	/** Only inject on specific nets; if omitted, injects on non-ground nets >= minLengthMm. */
	targetNets?: string[];
}

export interface InjectedParasiticSummary {
	net: string;
	lengthMm: number;
	widthMm: number;
	viaCount: number;
	rOhms: number;
	lNh: number;
	cPf: number;
}

/**
 * Estimate 1oz (35um) copper trace + via resistance, inductance, and capacitance.
 * Sheet resistance of 1oz copper at 25C is ~0.49 mOhm/square; each via adds ~0.5 nH & ~2 mOhm.
 */
export function estimateTraceRLC(lengthMm: number, widthMm: number, copperOz = 1, viaCount = 0): {
	rOhms: number;
	lNh: number;
	cPf: number;
} {
	const w = Math.max(0.08, widthMm);
	const rSheet = 0.00049 / Math.max(0.5, copperOz);
	const rOhms = Math.max(0.001, rSheet * (lengthMm / w) + viaCount * 0.002);
	// Typical microstrip on FR4: ~0.45 nH/mm + ~0.5 nH/via, ~0.10 pF/mm
	const lNh = Math.max(0.1, lengthMm * 0.45 + viaCount * 0.5);
	const cPf = Math.max(0.05, lengthMm * 0.1 + viaCount * 0.15);
	return {
		rOhms: Number(rOhms.toFixed(4)),
		lNh: Number(lNh.toFixed(2)),
		cPf: Number(cPf.toFixed(2)),
	};
}

export function injectPcbParasitics(
	diagramJson: string,
	netEndpoints: Record<string, string[]>,
	pcbNets: PcbNetGeometry[],
	options: ParasiticInjectionOptions = {},
): {
	diagramJson: string;
	injected: InjectedParasiticSummary[];
} {
	const parsed = JSON.parse(diagramJson) as {
		version: number;
		author: string;
		editor: string;
		parts: LitzPartSpec[];
		connections: LitzConnection[];
	};

	const minLengthMm = options.minLengthMm ?? 5;
	const copperOz = options.copperOz ?? 1;
	const targetSet = options.targetNets ? new Set(options.targetNets.map(n => n.toUpperCase())) : null;
	const gndAnchor = Object.entries(netEndpoints).find(([n]) => /^(?:GND|VSS|AGND|DGND)$/i.test(n))?.[1]?.[0];

	const injected: InjectedParasiticSummary[] = [];
	const pcbByNet = new Map<string, PcbNetGeometry>();
	for (const n of pcbNets) {
		pcbByNet.set(n.net.toUpperCase(), n);
	}

	let idx = 0;
	for (const [netName, endpoints] of Object.entries(netEndpoints)) {
		if (endpoints.length < 2)
			continue;
		if (/^(?:GND|VSS|AGND|DGND)$/i.test(netName))
			continue;
		if (targetSet && !targetSet.has(netName.toUpperCase()))
			continue;

		const geo = pcbByNet.get(netName.toUpperCase());
		if (!geo || geo.totalLengthMm < minLengthMm)
			continue;

		const rlc = estimateTraceRLC(geo.totalLengthMm, geo.avgWidthMm, copperOz, geo.viaCount);
		idx += 1;
		const safeNet = netName.replace(/[^\w-]/g, '_');
		const rId = `_par_r_${safeNet}_${idx}`;
		const lId = `_par_l_${safeNet}_${idx}`;
		const cId = `_par_c_${safeNet}_${idx}`;

		parsed.parts.push(
			{ type: 'litz-resistor', id: rId, top: -120, left: idx * 140, attrs: { value: String(rlc.rOhms) } },
			{ type: 'litz-inductor', id: lId, top: -60, left: idx * 140, attrs: { value: `${rlc.lNh}n` } },
		);
		if (gndAnchor) {
			parsed.parts.push(
				{ type: 'litz-capacitor', id: cId, top: 0, left: idx * 140, attrs: { value: `${rlc.cPf}p` } },
			);
		}

		// Replace direct connections on this net with lumped R-L series + optional C shunt
		const filtered = parsed.connections.filter(([a, b]) => !(endpoints.includes(a) && endpoints.includes(b)));
		const sourceEp = endpoints[0];
		filtered.push([sourceEp, `${rId}:1`, 'gray', []]);
		filtered.push([`${rId}:2`, `${lId}:1`, 'gray', []]);
		for (let i = 1; i < endpoints.length; i++) {
			filtered.push([`${lId}:2`, endpoints[i], 'green', []]);
		}
		if (gndAnchor) {
			filtered.push([`${lId}:2`, `${cId}:1`, 'gray', []]);
			filtered.push([`${cId}:2`, gndAnchor, 'black', []]);
		}
		parsed.connections = filtered;

		injected.push({
			net: netName,
			lengthMm: Number(geo.totalLengthMm.toFixed(2)),
			widthMm: Number(geo.avgWidthMm.toFixed(3)),
			viaCount: geo.viaCount,
			...rlc,
		});
	}

	return {
		diagramJson: JSON.stringify(parsed, null, 2),
		injected,
	};
}
