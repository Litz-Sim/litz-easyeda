/**
 * Atomic MCP tool dispatcher for Wish-Driven Simulation over `connect editor`.
 * Exposes EasyEDA Pro schematic RW, mapping inspection, model registration,
 * firmware push, simulation control, probing, bus decoding, and health reports.
 */
import type { FallbackStubKind, VendorSpiceBinding } from './cache.ts';
import type { HealthReport } from './health.ts';
import type { LitzMappingResult } from './mapper.ts';
import type { EdaSchematicSnapshot } from './schematic.ts';
import type { SchematicModifyRequest } from './writeback.ts';
import { savePartCacheRule } from './cache.ts';
import { buildUnmappedInspectionPayload, mapSchematicToLitz } from './mapper.ts';
import { parseSpiceSubcircuits } from './spice.ts';
import { modifySchematicComponent } from './writeback.ts';

export type McpToolName
	= | 'read_schematic'
		| 'modify_schematic'
		| 'inspect_unmapped_parts'
		| 'register_part_model'
		| 'push_firmware'
		| 'run_simulation'
		| 'probe_signals'
		| 'decode_bus'
		| 'get_health_report';

export interface McpRuntimeHooks {
	getSchematicSnapshot: () => Promise<EdaSchematicSnapshot>;
	getCurrentMapping: () => LitzMappingResult | null;
	syncSchematic: () => Promise<LitzMappingResult | null>;
	modifySchematic?: (req: SchematicModifyRequest) => Promise<{ ok: boolean; primitiveId?: string; designator?: string; error?: string }>;
	pushFirmware: (name: string, bytes: Uint8Array, boardId?: string) => Promise<void>;
	runSimulation: (opts: { durationMs?: number; steps?: number; analog?: boolean; reset?: boolean }) => Promise<{ ms: number; running: boolean; serial: string }>;
	probeSignals: (points: string[]) => Promise<{ ms: number; probes: unknown[] }>;
	decodeBus: (specs: string[]) => Promise<{ decodes: unknown[] }>;
	getHealthReport: () => HealthReport | null;
}

function decodeBase64(b64: string): Uint8Array {
	// eslint-disable-next-line node/prefer-global/buffer
	if (typeof Buffer !== 'undefined') {
		// eslint-disable-next-line node/prefer-global/buffer
		return new Uint8Array(Buffer.from(b64, 'base64'));
	}
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++)
		out[i] = bin.charCodeAt(i);
	return out;
}

export async function dispatchMcpTool(
	tool: string,
	params: Record<string, unknown>,
	hooks: McpRuntimeHooks,
): Promise<unknown> {
	switch (tool as McpToolName) {
		case 'read_schematic': {
			const snapshot = await hooks.getSchematicSnapshot();
			const mapping = mapSchematicToLitz(snapshot);
			return {
				pages: snapshot.pages,
				componentCount: snapshot.components.length,
				netCount: snapshot.nets.length,
				components: snapshot.components,
				nets: snapshot.nets,
				mappedCount: mapping.mapped.length,
				unmappedCount: mapping.unmapped.length,
			};
		}

		case 'modify_schematic': {
			const mod = hooks.modifySchematic ?? modifySchematicComponent;
			const result = await mod({
				primitiveId: typeof params.primitiveId === 'string' ? params.primitiveId : undefined,
				designator: typeof params.designator === 'string' ? params.designator : undefined,
				value: typeof params.value === 'string' ? params.value : undefined,
				litzPart: typeof params.litzPart === 'string' ? params.litzPart : undefined,
				otherProperty: (params.otherProperty && typeof params.otherProperty === 'object')
					? (params.otherProperty as Record<string, string | number | boolean | null>)
					: undefined,
			});
			if (result.ok) {
				await hooks.syncSchematic();
			}
			return result;
		}

		case 'inspect_unmapped_parts': {
			const snapshot = await hooks.getSchematicSnapshot();
			const mapping = mapSchematicToLitz(snapshot);
			return buildUnmappedInspectionPayload(snapshot, mapping);
		}

		case 'register_part_model': {
			const key = String(params.key ?? params.lcscPart ?? params.manufacturerPart ?? '').trim();
			if (!key)
				throw new Error('register_part_model requires `key` (LCSC Part # or Manufacturer Part)');

			const litzType = String(params.litzType ?? 'litz-custom').trim();
			const kind = (params.kind as 'mcu' | 'analog' | 'passive' | 'io') ?? 'analog';
			const pinMap = (params.pinMap && typeof params.pinMap === 'object')
				? (params.pinMap as Record<string, string>)
				: undefined;

			let vendorSpice: VendorSpiceBinding | undefined;
			if (typeof params.spiceText === 'string' && params.spiceText.trim()) {
				const parsed = parseSpiceSubcircuits(params.spiceText);
				const subcircuit = String(params.subcircuit ?? parsed[0]?.name ?? '').trim();
				if (!subcircuit)
					throw new Error('No .SUBCKT found in spiceText');
				const mapping = Array.isArray(params.spicePinMapping)
					? (params.spicePinMapping as Array<[string, string]>)
					: (parsed[0]?.pins ?? []).map(p => [p, p] as [string, string]);
				vendorSpice = {
					libraryName: String(params.libraryName ?? `${key}.lib`),
					libraryText: params.spiceText,
					subcircuit,
					mapping,
				};
			}

			const saved = await savePartCacheRule({
				key,
				litzType,
				kind,
				pinMap,
				attrs: (params.attrs && typeof params.attrs === 'object')
					? (params.attrs as Record<string, string | number | boolean>)
					: undefined,
				vendorSpice,
				fallback: typeof params.fallback === 'string' ? (params.fallback as FallbackStubKind) : undefined,
				note: typeof params.note === 'string' ? params.note : undefined,
			});

			const mapping = await hooks.syncSchematic();
			return {
				saved,
				mappedCount: mapping?.mapped.length ?? 0,
				unmappedCount: mapping?.unmapped.length ?? 0,
			};
		}

		case 'push_firmware': {
			const name = String(params.name ?? 'firmware.bin');
			const b64 = String(params.bytesBase64 ?? '');
			if (!b64)
				throw new Error('push_firmware requires `bytesBase64`');
			const bytes = decodeBase64(b64);
			const boardId = typeof params.boardId === 'string' ? params.boardId : undefined;
			await hooks.pushFirmware(name, bytes, boardId);
			return { ok: true, name, byteLength: bytes.byteLength, boardId };
		}

		case 'run_simulation': {
			return hooks.runSimulation({
				durationMs: typeof params.durationMs === 'number' ? params.durationMs : undefined,
				steps: typeof params.steps === 'number' ? params.steps : undefined,
				analog: typeof params.analog === 'boolean' ? params.analog : undefined,
				reset: typeof params.reset === 'boolean' ? params.reset : undefined,
			});
		}

		case 'probe_signals': {
			const points = Array.isArray(params.points) ? params.points.map(String) : [];
			return hooks.probeSignals(points);
		}

		case 'decode_bus': {
			const specs = Array.isArray(params.specs) ? params.specs.map(String) : [];
			return hooks.decodeBus(specs);
		}

		case 'get_health_report': {
			const report = hooks.getHealthReport();
			return report ?? { error: '仿真会话尚未启动，无法生成健康诊断报告' };
		}

		default:
			throw new Error(`Unknown MCP tool: ${tool}`);
	}
}
