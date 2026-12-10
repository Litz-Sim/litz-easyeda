import type { EdaComponentInfo, EdaSchematicSnapshot } from './schematic';

export interface LitzPartSpec {
	type: string;
	id: string;
	top: number;
	left: number;
	attrs?: Record<string, string | number | boolean>;
}

export type LitzConnection = [string, string, string, string[]];

export interface MappedComponentSummary {
	primitiveId: string;
	designator: string;
	edaName: string;
	litzId: string;
	litzType: string;
	kind: 'mcu' | 'analog' | 'passive' | 'io';
}

export interface UnmappedComponentSummary {
	primitiveId: string;
	designator: string;
	name: string;
}

export interface LitzMappingResult {
	diagramJson: string;
	mapped: MappedComponentSummary[];
	unmapped: UnmappedComponentSummary[];
	boardIds: string[];
	defaultProbes: Array<{ name: string; point: string }>;
	analogRecommended: boolean;
}

function parseResistance(raw: string): string {
	const s = raw.trim().toUpperCase().replace(/Ω|OHM/g, '');
	const match = /^([\d.]+)\s*([KMG])?$/.exec(s);
	if (!match)
		return '1000';
	const num = Number.parseFloat(match[1]);
	if (!Number.isFinite(num))
		return '1000';
	const mult = match[2] === 'K' ? 1e3 : match[2] === 'M' ? 1e6 : match[2] === 'G' ? 1e9 : 1;
	return String(Math.round(num * mult));
}

function parseCapacitance(raw: string): string {
	const s = raw.trim().toUpperCase().replace(/F/g, '');
	const match = /^([\d.]+)\s*([UNPM])?$/.exec(s);
	if (!match)
		return '100n';
	return `${match[1]}${(match[2] ?? '').toLowerCase()}`;
}

function classifyComponent(comp: EdaComponentInfo): {
	type: string;
	kind: 'mcu' | 'analog' | 'passive' | 'io';
	attrs?: Record<string, string | number | boolean>;
} | null {
	if (comp.litzPart) {
		const explicit = comp.litzPart.trim();
		const kind: 'mcu' | 'analog' | 'passive' | 'io' = explicit.startsWith('board-')
			? 'mcu'
			: explicit === 'litz-resistor'
				? 'passive'
				: explicit === 'litz-led' || explicit === 'litz-pushbutton' || explicit === 'litz-ssd1306'
					? 'io'
					: 'analog';
		const attrs: Record<string, string | number | boolean> = {};
		if (explicit === 'litz-resistor') {
			attrs.value = parseResistance(comp.value || comp.name);
		}
		else if (explicit === 'litz-capacitor') {
			attrs.value = parseCapacitance(comp.value || comp.name);
		}
		else if (explicit === 'litz-battery') {
			const v = Number.parseFloat(comp.value);
			attrs.voltage = Number.isFinite(v) && v > 0 ? v : 3.7;
		}
		return {
			type: explicit,
			kind,
			...(Object.keys(attrs).length ? { attrs } : {}),
		};
	}

	const hay = `${comp.name} ${comp.manufacturerPart} ${comp.value} ${comp.designator}`.toUpperCase();

	// MCUs & Development Boards
	if (hay.includes('ESP32-C3') || hay.includes('ESP32C3'))
		return { type: 'board-esp32-c3-devkitm-1', kind: 'mcu' };
	if (hay.includes('ESP32-C6') || hay.includes('ESP32C6'))
		return { type: 'board-esp32-c6-devkitm-1', kind: 'mcu' };
	if (hay.includes('RP2040') || hay.includes('PICO'))
		return { type: 'board-raspberry-pi-pico', kind: 'mcu' };
	if (hay.includes('CH32V003'))
		return { type: 'board-ch32v003', kind: 'mcu' };
	if (hay.includes('ATMEGA328') || hay.includes('ARDUINO UNO'))
		return { type: 'board-arduino-uno', kind: 'mcu' };
	if (hay.includes('ATTINY85'))
		return { type: 'board-attiny85', kind: 'mcu' };
	if (hay.includes('STC89C52') || hay.includes('8051'))
		return { type: 'board-stc89c52', kind: 'mcu' };
	if (hay.includes('ESP32'))
		return { type: 'board-esp32-c3-devkitm-1', kind: 'mcu' };

	// Analog & Active semiconductors
	if (hay.includes('NE555') || hay.includes('555'))
		return { type: 'litz-ne555', kind: 'analog' };
	if (hay.includes('LM386'))
		return { type: 'litz-lm386', kind: 'analog' };
	if (hay.includes('BATTERY') || hay.includes('18650') || hay.includes('LI-ION') || /^BT\d*|^BAT\d*/i.test(comp.designator)) {
		const v = Number.parseFloat(comp.value);
		return { type: 'litz-battery', kind: 'analog', attrs: { voltage: Number.isFinite(v) && v > 0 ? v : 3.7 } };
	}
	if (hay.includes('LM358') || hay.includes('TL072') || hay.includes('OPAMP') || hay.includes('OPA'))
		return { type: 'litz-opamp', kind: 'analog' };
	if (hay.includes('AMS1117') || hay.includes('7805') || hay.includes('LDO'))
		return { type: 'litz-voltage-regulator', kind: 'analog' };
	if (hay.includes('MOSFET') || hay.includes('NMOS') || hay.includes('IRF') || hay.includes('2N7002'))
		return { type: 'litz-nmos', kind: 'analog' };
	if (hay.includes('PMOS') || hay.includes('AO3401'))
		return { type: 'litz-pmos', kind: 'analog' };
	if (hay.includes('NPN') || hay.includes('2N2222') || hay.includes('S8050') || hay.includes('BC547'))
		return { type: 'litz-npn', kind: 'analog' };
	if (hay.includes('PNP') || hay.includes('S8550') || hay.includes('2N3906'))
		return { type: 'litz-pnp', kind: 'analog' };

	// Displays & I2C/SPI peripherals
	if (hay.includes('SSD1306') || hay.includes('OLED'))
		return { type: 'litz-ssd1306', kind: 'io' };
	if (hay.includes('74HC164'))
		return { type: 'litz-74hc164', kind: 'io' };
	if (hay.includes('74HC595'))
		return { type: 'litz-74hc595', kind: 'io' };
	if (hay.includes('BMP280'))
		return { type: 'litz-bmp280', kind: 'io' };
	if (hay.includes('MPU6050'))
		return { type: 'litz-mpu6050', kind: 'io' };
	if (hay.includes('INA219'))
		return { type: 'litz-ina219', kind: 'analog' };
	if (hay.includes('DHT22'))
		return { type: 'litz-dht22', kind: 'io' };

	// Discrete & Passives by designator or name
	if (hay.includes('LED') || /^LED\d*/i.test(comp.designator)) {
		const color = hay.includes('GREEN')
			? 'green'
			: hay.includes('BLUE')
				? 'blue'
				: hay.includes('YELLOW')
					? 'yellow'
					: 'red';
		return { type: 'litz-led', kind: 'io', attrs: { color } };
	}
	if (hay.includes('POT') || /^RV\d*/i.test(comp.designator))
		return { type: 'litz-potentiometer', kind: 'analog', attrs: { value: '10000' } };
	if (hay.includes('SW') || hay.includes('BUTTON') || hay.includes('KEY') || /^SW\d*|^K\d*/i.test(comp.designator))
		return { type: 'litz-pushbutton', kind: 'io', attrs: { color: 'blue' } };
	if (/^R\d+/i.test(comp.designator) || hay.includes('RES'))
		return { type: 'litz-resistor', kind: 'passive', attrs: { value: parseResistance(comp.value || comp.name) } };
	if (/^C\d+/i.test(comp.designator) || hay.includes('CAP'))
		return { type: 'litz-capacitor', kind: 'analog', attrs: { value: parseCapacitance(comp.value || comp.name) } };
	if (/^L\d+/i.test(comp.designator) || hay.includes('IND'))
		return { type: 'litz-inductor', kind: 'analog', attrs: { value: '100u' } };
	if (/^D\d+/i.test(comp.designator) || hay.includes('DIODE') || hay.includes('1N4148') || hay.includes('1N5819'))
		return { type: 'litz-diode', kind: 'analog' };

	return null;
}

function normalizeLitzPin(type: string, pinNumber: string, pinName: string): string {
	const nameUpper = pinName.trim().toUpperCase();
	const numTrim = pinNumber.trim();

	if (type.startsWith('board-')) {
		if (nameUpper === 'GND' || nameUpper === 'VSS')
			return 'GND';
		if (nameUpper === '3V3' || nameUpper === '3.3V' || nameUpper === 'VCC3V3')
			return '3V3';
		if (nameUpper === '5V' || nameUpper === 'VBUS' || nameUpper === 'VIN')
			return '5V';
		const gpioMatch = /^(?:GP)?IO(\d+)$/.exec(nameUpper);
		if (gpioMatch)
			return type.includes('pico') ? `GP${gpioMatch[1]}` : `GPIO${gpioMatch[1]}`;
		if (/^GP\d+$/.test(nameUpper))
			return nameUpper;
		if (/^D\d+$/.test(nameUpper) || /^A\d+$/.test(nameUpper))
			return nameUpper;
		if (nameUpper === 'TX' || nameUpper === 'TXD')
			return 'TX';
		if (nameUpper === 'RX' || nameUpper === 'RXD')
			return 'RX';
		return pinName.trim() || numTrim;
	}

	if (type === 'litz-ne555') {
		const map: Record<string, string> = {
			1: 'GND',
			2: 'TRIG',
			3: 'OUT',
			4: 'RESET',
			5: 'CTRL',
			6: 'THRES',
			7: 'DISCH',
			8: 'VCC',
		};
		if (map[numTrim])
			return map[numTrim];
		return pinName.trim().toUpperCase() || numTrim;
	}

	if (type === 'litz-lm386') {
		const map: Record<string, string> = {
			1: 'GAIN1',
			2: 'IN-',
			3: 'IN+',
			4: 'GND',
			5: 'OUT',
			6: 'VS',
			7: 'BYPASS',
			8: 'GAIN8',
		};
		if (map[numTrim])
			return map[numTrim];
		return pinName.trim().toUpperCase() || numTrim;
	}

	if (type === 'litz-battery') {
		if (nameUpper.includes('-') || nameUpper === 'GND' || numTrim === '2')
			return '-';
		return '+';
	}

	if (type === 'litz-led') {
		if (nameUpper === '-' || nameUpper === 'K' || nameUpper === 'C' || nameUpper === 'CATHODE')
			return 'C';
		if (nameUpper === '+' || nameUpper === 'A' || nameUpper === 'ANODE')
			return 'A';
		return numTrim === '2' ? 'C' : 'A';
	}

	if (type === 'litz-resistor' || type === 'litz-capacitor' || type === 'litz-inductor') {
		return numTrim === '2' ? '2' : '1';
	}

	if (type === 'litz-pushbutton') {
		return numTrim === '2' || numTrim === '3' || numTrim === '4' ? '2.l' : '1.l';
	}

	return pinName.trim() || numTrim;
}

function isGroundNet(netName: string): boolean {
	const u = netName.trim().toUpperCase();
	return u === 'GND' || u === 'AGND' || u === 'DGND' || u === 'VSS';
}

export function mapSchematicToLitz(snapshot: EdaSchematicSnapshot): LitzMappingResult {
	const parts: LitzPartSpec[] = [];
	const mapped: MappedComponentSummary[] = [];
	const unmapped: UnmappedComponentSummary[] = [];
	const boardIds: string[] = [];
	const defaultProbes: Array<{ name: string; point: string }> = [];
	let analogRecommended = false;

	// Track net -> list of "partId:pin"
	const netEndpoints = new Map<string, string[]>();
	const usedIds = new Set<string>();

	let col = 0;
	for (const comp of snapshot.components) {
		const cls = classifyComponent(comp);
		if (!cls) {
			unmapped.push({
				primitiveId: comp.primitiveId,
				designator: comp.designator,
				name: comp.name || comp.manufacturerPart || 'Unknown',
			});
			continue;
		}

		let litzId = comp.designator.replace(/[^\w-]/g, '_');
		if (!litzId || usedIds.has(litzId)) {
			litzId = `${litzId || 'part'}_${parts.length + 1}`;
		}
		usedIds.add(litzId);

		if (cls.kind === 'mcu')
			boardIds.push(litzId);
		if (cls.kind === 'analog')
			analogRecommended = true;

		parts.push({
			type: cls.type,
			id: litzId,
			top: Math.floor(col / 4) * 140,
			left: (col % 4) * 200,
			...(cls.attrs ? { attrs: cls.attrs } : {}),
		});
		col += 1;

		mapped.push({
			primitiveId: comp.primitiveId,
			designator: comp.designator,
			edaName: comp.name || comp.manufacturerPart || cls.type,
			litzId,
			litzType: cls.type,
			kind: cls.kind,
		});

		for (const pin of comp.pins) {
			if (!pin.net)
				continue;
			const litzPin = normalizeLitzPin(cls.type, pin.number, pin.name);
			const endpoint = `${litzId}:${litzPin}`;
			const list = netEndpoints.get(pin.net) ?? [];
			if (!list.includes(endpoint))
				list.push(endpoint);
			netEndpoints.set(pin.net, list);

			if (cls.type === 'litz-led' && litzPin === 'A' && defaultProbes.length < 4) {
				defaultProbes.push({ name: comp.designator, point: endpoint });
			}
			else if (cls.kind === 'mcu' && /^GPI?O?\d+$/i.test(litzPin) && defaultProbes.length < 4) {
				defaultProbes.push({ name: `${comp.designator}.${litzPin}`, point: endpoint });
			}
		}
	}

	const connections: LitzConnection[] = [];
	for (const [netName, endpoints] of netEndpoints.entries()) {
		if (endpoints.length < 2)
			continue;
		const color = isGroundNet(netName) ? 'black' : 'green';
		const anchor = endpoints[0];
		for (let i = 1; i < endpoints.length; i++) {
			connections.push([anchor, endpoints[i], color, []]);
		}
	}

	const diagramJson = JSON.stringify(
		{
			version: 1,
			author: 'EasyEDA Pro',
			editor: 'litz',
			parts,
			connections,
		},
		null,
		2,
	);

	return {
		diagramJson,
		mapped,
		unmapped,
		boardIds,
		defaultProbes,
		analogRecommended,
	};
}
