export interface McpToolDefinition {
	name: string;
	description: string;
	inputSchema: {
		type: 'object';
		properties: Record<string, unknown>;
		required?: string[];
	};
}

export const MCP_TOOLS: McpToolDefinition[] = [
	{
		name: 'read_schematic',
		description: 'Read the active EasyEDA Pro schematic (pages, components, nets, and Litz mapping summary).',
		inputSchema: {
			type: 'object',
			properties: {},
		},
	},
	{
		name: 'modify_schematic',
		description: 'Modify a component value, LitzPart attribute, or custom property on the active EasyEDA Pro schematic and re-sync.',
		inputSchema: {
			type: 'object',
			properties: {
				primitiveId: { type: 'string', description: 'EasyEDA primitive ID of the target component.' },
				designator: { type: 'string', description: 'Component designator (e.g. R1, U1) if primitiveId is omitted.' },
				value: { type: 'string', description: 'New component value (e.g. 4.7k, 100nF).' },
				litzPart: { type: 'string', description: 'Override LitzPart model identifier.' },
				otherProperty: {
					type: 'object',
					description: 'Additional EasyEDA component properties to update.',
					additionalProperties: true,
				},
			},
		},
	},
	{
		name: 'inspect_unmapped_parts',
		description: 'Inspect components in the active schematic that could not be automatically mapped to Litz models.',
		inputSchema: {
			type: 'object',
			properties: {},
		},
	},
	{
		name: 'register_part_model',
		description: 'Register a Litz Custom Part rule (LCSC/MPN -> Litz model, pinMap, fallback stub, or SPICE .SUBCKT) and re-sync.',
		inputSchema: {
			type: 'object',
			properties: {
				key: { type: 'string', description: 'Cache key (LCSC part number like C12345 or Manufacturer Part).' },
				litzType: { type: 'string', description: 'Target Litz part type (default: litz-custom).' },
				kind: {
					type: 'string',
					enum: ['mcu', 'analog', 'passive', 'io'],
					description: 'Component category.',
				},
				pinMap: {
					type: 'object',
					description: 'Pin number/name mapping to Litz pin names, e.g. {"1":"VCC","2":"GND"}.',
					additionalProperties: { type: 'string' },
				},
				spiceText: { type: 'string', description: 'Optional SPICE .SUBCKT library text.' },
				subcircuit: { type: 'string', description: 'Optional .SUBCKT name when spiceText has multiple.' },
				fallback: { type: 'string', description: 'Optional fallback stub kind.' },
				note: { type: 'string', description: 'Optional note for this custom part.' },
			},
			required: ['key'],
		},
	},
	{
		name: 'push_firmware',
		description: 'Push a compiled firmware binary (base64) to a board slot in Litz Studio and restart simulation.',
		inputSchema: {
			type: 'object',
			properties: {
				name: { type: 'string', description: 'Firmware filename (e.g. firmware.bin, app.elf).' },
				bytesBase64: { type: 'string', description: 'Base64-encoded firmware binary.' },
				boardId: { type: 'string', description: 'Optional target board ID for multi-board schematics.' },
			},
			required: ['bytesBase64'],
		},
	},
	{
		name: 'run_simulation',
		description: 'Start, reset, or advance the mixed-signal simulation and return elapsed ms and serial output.',
		inputSchema: {
			type: 'object',
			properties: {
				durationMs: { type: 'number', description: 'Simulation duration to advance in milliseconds.' },
				steps: { type: 'number', description: 'Exact number of simulation steps to run.' },
				analog: { type: 'boolean', description: 'Enable or disable MNA analog solver.' },
				reset: { type: 'boolean', description: 'Reset and restart simulation session before running.' },
			},
		},
	},
	{
		name: 'probe_signals',
		description: 'Add oscilloscope probe points (e.g. ["led1:A", "U1:GPIO2"]) and read captured waveform samples.',
		inputSchema: {
			type: 'object',
			properties: {
				points: {
					type: 'array',
					items: { type: 'string' },
					description: 'List of probe points in part:pin format.',
				},
			},
			required: ['points'],
		},
	},
	{
		name: 'decode_bus',
		description: 'Attach bus protocol decoders (UART/I2C/SPI specs) and return decoded frames.',
		inputSchema: {
			type: 'object',
			properties: {
				specs: {
					type: 'array',
					items: { type: 'string' },
					description: 'Decoder specs (e.g. ["uart:U1:TX:115200"]).',
				},
			},
			required: ['specs'],
		},
	},
	{
		name: 'get_health_report',
		description: 'Compute circuit health diagnostics (LED overcurrent, missing pull-ups, power/current readings).',
		inputSchema: {
			type: 'object',
			properties: {},
		},
	},
];
