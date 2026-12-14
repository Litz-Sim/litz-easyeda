import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadLitz } from '@litz-sim/litz';
import { LITZ_BUILTIN_CATALOG } from '../src/catalog.ts';
import { mapSchematicToLitz } from '../src/mapper.ts';
import { runFidelityMonteCarlo, runScopeFft, runScopeMath } from '../src/wasmAbi.ts';

const V017_TYPES = [
	'litz-74hc74',
	'litz-74hc245',
	'litz-lm358',
	'litz-pmos',
	'litz-7805',
	'litz-ams1117-3v3',
	'litz-schottky-1n5819',
	'litz-schottky-ss34',
	'litz-tvs',
	'litz-bridge-rectifier',
	'litz-transformer',
	'litz-bjt-2n3904',
	'litz-bjt-2n3906',
	'litz-pattern-generator',
	'litz-i2c-slave',
	'litz-spi-slave',
];

test('v0.17.0 catalog includes all 16 new parts', () => {
	const catalogTypes = new Set(LITZ_BUILTIN_CATALOG.map(entry => entry.type));
	for (const partType of V017_TYPES) {
		assert.equal(catalogTypes.has(partType), true, `missing catalog entry: ${partType}`);
	}
});

test('v0.17.0 mapper resolves new analog, power, logic, and bus slave parts', () => {
	const result = mapSchematicToLitz({
		extractedAt: Date.now(),
		nets: [],
		components: [
			{
				primitiveId: 'u1',
				designator: 'U1',
				name: 'LM358DR',
				value: '',
				manufacturerPart: 'LM358',
				litzPart: '',
				pins: [
					{ number: '1', name: 'OUTA', net: 'OUTA' },
					{ number: '2', name: 'INA-', net: 'INA_N' },
					{ number: '3', name: 'INA+', net: 'INA_P' },
					{ number: '4', name: 'GND', net: 'GND' },
					{ number: '8', name: 'VCC', net: 'VCC' },
				],
			},
			{
				primitiveId: 'u2',
				designator: 'U2',
				name: 'AMS1117-3.3',
				value: '',
				manufacturerPart: 'AMS1117-3.3',
				litzPart: '',
				pins: [
					{ number: '1', name: 'GND', net: 'GND' },
					{ number: '2', name: 'VOUT', net: '3V3' },
					{ number: '3', name: 'VIN', net: '5V' },
				],
			},
			{
				primitiveId: 'u3',
				designator: 'U3',
				name: 'SN74HC74N',
				value: '',
				manufacturerPart: '74HC74',
				litzPart: '',
				pins: [
					{ number: '7', name: 'GND', net: 'GND' },
					{ number: '14', name: 'VCC', net: 'VCC' },
				],
			},
			{
				primitiveId: 'd1',
				designator: 'D1',
				name: '1N5819',
				value: '',
				manufacturerPart: '1N5819',
				litzPart: '',
				pins: [
					{ number: '1', name: 'A', net: 'VIN' },
					{ number: '2', name: 'C', net: 'VOUT' },
				],
			},
			{
				primitiveId: 'q1',
				designator: 'Q1',
				name: '2N3904',
				value: '',
				manufacturerPart: '2N3904',
				litzPart: '',
				pins: [
					{ number: '1', name: 'E', net: 'GND' },
					{ number: '2', name: 'B', net: 'BASE' },
					{ number: '3', name: 'C', net: 'COL' },
				],
			},
			{
				primitiveId: 'br1',
				designator: 'BR1',
				name: 'MB10S',
				value: '',
				manufacturerPart: 'MB10S',
				litzPart: 'litz-bridge-rectifier',
				pins: [
					{ number: '1', name: 'AC1', net: 'AC_L' },
					{ number: '2', name: 'AC2', net: 'AC_N' },
					{ number: '3', name: '+', net: 'VBUS' },
					{ number: '4', name: '-', net: 'GND' },
				],
			},
		],
	});

	assert.equal(result.unmapped.length, 0);
	const byDes = new Map(result.mapped.map(m => [m.designator, m.litzType]));
	assert.equal(byDes.get('U1'), 'litz-lm358');
	assert.equal(byDes.get('U2'), 'litz-ams1117-3v3');
	assert.equal(byDes.get('U3'), 'litz-74hc74');
	assert.equal(byDes.get('D1'), 'litz-schottky-1n5819');
	assert.equal(byDes.get('Q1'), 'litz-bjt-2n3904');
	assert.equal(byDes.get('BR1'), 'litz-bridge-rectifier');
});

test('v0.17.0 WASM ABI invokes scope FFT, scope math, and Monte Carlo', async () => {
	const wasm = await readFile('node_modules/@litz-sim/litz/litz_wasm.wasm');
	const litz = await loadLitz({ wasm: new Uint8Array(wasm) });
	const diagram = JSON.stringify({
		version: 1,
		parts: [
			{ id: 'bat1', type: 'litz-battery', left: 0, top: 0, attrs: { voltage: 5.0 } },
			{ id: 'r1', type: 'litz-resistor', left: 100, top: 0, attrs: { value: '1k' } },
			{ id: 'r2', type: 'litz-resistor', left: 200, top: 0, attrs: { value: '1k' } },
		],
		connections: [
			['bat1:+', 'r1:1', '', []],
			['r1:2', 'r2:1', '', []],
			['r2:2', 'bat1:-', '', []],
		],
	});
	const session = litz.createSession({ diagram, analog: true });
	try {
		session.trace.start();
		session.probe.add('vin', 'r1:1');
		session.probe.add('vmid', 'r1:2');
		session.advance(20);

		const fft = runScopeFft(litz, session, { probe: 'vmid', fftSize: 64, hannWindow: true });
		assert.equal(fft.fftSize, 64);
		assert.ok(fft.bins.length > 0);
		assert.ok(Math.abs(fft.dcVolts - 2.5) < 0.2);

		const math = runScopeMath(litz, session, { left: 'vin', right: 'vmid', op: 'sub' });
		assert.ok(math.stats.count > 0);
		assert.ok(Math.abs(math.stats.mean - 2.5) < 0.2);

		const mc = runFidelityMonteCarlo(litz, session, {
			part: 'r1',
			pin: '2',
			runs: 5,
			tolerancePct: 5,
			seed: 42,
			gaussian: true,
		});
		assert.equal(mc.runs, 5);
		assert.equal(mc.samples.length, 5);
		assert.ok(Math.abs(mc.baseline - 2.5) < 0.2);
	}
	finally {
		session.close();
		litz.close();
	}
});
