import assert from 'node:assert/strict';
// eslint-disable-next-line test/no-import-node-test
import test from 'node:test';
import { mapSchematicToLitz } from '../src/mapper.ts';
import { parseProtel2Netlist } from '../src/schematic.ts';

test('Case 1: NE555 blinker maps all 7 analog/digital parts with 0 MCU', () => {
	const nets = parseProtel2Netlist(`(
VCC
BAT1-1
U1-8
U1-4
R1-1
)
(
GND
BAT1-2
U1-1
C1-2
LED1-1
)
(
DISCH
R1-2
U1-7
R2-1
)
(
THRES
R2-2
U1-6
U1-2
C1-1
)
(
OUT
U1-3
R3-1
)
(
LED_A
R3-2
LED1-2
)`);

	const result = mapSchematicToLitz({
		extractedAt: Date.now(),
		nets,
		components: [
			{
				primitiveId: 'p1',
				designator: 'BAT1',
				name: 'Battery',
				value: '3.7',
				manufacturerPart: '',
				litzPart: 'litz-battery',
				pins: [
					{ number: '1', name: '+', net: 'VCC' },
					{ number: '2', name: '-', net: 'GND' },
				],
			},
			{
				primitiveId: 'p2',
				designator: 'U1',
				name: 'NE555',
				value: '',
				manufacturerPart: 'NE555',
				litzPart: 'litz-ne555',
				pins: [
					{ number: '1', name: 'GND', net: 'GND' },
					{ number: '2', name: 'TRIG', net: 'THRES' },
					{ number: '3', name: 'OUT', net: 'OUT' },
					{ number: '4', name: 'RESET', net: 'VCC' },
					{ number: '6', name: 'THRES', net: 'THRES' },
					{ number: '7', name: 'DISCH', net: 'DISCH' },
					{ number: '8', name: 'VCC', net: 'VCC' },
				],
			},
			{
				primitiveId: 'p3',
				designator: 'R1',
				name: '1k',
				value: '1000',
				manufacturerPart: '',
				litzPart: 'litz-resistor',
				pins: [
					{ number: '1', name: '1', net: 'VCC' },
					{ number: '2', name: '2', net: 'DISCH' },
				],
			},
			{
				primitiveId: 'p4',
				designator: 'R2',
				name: '10k',
				value: '10000',
				manufacturerPart: '',
				litzPart: 'litz-resistor',
				pins: [
					{ number: '1', name: '1', net: 'DISCH' },
					{ number: '2', name: '2', net: 'THRES' },
				],
			},
			{
				primitiveId: 'p5',
				designator: 'C1',
				name: '100n',
				value: '100n',
				manufacturerPart: '',
				litzPart: 'litz-capacitor',
				pins: [
					{ number: '1', name: '1', net: 'THRES' },
					{ number: '2', name: '2', net: 'GND' },
				],
			},
			{
				primitiveId: 'p6',
				designator: 'R3',
				name: '220',
				value: '220',
				manufacturerPart: '',
				litzPart: 'litz-resistor',
				pins: [
					{ number: '1', name: '1', net: 'OUT' },
					{ number: '2', name: '2', net: 'LED_A' },
				],
			},
			{
				primitiveId: 'p7',
				designator: 'LED1',
				name: 'LED',
				value: '',
				manufacturerPart: '',
				litzPart: 'litz-led',
				pins: [
					{ number: '1', name: 'C', net: 'GND' },
					{ number: '2', name: 'A', net: 'LED_A' },
				],
			},
		],
	});

	assert.equal(result.mapped.length, 7);
	assert.equal(result.unmapped.length, 0);
	assert.equal(result.boardIds.length, 0);
	assert.equal(result.analogRecommended, true);
});

test('Case 2: ESP32-C3 blinky maps board + LED + resistor', () => {
	const result = mapSchematicToLitz({
		extractedAt: Date.now(),
		nets: [],
		components: [
			{
				primitiveId: 'u1',
				designator: 'U1',
				name: 'ESP32-C3',
				value: '',
				manufacturerPart: 'ESP32-C3',
				litzPart: 'board-esp32-c3-devkitm-1',
				pins: [
					{ number: '1', name: 'GND', net: 'GND' },
					{ number: '3', name: 'GPIO8', net: 'GPIO8' },
				],
			},
			{
				primitiveId: 'r1',
				designator: 'R1',
				name: '220',
				value: '220',
				manufacturerPart: '',
				litzPart: 'litz-resistor',
				pins: [
					{ number: '1', name: '1', net: 'GPIO8' },
					{ number: '2', name: '2', net: 'LED_A' },
				],
			},
			{
				primitiveId: 'd1',
				designator: 'LED1',
				name: 'LED',
				value: '',
				manufacturerPart: '',
				litzPart: 'litz-led',
				pins: [
					{ number: '1', name: 'C', net: 'GND' },
					{ number: '2', name: 'A', net: 'LED_A' },
				],
			},
		],
	});

	assert.equal(result.mapped.length, 3);
	assert.equal(result.unmapped.length, 0);
	assert.deepEqual(result.boardIds, ['U1']);
});

test('Case 3: RC lowpass maps passive analog parts cleanly', () => {
	const result = mapSchematicToLitz({
		extractedAt: Date.now(),
		nets: [],
		components: [
			{
				primitiveId: 'b1',
				designator: 'BAT1',
				name: 'BAT',
				value: '5.0',
				manufacturerPart: '',
				litzPart: 'litz-battery',
				pins: [
					{ number: '1', name: '+', net: 'VIN' },
					{ number: '2', name: '-', net: 'GND' },
				],
			},
			{
				primitiveId: 'r1',
				designator: 'R1',
				name: '10k',
				value: '10000',
				manufacturerPart: '',
				litzPart: 'litz-resistor',
				pins: [
					{ number: '1', name: '1', net: 'VIN' },
					{ number: '2', name: '2', net: 'VOUT' },
				],
			},
			{
				primitiveId: 'c1',
				designator: 'C1',
				name: '1u',
				value: '1u',
				manufacturerPart: '',
				litzPart: 'litz-capacitor',
				pins: [
					{ number: '1', name: '1', net: 'VOUT' },
					{ number: '2', name: '2', net: 'GND' },
				],
			},
		],
	});

	assert.equal(result.mapped.length, 3);
	assert.equal(result.unmapped.length, 0);
	assert.equal(result.boardIds.length, 0);
	assert.equal(result.analogRecommended, true);
});

test('Abnormal case: unmapped IC and malformed netlist are handled without throwing', () => {
	const emptyNets = parseProtel2Netlist('');
	assert.deepEqual(emptyNets, []);

	const result = mapSchematicToLitz({
		extractedAt: Date.now(),
		nets: emptyNets,
		components: [
			{
				primitiveId: 'x1',
				designator: 'U99',
				name: 'UNKNOWN_SENSOR_XYZ',
				value: '',
				manufacturerPart: 'XYZ-99',
				litzPart: '',
				pins: [{ number: '1', name: 'VCC', net: 'VCC' }],
			},
		],
	});

	assert.equal(result.mapped.length, 0);
	assert.equal(result.unmapped.length, 1);
	assert.equal(result.unmapped[0].designator, 'U99');
});
