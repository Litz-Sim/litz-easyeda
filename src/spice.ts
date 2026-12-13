/**
 * Vendor SPICE `.lib` / `.subckt` parser, session binder, and behavioral
 * fallback stub generator.
 */
import type { Session } from '@litz-sim/litz';
import type { FallbackStubKind, VendorSpiceBinding } from './cache.ts';

export interface ParsedSubcircuit {
	name: string;
	pins: string[];
	body: string;
}

/**
 * Extract `.SUBCKT <name> <pin1> <pin2> ...` definitions from a SPICE library.
 * Handles `+` continuation lines.
 */
export function parseSpiceSubcircuits(libraryText: string): ParsedSubcircuit[] {
	const rawLines = libraryText.split(/\r?\n/);
	const logicalLines: string[] = [];
	for (const raw of rawLines) {
		const trimmed = raw.trim();
		if (!trimmed || trimmed.startsWith('*'))
			continue;
		if (trimmed.startsWith('+') && logicalLines.length > 0) {
			logicalLines[logicalLines.length - 1] += ` ${trimmed.slice(1).trim()}`;
		}
		else {
			logicalLines.push(trimmed);
		}
	}

	const subckts: ParsedSubcircuit[] = [];
	let current: { name: string; pins: string[]; lines: string[] } | null = null;

	for (const line of logicalLines) {
		if (/^\.SUBCKT\s+/i.test(line)) {
			const tokens = line.split(/\s+/);
			const name = tokens[1] ?? '';
			const pins = tokens.slice(2).filter(t => !t.includes('='));
			current = { name, pins, lines: [line] };
			continue;
		}
		if (current) {
			current.lines.push(line);
			if (/^\.ENDS\b/i.test(line)) {
				subckts.push({
					name: current.name,
					pins: current.pins,
					body: current.lines.join('\n'),
				});
				current = null;
			}
		}
	}

	return subckts;
}

export function createFallbackStubSpice(
	kind: FallbackStubKind,
	partPins: string[],
	subcktName = 'LITZ_FALLBACK_STUB',
): VendorSpiceBinding {
	const cleanPins = partPins.length > 0 ? partPins : ['1', '2'];
	const pinNodes = cleanPins.map((_, idx) => `P${idx + 1}`);
	const lines: string[] = [`.SUBCKT ${subcktName} ${pinNodes.join(' ')}`];

	if (kind === 'ideal-power') {
		const vout = pinNodes.find((_, i) => /OUT|VCC|3V3|5V|VDD/i.test(cleanPins[i] ?? '')) ?? pinNodes[0];
		const gnd = pinNodes.find((_, i) => /GND|VSS/i.test(cleanPins[i] ?? '')) ?? pinNodes[pinNodes.length - 1] ?? '0';
		if (vout !== gnd) {
			lines.push(`V_IDEAL ${vout} ${gnd} DC 3.3`);
		}
	}
	else if (kind === 'fixed-high') {
		pinNodes.forEach((p, idx) => {
			lines.push(`V_HI_${idx} ${p} 0 DC 3.3`);
		});
	}
	else if (kind === 'fixed-low') {
		pinNodes.forEach((p, idx) => {
			lines.push(`R_LO_${idx} ${p} 0 1m`);
		});
	}
	else {
		// hi-z: 100M leak to ground so MNA stays non-singular
		pinNodes.forEach((p, idx) => {
			lines.push(`R_HIZ_${idx} ${p} 0 100Meg`);
		});
	}

	lines.push(`.ENDS ${subcktName}`);
	const mapping: Array<[string, string]> = pinNodes.map((mp, idx) => [mp, cleanPins[idx]]);

	return {
		libraryName: `${subcktName}.lib`,
		libraryText: lines.join('\n'),
		subcircuit: subcktName,
		mapping,
	};
}

export interface SessionVendorTarget {
	litzId: string;
	binding: VendorSpiceBinding;
}

export function bindVendorModelsToSession(
	session: Session,
	targets: SessionVendorTarget[],
): { bound: string[]; errors: string[] } {
	const bound: string[] = [];
	const errors: string[] = [];

	for (const t of targets) {
		try {
			session.bindVendorModel(
				t.litzId,
				t.binding.libraryText,
				t.binding.subcircuit,
				t.binding.mapping,
				t.binding.libraryName,
			);
			bound.push(t.litzId);
		}
		catch (err) {
			errors.push(`${t.litzId}: ${err instanceof Error ? err.message : String(err)}`);
		}
	}

	return { bound, errors };
}

export function buildSpiceManifest(
	type: string,
	name: string,
	pins: string[],
	binding: VendorSpiceBinding,
): string {
	const uniquePins = [...new Set(pins.filter(Boolean))];
	const pinList = uniquePins.length > 0 ? uniquePins : [...new Set(binding.mapping.map(([, p]) => p))];
	const lines = [
		'[part]',
		`id = ${JSON.stringify(type)}`,
		`name = ${JSON.stringify(name)}`,
		'version = "1.0.0"',
		'',
	];
	for (const pin of pinList) {
		lines.push(`[pins.${JSON.stringify(pin)}]`);
		lines.push('kind = "passive"');
		lines.push('');
	}
	lines.push('[simulation]');
	lines.push('backend = "spice"');
	lines.push('');
	lines.push('[spice]');
	lines.push(`library = ${JSON.stringify(binding.libraryName)}`);
	if (binding.subcircuit) {
		lines.push(`subcircuit = ${JSON.stringify(binding.subcircuit)}`);
	}
	if (binding.mapping.length > 0) {
		lines.push('');
		lines.push('[spice.mapping]');
		for (const [modelPin, partPin] of binding.mapping) {
			lines.push(`${JSON.stringify(modelPin)} = ${JSON.stringify(partPin)}`);
		}
	}
	return lines.join('\n');
}

export function extractManifestSpiceLibrary(toml: string): string | null {
	if (!/^\s*backend\s*=\s*["']spice["']/m.test(toml))
		return null;
	const match = /^\s*library\s*=\s*["']([^"']+)["']/m.exec(toml);
	return match?.[1]?.trim() || null;
}
