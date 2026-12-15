import type { LitzMappingResult } from '../mapper.ts';
import { injectPcbParasitics } from '../parasitics.ts';
import { extractPcbTraceGeometry } from '../pcb.ts';
import { emitLog, engineState } from './state.ts';

export async function buildEffectiveDiagram(): Promise<string> {
	if (!engineState.parasiticsEnabled || !engineState.currentMapping) {
		engineState.currentInjectedParasitics = [];
		return engineState.currentDiagram;
	}
	try {
		const pcb = await extractPcbTraceGeometry();
		if (pcb.nets.length === 0) {
			engineState.currentInjectedParasitics = [];
			return engineState.currentDiagram;
		}
		const res = injectPcbParasitics(engineState.currentDiagram, engineState.currentMapping.netEndpoints, pcb.nets);
		engineState.currentInjectedParasitics = res.injected;
		if (res.injected.length > 0) {
			emitLog(`PCB RLC parasitics injected on ${res.injected.length} net(s)`);
		}
		return res.diagramJson;
	}
	catch {
		engineState.currentInjectedParasitics = [];
		return engineState.currentDiagram;
	}
}

export function selectAutoSolverMode(mapping: LitzMappingResult | null, diagramJson: string): void {
	let partsCount = mapping?.mapped.length ?? 0;
	let hasAnalogOrPassive = Boolean(
		mapping?.analogRecommended
		|| mapping?.mapped.some(m => m.kind === 'analog' || m.kind === 'passive'),
	);
	if (!mapping && diagramJson) {
		try {
			const parsed = JSON.parse(diagramJson) as { parts?: Array<{ type?: string }> };
			const parts = parsed.parts ?? [];
			partsCount = parts.length;
			hasAnalogOrPassive = parts.some(p => /resistor|capacitor|inductor|opamp|regulator|mosfet|bjt|diode|led|potentiometer|crystal/i.test(p.type ?? ''));
		}
		catch {
			// ignore parse error
		}
	}
	if (hasAnalogOrPassive || partsCount <= 2) {
		engineState.analog = true;
		engineState.solverMode = '自动: SPICE/MNA';
	}
	else {
		engineState.analog = false;
		engineState.solverMode = partsCount > 24 ? '自动: 数字高速(大规模)' : '自动: 数字高速';
	}
}
