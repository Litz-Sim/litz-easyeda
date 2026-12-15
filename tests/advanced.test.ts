import type { Session } from '@litz-sim/litz';
import type {
	buildUnmappedInspectionPayload,
} from '../src/mapper.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
	clearMemoryPartCache,
	exportPartCacheJson,
	importPartCacheJson,
	savePartCacheRule,
} from '../src/cache.ts';
import { searchLitzCatalog, suggestPinMap } from '../src/catalog.ts';
import { buildLitzToml, buildScopeCsv, encodeWavPcm16 } from '../src/engine.ts';
import { analyzeCircuitHealth } from '../src/health.ts';
import {
	mapSchematicToLitz,
	parseCapacitance,
	parseCrystalFrequencyHz,
	parseResistance,
} from '../src/mapper.ts';
import { dispatchMcpTool } from '../src/mcpBridge.ts';
import { estimateTraceRLC, injectPcbParasitics } from '../src/parasitics.ts';
import { collectPackageManifests, collectPackageSpiceMap, installPartPackageFromBase64, removePartPackage } from '../src/partPackages.ts';
import { aggregateTraceSegments } from '../src/pcb.ts';
import { buildBomReviewMarkdown, buildBomReviewRows } from '../src/report.ts';
import { classifyNetName, parseProtel2Netlist } from '../src/schematic.ts';
import { buildSpiceManifest, createFallbackStubSpice, extractManifestSpiceLibrary, parseSpiceSubcircuits } from '../src/spice.ts';

test('passive shorthand & crystal frequency parsers handle European and SMD formats', () => {
	assert.equal(parseResistance('4R7').ohms, 4.7);
	assert.equal(parseResistance('4K7').ohms, 4700);
	assert.equal(parseResistance('0R').ohms, 0.01);
	assert.equal(parseResistance('2M2').ohms, 2_200_000);
	assert.equal(parseCapacitance('4u7').text, '4.7u');
	assert.equal(parseCapacitance('100nF').text, '100n');
	assert.equal(parseCrystalFrequencyHz('32.768kHz'), 32_768);
	assert.equal(parseCrystalFrequencyHz('16MHz'), 16_000_000);
});

test('4-pin SMD crystal strips GND/CASE pins and maps X1/X2 cleanly', () => {
	const mapped = mapSchematicToLitz({
		pages: [{ uuid: 'p1', name: 'Main' }],
		extractedAt: Date.now(),
		nets: [],
		components: [
			{
				primitiveId: 'y1',
				designator: 'Y1',
				name: '3225 16MHz',
				value: '16MHz',
				manufacturerPart: 'X322516MSB4SI',
				lcscPart: 'C13738',
				footprint: 'OSC-SMD_4P-L3.2-W2.5',
				litzPart: '',
				pins: [
					{ number: '1', name: 'X1', net: 'XTAL_IN' },
					{ number: '2', name: 'GND', net: 'GND' },
					{ number: '3', name: 'X2', net: 'XTAL_OUT' },
					{ number: '4', name: 'CASE', net: 'GND' },
				],
			},
			{
				primitiveId: 'u1',
				designator: 'U1',
				name: 'ATmega328P',
				value: '',
				manufacturerPart: 'ATMEGA328P-AU',
				lcscPart: 'C14877',
				footprint: 'TQFP-32',
				litzPart: '',
				pins: [
					{ number: '7', name: 'PB6', net: 'XTAL_IN' },
					{ number: '8', name: 'PB7', net: 'XTAL_OUT' },
				],
			},
		],
	});

	const diagram = JSON.parse(mapped.diagramJson);
	const y1 = diagram.parts.find((p: { id: string }) => p.id === 'Y1');
	assert.equal(y1.type, 'litz-crystal');
	assert.equal(y1.attrs.frequency, '16000000Hz');
	const y1Conns = diagram.connections.filter(([a, b]: [string, string]) => a.startsWith('Y1:') || b.startsWith('Y1:'));
	assert.equal(y1Conns.length, 2);
	assert.ok(y1Conns.some(([a, b]: [string, string]) => a === 'Y1:1' || b === 'Y1:1'));
	assert.ok(y1Conns.some(([a, b]: [string, string]) => a === 'Y1:2' || b === 'Y1:2'));
});

test('SPICE subcircuit parser and local LCSC cache resolve previously unmapped parts', async () => {
	clearMemoryPartCache();
	const lib = `
* Sample opamp buffer
.SUBCKT MY_BUF IN+ IN- OUT
+ VCC GND
E1 OUT GND IN+ IN- 100k
.ENDS MY_BUF
`;
	const subckts = parseSpiceSubcircuits(lib);
	assert.equal(subckts.length, 1);
	assert.equal(subckts[0].name, 'MY_BUF');
	assert.deepEqual(subckts[0].pins, ['IN+', 'IN-', 'OUT', 'VCC', 'GND']);

	await savePartCacheRule({
		key: 'C999999',
		litzType: 'litz-custom',
		kind: 'analog',
		vendorSpice: {
			libraryName: 'C999999.lib',
			libraryText: lib,
			subcircuit: 'MY_BUF',
			mapping: [['IN+', '1'], ['IN-', '2'], ['OUT', '3'], ['VCC', '4'], ['GND', '5']],
		},
	});

	const exported = exportPartCacheJson();
	clearMemoryPartCache();
	const importedCount = await importPartCacheJson(exported);
	assert.equal(importedCount, 1);

	const mapped = mapSchematicToLitz({
		pages: [],
		extractedAt: Date.now(),
		nets: [],
		components: [
			{
				primitiveId: 'u9',
				designator: 'U9',
				name: 'MysteryIC',
				value: '',
				manufacturerPart: 'MYSTERY-1',
				lcscPart: 'C999999',
				footprint: 'SOIC-8',
				litzPart: '',
				pins: [{ number: '1', name: 'IN+', net: 'SIG' }],
			},
		],
	});
	assert.equal(mapped.mapped.length, 1);
	assert.equal(mapped.mapped[0].source, 'cache');
	assert.equal(mapped.vendorTargets.length, 1);

	const stub = createFallbackStubSpice('ideal-power', ['VIN', 'GND', 'VOUT']);
	assert.ok(stub.libraryText.includes('.SUBCKT LITZ_FALLBACK_STUB'));
	assert.ok(stub.libraryText.includes('V_IDEAL'));
});

test('PCB trace geometry aggregation & lumped RLC parasitic injection', () => {
	const nets = aggregateTraceSegments([
		{ primitiveId: 'l1', net: 'SPI_CLK', layer: 'TOP', lengthMil: 1000, lengthMm: 25.4, widthMil: 10, widthMm: 0.254 },
		{ primitiveId: 'l2', net: 'SPI_CLK', layer: 'TOP', lengthMil: 500, lengthMm: 12.7, widthMil: 10, widthMm: 0.254 },
	]);
	assert.equal(nets.length, 1);
	assert.ok(Math.abs(nets[0].totalLengthMm - 38.1) < 0.01);

	const rlc = estimateTraceRLC(38.1, 0.254);
	assert.ok(rlc.rOhms > 0.05 && rlc.lNh > 10 && rlc.cPf > 2);

	const baseDiagram = JSON.stringify({
		version: 1,
		author: 'EasyEDA Pro',
		editor: 'litz',
		parts: [
			{ type: 'board-esp32-c3-devkitm-1', id: 'U1', top: 0, left: 0 },
			{ type: 'litz-st7789', id: 'DISP1', top: 0, left: 200 },
		],
		connections: [
			['U1:GPIO6', 'DISP1:SCK', 'green', []],
		],
	});

	const injected = injectPcbParasitics(
		baseDiagram,
		{ SPI_CLK: ['U1:GPIO6', 'DISP1:SCK'], GND: ['U1:GND', 'DISP1:GND'] },
		nets,
	);
	assert.equal(injected.injected.length, 1);
	const out = JSON.parse(injected.diagramJson);
	assert.ok(out.parts.some((p: { id: string }) => p.id.startsWith('_par_r_SPI_CLK')));
	assert.ok(out.parts.some((p: { id: string }) => p.id.startsWith('_par_l_SPI_CLK')));
});

test('health diagnostics detect LED overcurrent & I2C pull-up writeback action', () => {
	const mapping = mapSchematicToLitz({
		pages: [],
		extractedAt: Date.now(),
		nets: [],
		components: [
			{
				primitiveId: 'r1',
				designator: 'R1',
				name: 'Resistor',
				value: '100k',
				manufacturerPart: '',
				lcscPart: '',
				footprint: '0603',
				litzPart: '',
				pins: [
					{ number: '1', name: '1', net: '3V3' },
					{ number: '2', name: '2', net: 'I2C_SDA' },
				],
			},
			{
				primitiveId: 'd1',
				designator: 'D1',
				name: 'Red LED',
				value: '',
				manufacturerPart: '',
				lcscPart: 'C2286',
				footprint: '0603',
				litzPart: '',
				pins: [
					{ number: '1', name: 'A', net: '3V3' },
					{ number: '2', name: 'C', net: 'GND' },
				],
			},
		],
	});

	const mockSession = {
		conflicts: () => [],
		fidelityOp: () => ({
			parts: {
				R1: { 1: 3.3, 2: 3.2 },
				D1: { A: 3.3, C: 0 },
			},
			nodes: {},
		}),
		partCurrent: (id: string) => (id === 'D1' ? 0.035 : 0.000001),
		partVoltage: () => null,
	} as unknown as Session;

	const report = analyzeCircuitHealth(mockSession, mapping, []);
	assert.ok(report.diagnostics.some(d => d.id.includes('stress-led-D1')));
	const si = report.diagnostics.find(d => d.id.includes('si-i2c-pullup-R1'));
	assert.ok(si?.action);
	assert.equal(si?.action?.newValue, '4.7k');
});

test('MCP bridge dispatches read, inspect, register, and modify tools', async () => {
	clearMemoryPartCache();
	const snapshot = {
		pages: [{ uuid: 'p1', name: 'Sheet1' }],
		extractedAt: Date.now(),
		nets: parseProtel2Netlist('(\nVCC\nU1-1\n)\n'),
		components: [
			{
				primitiveId: 'u1',
				designator: 'U1',
				name: 'UnknownSensor',
				value: '',
				manufacturerPart: 'SENS-XYZ',
				lcscPart: 'C88888',
				footprint: 'QFN-8',
				litzPart: '',
				pins: [{ number: '1', name: 'VDD', net: 'VCC' }],
			},
		],
	};

	let modifiedValue = '';
	const hooks = {
		getSchematicSnapshot: async () => snapshot,
		getCurrentMapping: () => mapSchematicToLitz(snapshot),
		syncSchematic: async () => mapSchematicToLitz(snapshot),
		modifySchematic: async (req: { value?: string }) => {
			modifiedValue = req.value ?? '';
			return { ok: true, primitiveId: 'u1', designator: 'U1' };
		},
		pushFirmware: async () => {},
		runSimulation: async () => ({ ms: 10, running: false, serial: 'boot ok\n' }),
		probeSignals: async () => ({ ms: 10, probes: [] }),
		decodeBus: async () => ({ decodes: [] }),
		getHealthReport: () => null,
	};

	const unmapped = await dispatchMcpTool('inspect_unmapped_parts', {}, hooks) as ReturnType<typeof buildUnmappedInspectionPayload>;
	assert.equal(unmapped.unmappedCount, 1);

	const reg = await dispatchMcpTool('register_part_model', {
		key: 'C88888',
		litzType: 'litz-bmp280',
		kind: 'io',
	}, hooks) as { mappedCount: number };
	assert.equal(reg.mappedCount, 1);

	await dispatchMcpTool('modify_schematic', { designator: 'U1', value: '3.3V' }, hooks);
	assert.equal(modifiedValue, '3.3V');
});

test('net classification and WAV/CSV/TOML export helpers produce valid output', () => {
	assert.equal(classifyNetName('GND').isGround, true);
	assert.equal(classifyNetName('3V3').isPower, true);
	assert.equal(classifyNetName('DATA[3]').busGroup, 'DATA');

	const wav = encodeWavPcm16(new Int16Array([0, 1000, -1000]), 48000, 1);
	assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
	assert.equal(wav.byteLength, 44 + 6);

	const csv = buildScopeCsv([
		{
			name: 'LED',
			point: 'led1:A',
			net: 1,
			digital: [[0, 0], [1000, 1]],
			volts: [],
			edges: 1,
			high_ns: 0,
			low_ns: 1000,
			frequency_hz: null,
			duty: null,
			min_volts: null,
			max_volts: null,
		},
	]);
	assert.ok(csv.includes('LED,led1:A,1000,digital,1'));
	assert.ok(buildLitzToml('esp32c3', 'app.bin').includes('board = "esp32c3"'));
});

test('custom SPICE part packages emit declarative backend = "spice" manifest bundles', async () => {
	const lib = [
		'.SUBCKT MY_AMP INP INN OUT VCC GND',
		'E1 OUT GND INP INN 1000',
		'.ENDS MY_AMP',
	].join('\n');

	const toml = buildSpiceManifest('custom-amp', 'My Amp', ['INP', 'INN', 'OUT', 'VCC', 'GND'], {
		libraryName: 'amp.lib',
		libraryText: lib,
		subcircuit: 'MY_AMP',
		mapping: [['INP', 'INP'], ['INN', 'INN'], ['OUT', 'OUT'], ['VCC', 'VCC'], ['GND', 'GND']],
	});
	assert.equal(extractManifestSpiceLibrary(toml), 'amp.lib');
	assert.ok(toml.includes('backend = "spice"'));

	const zip = new JSZip();
	zip.file('part.json', JSON.stringify({
		format: 'litz-part-package',
		name: 'amp-pkg',
		parts: [
			{
				type: 'custom-amp',
				name: 'My Amp',
				pins: ['INP', 'INN', 'OUT', 'VCC', 'GND'],
				spice: { library: 'models/amp.lib', subcircuit: 'MY_AMP' },
			},
		],
	}));
	zip.file('models/amp.lib', lib);
	const zipBase64 = await zip.generateAsync({ type: 'base64' });

	await installPartPackageFromBase64(zipBase64, 'amp-pkg');
	try {
		const manifests = collectPackageManifests();
		const bundle = manifests.find(m => typeof m === 'object' && m.toml.includes('id = "custom-amp"'));
		assert.ok(bundle && typeof bundle === 'object');
		assert.equal(bundle.spice, lib);
		assert.equal(extractManifestSpiceLibrary(bundle.toml), 'amp.lib');
		// Already declaratively bound via [simulation] backend = "spice"
		assert.equal(collectPackageSpiceMap()['custom-amp'], undefined);
	}
	finally {
		await removePartPackage('amp-pkg');
	}
});

test('catalog search and intelligent pin-map suggestion match common aliases', () => {
	const opamps = searchLitzCatalog('opamp');
	assert.ok(opamps.some(item => item.type === 'litz-opamp'));

	const pinMap = suggestPinMap('litz-opamp', [
		{ number: '1', name: 'OUT' },
		{ number: '2', name: 'IN-' },
		{ number: '3', name: 'IN+' },
		{ number: '4', name: 'VSS' },
		{ number: '8', name: 'VDD' },
	]);
	assert.deepEqual(pinMap, {
		1: 'OUT',
		2: 'IN-',
		3: 'IN+',
		4: 'V-',
		8: 'V+',
	});
});

test('PCB via parasitic RLC contribution increases R/L/C and propagates to aggregateTraceSegments', () => {
	const base = estimateTraceRLC(20, 0.254, 1, 0);
	const withVias = estimateTraceRLC(20, 0.254, 1, 4);
	assert.ok(withVias.rOhms > base.rOhms);
	assert.ok(withVias.lNh > base.lNh);
	assert.ok(withVias.cPf > base.cPf);

	const nets = aggregateTraceSegments(
		[{ primitiveId: 't1', net: 'CLK', layer: 'TOP', lengthMil: 500, lengthMm: 12.7, widthMil: 10, widthMm: 0.254 }],
		[
			{ primitiveId: 'v1', net: 'CLK', holeDiameterMm: 0.3, diameterMm: 0.6 },
			{ primitiveId: 'v2', net: 'CLK', holeDiameterMm: 0.3, diameterMm: 0.6 },
		],
	);
	assert.equal(nets.length, 1);
	assert.equal(nets[0].viaCount, 2);
});

test('BOM review report merges health diagnostics, extra DRC, and derating ratios', () => {
	const snapshot = {
		pages: [{ uuid: 'p1', name: 'Main' }],
		extractedAt: Date.now(),
		nets: [],
		components: [
			{
				primitiveId: 'r1',
				designator: 'R1',
				name: 'Resistor',
				value: '100',
				manufacturerPart: 'RC0603FR-07100RL',
				lcscPart: 'C22775',
				footprint: '0603',
				litzPart: '',
				pins: [
					{ number: '1', name: '1', net: 'VCC' },
					{ number: '2', name: '2', net: 'GND' },
				],
			},
			{
				primitiveId: 'u2',
				designator: 'U2',
				name: 'CustomASIC',
				value: '',
				manufacturerPart: 'ASIC-1',
				lcscPart: 'C999999',
				footprint: 'QFN-16',
				litzPart: '',
				pins: [{ number: '1', name: 'VDD', net: 'VCC' }],
			},
		],
	};
	clearMemoryPartCache();
	const mapping = mapSchematicToLitz(snapshot);
	const mockSession = {
		conflicts: () => [],
		fidelityOp: () => ({ parts: { R1: { 1: 3.3, 2: 0 } }, nodes: {} }),
		partCurrent: (id: string) => (id === 'R1' ? 0.0033 : null),
		partVoltage: () => null,
	} as unknown as Session;

	const report = analyzeCircuitHealth(mockSession, mapping, [], [
		{
			id: 'drc-test-1',
			severity: 'warn',
			category: 'drc',
			title: 'EDA DRC 警告',
			detail: '测试原生 DRC 合并',
			primitiveId: 'r1',
		},
	]);
	assert.ok(report.diagnostics.some(d => d.category === 'drc' && d.id === 'drc-test-1'));

	const rows = buildBomReviewRows(snapshot, mapping, report);
	assert.equal(rows.length, 2);
	assert.equal(rows[0].status, 'WARN');
	assert.equal(rows[1].status, 'UNMAPPED');

	const md = buildBomReviewMarkdown(snapshot, mapping, report);
	assert.ok(md.includes('# Litz 仿真应力与 BOM 评审报告'));
	assert.ok(md.includes('C22775'));
	assert.ok(md.includes('drc') || md.includes('EDA DRC 警告'));
});
