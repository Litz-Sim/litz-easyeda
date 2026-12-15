import type { EdaComponentInfo, EdaSchematicSnapshot } from './schematic.ts';
/**
 * Hybrid & Agentic Auto-Mapper:
 *   Layer 1 (0ms deterministic rules): LCSC Part #, package-agnostic MCUs,
 *     passive shorthand + package/dielectric ESR/ESL, 2/4-pin crystal filtering,
 *     mainline audio/timing/sensor/display catalog.
 *   Layer 2 (cache + agentic pin regularization & vendor SPICE/fallback stubs).
 */
import type { SessionVendorTarget } from './spice.ts';
import { lookupPartCache } from './cache.ts';
import { createFallbackStubSpice } from './spice.ts';

export interface LitzPartSpec {
	type: string;
	id: string;
	top: number;
	left: number;
	attrs?: Record<string, string | number | boolean>;
}

export type LitzConnection = [string, string, string, string[]];

export interface PassiveElectricalMeta {
	packageCode?: string;
	dielectric?: string;
	esrOhms?: number;
	eslNh?: number;
	ratedPowerW?: number;
	ratedVoltageV?: number;
	numericValue?: number;
}

export interface MappedComponentSummary {
	primitiveId: string;
	designator: string;
	edaName: string;
	lcscPart?: string;
	footprint?: string;
	litzId: string;
	litzType: string;
	kind: 'mcu' | 'analog' | 'passive' | 'io';
	source: 'explicit' | 'cache' | 'lcsc' | 'rule';
	passiveMeta?: PassiveElectricalMeta;
	x?: number;
	y?: number;
}

export interface UnmappedComponentSummary {
	primitiveId: string;
	designator: string;
	name: string;
	lcscPart: string;
	manufacturerPart: string;
	footprint: string;
	value: string;
	pins: Array<{ number: string; name: string; net: string }>;
}

export interface LitzMappingResult {
	diagramJson: string;
	mapped: MappedComponentSummary[];
	unmapped: UnmappedComponentSummary[];
	boardIds: string[];
	defaultProbes: Array<{ name: string; point: string }>;
	analogRecommended: boolean;
	vendorTargets: SessionVendorTarget[];
	netEndpoints: Record<string, string[]>;
}

// Known LCSC Part # quick-lookup table (Layer 1 deterministic)
const LCSC_CATALOG: Record<string, { type: string; kind: 'mcu' | 'analog' | 'passive' | 'io'; attrs?: Record<string, string | number | boolean> }> = {
	C2824683: { type: 'board-esp32-c3-devkitm-1', kind: 'mcu' },
	C2913202: { type: 'board-esp32-s3-devkitc-1', kind: 'mcu' },
	C5293152: { type: 'board-esp32-c6-devkitm-1', kind: 'mcu' },
	C2040: { type: 'board-raspberry-pi-pico', kind: 'mcu' },
	C14877: { type: 'board-arduino-uno', kind: 'mcu' },
	C5275498: { type: 'board-ch32v003', kind: 'mcu' },
	C6186: { type: 'litz-voltage-regulator', kind: 'analog' },
	C46749: { type: 'litz-ne555', kind: 'analog' },
	C10588: { type: 'litz-lm386', kind: 'analog' },
	C7950: { type: 'litz-opamp', kind: 'analog' },
	C8545: { type: 'litz-nmos', kind: 'analog' },
	C20917: { type: 'litz-pmos', kind: 'analog' },
	C2286: { type: 'litz-led', kind: 'io', attrs: { color: 'red', vf: 1.8 } },
	C72043: { type: 'litz-led', kind: 'io', attrs: { color: 'green', vf: 2.2 } },
	C72041: { type: 'litz-led', kind: 'io', attrs: { color: 'blue', vf: 3.1 } },
	C81598: { type: 'litz-diode', kind: 'analog' },
};

const PACKAGE_POWER_W: Record<string, number> = {
	'0201': 0.05,
	'0402': 0.0625,
	'0603': 0.1,
	'0805': 0.125,
	'1206': 0.25,
	'1210': 0.5,
	'2512': 1.0,
};

const PACKAGE_ESL_NH: Record<string, number> = {
	'0201': 0.35,
	'0402': 0.5,
	'0603': 0.75,
	'0805': 1.0,
	'1206': 1.25,
};

const DIELECTRIC_ESR_OHM: Record<string, number> = {
	C0G: 0.015,
	NP0: 0.015,
	X7R: 0.05,
	X5R: 0.08,
	Y5V: 0.2,
};

/**
 * Parse passive shorthand like `4u7`, `100n`, `10k`, `4R7`, `0R`, `2M2`, `10kΩ`.
 * Returns normalized resistance in Ohms (as string) and numeric value.
 */
export function parseResistance(raw: string): { text: string; ohms: number } {
	const cleaned = raw.trim().replace(/Ω|OHMS?/gi, '').replace(/\s+/g, '');
	// European shorthand: 4R7, 4K7, 2M2, 0R
	const euroMatch = /^(\d+)([RKMG])(\d+)$/i.exec(cleaned);
	if (euroMatch) {
		const whole = Number.parseFloat(`${euroMatch[1]}.${euroMatch[3]}`);
		const unit = euroMatch[2].toUpperCase();
		const mult = unit === 'K' ? 1e3 : unit === 'M' ? 1e6 : unit === 'G' ? 1e9 : 1;
		const ohms = whole * mult;
		return { text: String(Number(ohms.toPrecision(6))), ohms };
	}
	if (/^0+(?:\.0+)?R?$/i.test(cleaned)) {
		return { text: '0.01', ohms: 0.01 };
	}
	const stdMatch = /^([\d.]+)\s*([RKMG])?$/i.exec(cleaned);
	if (!stdMatch)
		return { text: '1000', ohms: 1000 };
	const num = Number.parseFloat(stdMatch[1]);
	if (!Number.isFinite(num))
		return { text: '1000', ohms: 1000 };
	const unit = (stdMatch[2] ?? '').toUpperCase();
	const mult = unit === 'K' ? 1e3 : unit === 'M' ? 1e6 : unit === 'G' ? 1e9 : 1;
	const ohms = Math.max(0.01, num * mult);
	return { text: String(Number(ohms.toPrecision(6))), ohms };
}

export function parseCapacitance(raw: string): { text: string; farads: number } {
	const cleaned = raw.trim().replace(/F/gi, '').replace(/\s+/g, '');
	const euroMatch = /^(\d+)([UNPM])(\d+)$/i.exec(cleaned);
	if (euroMatch) {
		const num = Number.parseFloat(`${euroMatch[1]}.${euroMatch[3]}`);
		const unit = euroMatch[2].toLowerCase();
		const mult = unit === 'p' ? 1e-12 : unit === 'n' ? 1e-9 : unit === 'u' ? 1e-6 : 1e-3;
		return { text: `${num}${unit}`, farads: num * mult };
	}
	const stdMatch = /^([\d.]+)\s*([UNPM])?$/i.exec(cleaned);
	if (!stdMatch)
		return { text: '100n', farads: 1e-7 };
	const num = Number.parseFloat(stdMatch[1]);
	const unit = (stdMatch[2] ?? '').toLowerCase();
	const mult = unit === 'p' ? 1e-12 : unit === 'n' ? 1e-9 : unit === 'u' ? 1e-6 : unit === 'm' ? 1e-3 : 1;
	return { text: `${stdMatch[1]}${unit}`, farads: Number.isFinite(num) ? num * mult : 1e-7 };
}

export function parseCrystalFrequencyHz(raw: string): number {
	const s = raw.trim().toUpperCase();
	const match = /([\d.]+)\s*(MHZ|KHZ|HZ|M|K)?/i.exec(s);
	if (!match)
		return 16_000_000;
	const num = Number.parseFloat(match[1]);
	if (!Number.isFinite(num) || num <= 0)
		return 16_000_000;
	const unit = (match[2] ?? '').toUpperCase();
	if (unit === 'MHZ' || unit === 'M')
		return Math.round(num * 1e6);
	if (unit === 'KHZ' || unit === 'K')
		return Math.round(num * 1e3);
	return Math.round(num);
}

function extractPassiveMeta(comp: EdaComponentInfo, numericValue: number): PassiveElectricalMeta {
	const hay = `${comp.footprint} ${comp.name} ${comp.manufacturerPart} ${comp.value}`.toUpperCase();
	const pkgMatch = /\b(0201|0402|0603|0805|1206|1210|2512)\b/.exec(hay);
	const packageCode = pkgMatch?.[1];
	const dielMatch = /\b(C0G|NP0|X7R|X5R|Y5V)\b/.exec(hay);
	const dielectric = dielMatch?.[1];
	const voltMatch = /(\d+(?:\.\d+)?)\s*V\b/.exec(hay);
	const ratedVoltageV = voltMatch ? Number.parseFloat(voltMatch[1]) : undefined;

	return {
		...(packageCode ? { packageCode } : {}),
		...(dielectric ? { dielectric } : {}),
		...(dielectric && DIELECTRIC_ESR_OHM[dielectric] ? { esrOhms: DIELECTRIC_ESR_OHM[dielectric] } : {}),
		...(packageCode && PACKAGE_ESL_NH[packageCode] ? { eslNh: PACKAGE_ESL_NH[packageCode] } : {}),
		...(packageCode && PACKAGE_POWER_W[packageCode] ? { ratedPowerW: PACKAGE_POWER_W[packageCode] } : {}),
		...(ratedVoltageV ? { ratedVoltageV } : {}),
		numericValue,
	};
}

interface ClassificationResult {
	type: string;
	kind: 'mcu' | 'analog' | 'passive' | 'io';
	source: 'explicit' | 'cache' | 'lcsc' | 'rule';
	attrs?: Record<string, string | number | boolean>;
	pinMap?: Record<string, string>;
	passiveMeta?: PassiveElectricalMeta;
	vendorTarget?: SessionVendorTarget;
}

function classifyComponent(comp: EdaComponentInfo, litzId: string): ClassificationResult | null {
	if (comp.litzPart) {
		const explicit = comp.litzPart.trim();
		const kind: 'mcu' | 'analog' | 'passive' | 'io' = explicit.startsWith('board-')
			? 'mcu'
			: explicit === 'litz-resistor'
				? 'passive'
				: explicit === 'litz-led' || explicit === 'litz-pushbutton' || explicit === 'litz-ssd1306' || explicit === 'litz-ws2812b'
					? 'io'
					: 'analog';
		const attrs: Record<string, string | number | boolean> = {};
		let passiveMeta: PassiveElectricalMeta | undefined;
		if (explicit === 'litz-resistor') {
			const parsed = parseResistance(comp.value || comp.name);
			attrs.value = parsed.text;
			passiveMeta = extractPassiveMeta(comp, parsed.ohms);
		}
		else if (explicit === 'litz-capacitor') {
			const parsed = parseCapacitance(comp.value || comp.name);
			attrs.value = parsed.text;
			passiveMeta = extractPassiveMeta(comp, parsed.farads);
		}
		else if (explicit === 'litz-battery') {
			const v = Number.parseFloat(comp.value);
			attrs.voltage = Number.isFinite(v) && v > 0 ? v : 3.7;
		}
		return {
			type: explicit,
			kind,
			source: 'explicit',
			...(Object.keys(attrs).length ? { attrs } : {}),
			...(passiveMeta ? { passiveMeta } : {}),
		};
	}

	// Layer 2 local self-evolving cache (LCSC Part # / Manufacturer Part)
	const cached = lookupPartCache([comp.lcscPart, comp.manufacturerPart, comp.name]);
	if (cached) {
		let vendorTarget: SessionVendorTarget | undefined;
		if (cached.vendorSpice) {
			vendorTarget = { litzId, binding: cached.vendorSpice };
		}
		else if (cached.fallback) {
			const pinIds = comp.pins.map(p => p.name || p.number).filter(Boolean);
			vendorTarget = {
				litzId,
				binding: createFallbackStubSpice(cached.fallback, pinIds, `STUB_${litzId}`),
			};
		}
		return {
			type: cached.litzType,
			kind: cached.kind,
			source: 'cache',
			...(cached.attrs ? { attrs: { ...cached.attrs } } : {}),
			...(cached.pinMap ? { pinMap: cached.pinMap } : {}),
			...(vendorTarget ? { vendorTarget } : {}),
		};
	}

	// Layer 1 LCSC Part # deterministic match
	if (comp.lcscPart && LCSC_CATALOG[comp.lcscPart]) {
		const hit = LCSC_CATALOG[comp.lcscPart];
		return {
			type: hit.type,
			kind: hit.kind,
			source: 'lcsc',
			...(hit.attrs ? { attrs: { ...hit.attrs } } : {}),
		};
	}

	const hay = `${comp.name} ${comp.manufacturerPart} ${comp.value} ${comp.designator}`.toUpperCase();

	// Package-agnostic MCUs & Development Boards
	if (hay.includes('ESP32-C3') || hay.includes('ESP32C3'))
		return { type: 'board-esp32-c3-devkitm-1', kind: 'mcu', source: 'rule' };
	if (hay.includes('ESP32-C6') || hay.includes('ESP32C6'))
		return { type: 'board-esp32-c6-devkitm-1', kind: 'mcu', source: 'rule' };
	if (hay.includes('ESP32-S3') || hay.includes('ESP32S3'))
		return { type: 'board-esp32-s3-devkitc-1', kind: 'mcu', source: 'rule' };
	if (hay.includes('ESP32-P4') || hay.includes('ESP32P4'))
		return { type: 'board-esp32-p4', kind: 'mcu', source: 'rule' };
	if (hay.includes('RP2350'))
		return { type: 'board-raspberry-pi-pico-2', kind: 'mcu', source: 'rule' };
	if (hay.includes('RP2040') || hay.includes('PICO'))
		return { type: 'board-raspberry-pi-pico', kind: 'mcu', source: 'rule' };
	if (hay.includes('CH32V003'))
		return { type: 'board-ch32v003', kind: 'mcu', source: 'rule' };
	if (hay.includes('ATMEGA2560') || hay.includes('ARDUINO MEGA'))
		return { type: 'board-arduino-mega', kind: 'mcu', source: 'rule' };
	if (hay.includes('ATMEGA32U4') || hay.includes('LEONARDO'))
		return { type: 'board-arduino-leonardo', kind: 'mcu', source: 'rule' };
	if (hay.includes('ATMEGA328') || hay.includes('ARDUINO UNO'))
		return { type: 'board-arduino-uno', kind: 'mcu', source: 'rule' };
	if (hay.includes('ATTINY85'))
		return { type: 'board-attiny85', kind: 'mcu', source: 'rule' };
	if (hay.includes('STC89C52') || hay.includes('8051'))
		return { type: 'board-stc89c52', kind: 'mcu', source: 'rule' };
	if (hay.includes('ESP32'))
		return { type: 'board-esp32-c3-devkitm-1', kind: 'mcu', source: 'rule' };

	// Audio & Timing Chips (synced with Litz mainline)
	if (hay.includes('SN76489'))
		return { type: 'litz-sn76489', kind: 'analog', source: 'rule' };
	if (hay.includes('YM2612'))
		return { type: 'litz-ym2612', kind: 'analog', source: 'rule' };
	if (hay.includes('AY-3-8910') || hay.includes('AY38910'))
		return { type: 'litz-ay38910', kind: 'analog', source: 'rule' };
	if (hay.includes('MOS6581') || hay.includes('6581'))
		return { type: 'litz-sid6581', kind: 'analog', source: 'rule' };
	if (hay.includes('PT2399'))
		return { type: 'litz-pt2399', kind: 'analog', source: 'rule' };
	if (hay.includes('NE555') || hay.includes('555'))
		return { type: 'litz-ne555', kind: 'analog', source: 'rule' };
	if (hay.includes('LM386'))
		return { type: 'litz-lm386', kind: 'analog', source: 'rule' };

	// Crystal Oscillators (2-pin vs 4-pin SMD)
	if (/^(?:Y|X|XTAL)\d*/i.test(comp.designator) || hay.includes('CRYSTAL') || hay.includes('XTAL') || hay.includes('OSC')) {
		const hz = parseCrystalFrequencyHz(comp.value || comp.name || comp.manufacturerPart);
		return {
			type: 'litz-crystal',
			kind: 'analog',
			source: 'rule',
			attrs: { frequency: `${hz}Hz` },
		};
	}

	// Analog & Active semiconductors
	if (hay.includes('BATTERY') || hay.includes('18650') || hay.includes('LI-ION') || /^BT\d*|^BAT\d*/i.test(comp.designator)) {
		const v = Number.parseFloat(comp.value);
		return { type: 'litz-battery', kind: 'analog', source: 'rule', attrs: { voltage: Number.isFinite(v) && v > 0 ? v : 3.7 } };
	}
	if (hay.includes('LM358'))
		return { type: 'litz-lm358', kind: 'analog', source: 'rule' };
	if (hay.includes('TL072') || hay.includes('OPAMP') || hay.includes('OPA'))
		return { type: 'litz-opamp', kind: 'analog', source: 'rule' };
	if (hay.includes('AMS1117-3.3') || hay.includes('AMS1117-3V3') || hay.includes('AMS1117') || hay.includes('ME6210A33'))
		return { type: 'litz-ams1117-3v3', kind: 'analog', source: 'rule' };
	if (hay.includes('7805'))
		return { type: 'litz-7805', kind: 'analog', source: 'rule' };
	if (hay.includes('ME6211') || hay.includes('XC6206') || hay.includes('LM317') || hay.includes('LDO'))
		return { type: 'litz-voltage-regulator', kind: 'analog', source: 'rule' };
	if (hay.includes('PMOS') || hay.includes('AO3401') || hay.includes('CJ3401') || hay.includes('SI2301'))
		return { type: 'litz-pmos', kind: 'analog', source: 'rule' };
	if (hay.includes('MOSFET') || hay.includes('NMOS') || hay.includes('IRF') || hay.includes('2N7002'))
		return { type: 'litz-nmos', kind: 'analog', source: 'rule' };
	if (hay.includes('2N3904') || hay.includes('NPN') || hay.includes('2N2222') || hay.includes('S8050') || hay.includes('BC547'))
		return { type: 'litz-bjt-2n3904', kind: 'analog', source: 'rule' };
	if (hay.includes('2N3906') || hay.includes('PNP') || hay.includes('S8550'))
		return { type: 'litz-bjt-2n3906', kind: 'analog', source: 'rule' };

	// Displays & Peripherals
	if (hay.includes('WS2812') || hay.includes('NEOPIXEL'))
		return { type: 'litz-neopixel', kind: 'io', source: 'rule' };
	if (hay.includes('SH1106'))
		return { type: 'litz-sh1106', kind: 'io', source: 'rule' };
	if (hay.includes('SSD1306') || hay.includes('OLED'))
		return { type: 'litz-ssd1306', kind: 'io', source: 'rule' };
	if (hay.includes('ST7789'))
		return { type: 'litz-st7789', kind: 'io', source: 'rule' };
	if (hay.includes('ILI9341'))
		return { type: 'litz-ili9341', kind: 'io', source: 'rule' };
	if (hay.includes('74HC164'))
		return { type: 'litz-74hc164', kind: 'io', source: 'rule' };
	if (hay.includes('74HC595'))
		return { type: 'litz-74hc595', kind: 'io', source: 'rule' };
	if (hay.includes('74HC74'))
		return { type: 'litz-74hc74', kind: 'io', source: 'rule' };
	if (hay.includes('74HC245'))
		return { type: 'litz-74hc245', kind: 'io', source: 'rule' };
	if (hay.includes('BMP280'))
		return { type: 'litz-bmp280', kind: 'io', source: 'rule' };
	if (hay.includes('MPU6050'))
		return { type: 'litz-mpu6050', kind: 'io', source: 'rule' };
	if (hay.includes('INA219'))
		return { type: 'litz-ina219', kind: 'analog', source: 'rule' };
	if (hay.includes('DHT22'))
		return { type: 'litz-dht22', kind: 'io', source: 'rule' };

	// Discrete & Passives
	if (hay.includes('LED') || /^LED\d*/i.test(comp.designator)) {
		const color = hay.includes('GREEN')
			? 'green'
			: hay.includes('BLUE')
				? 'blue'
				: hay.includes('YELLOW')
					? 'yellow'
					: 'red';
		const vf = color === 'green' ? 2.2 : color === 'blue' ? 3.1 : color === 'yellow' ? 2.0 : 1.8;
		return { type: 'litz-led', kind: 'io', source: 'rule', attrs: { color, vf } };
	}
	if (hay.includes('POT') || /^RV\d*/i.test(comp.designator))
		return { type: 'litz-potentiometer', kind: 'analog', source: 'rule', attrs: { value: '10000' } };
	if (hay.includes('SW') || hay.includes('BUTTON') || hay.includes('KEY') || /^SW\d*|^K\d*/i.test(comp.designator))
		return { type: 'litz-pushbutton', kind: 'io', source: 'rule', attrs: { color: 'blue' } };
	if (/^R\d+/i.test(comp.designator) || hay.includes('RES')) {
		const parsed = parseResistance(comp.value || comp.name);
		return {
			type: 'litz-resistor',
			kind: 'passive',
			source: 'rule',
			attrs: { value: parsed.text },
			passiveMeta: extractPassiveMeta(comp, parsed.ohms),
		};
	}
	if (/^C\d+/i.test(comp.designator) || hay.includes('CAP')) {
		const parsed = parseCapacitance(comp.value || comp.name);
		return {
			type: 'litz-capacitor',
			kind: 'analog',
			source: 'rule',
			attrs: { value: parsed.text },
			passiveMeta: extractPassiveMeta(comp, parsed.farads),
		};
	}
	if (/^F\d+/i.test(comp.designator) || hay.includes('FUSE') || hay.includes('PPTC'))
		return { type: 'litz-fuse', kind: 'analog', source: 'rule', attrs: { rating: comp.value?.trim() || '500mA' } };
	if (/^T\d+/i.test(comp.designator) || hay.includes('TRANSFORMER') || hay.includes('XFMR'))
		return { type: 'litz-transformer', kind: 'analog', source: 'rule', attrs: { ratio: 1.0 } };
	if (hay.includes('BRIDGE') || hay.includes('MB6S') || hay.includes('MB10F') || hay.includes('DB107') || hay.includes('KBP'))
		return { type: 'litz-bridge-rectifier', kind: 'analog', source: 'rule' };
	if (hay.includes('TVS') || hay.includes('SMBJ') || hay.includes('SMAJ') || hay.includes('PESD'))
		return { type: 'litz-tvs', kind: 'analog', source: 'rule' };
	if (hay.includes('1N5819'))
		return { type: 'litz-schottky-1n5819', kind: 'analog', source: 'rule' };
	if (hay.includes('SS34'))
		return { type: 'litz-schottky-ss34', kind: 'analog', source: 'rule' };
	if (/^L\d+/i.test(comp.designator) || hay.includes('IND'))
		return { type: 'litz-inductor', kind: 'analog', source: 'rule', attrs: { value: '100u' } };
	if (/^D\d+/i.test(comp.designator) || hay.includes('DIODE') || hay.includes('1N4148'))
		return { type: 'litz-diode', kind: 'analog', source: 'rule' };

	return null;
}

const CRYSTAL_CASE_PIN_RE = /^(?:GND|CASE|SHIELD|NC|PAD|MOUNT)$/i;

/**
 * Normalize EasyEDA Pro pin names/numbers to Litz pin names.
 * Returns `null` when a pin should be stripped (e.g., GND/CASE pins on 4-pin SMD crystals).
 */
export function normalizeLitzPin(
	type: string,
	pinNumber: string,
	pinName: string,
	customPinMap?: Record<string, string>,
): string | null {
	const nameUpper = pinName.trim().toUpperCase();
	const numTrim = pinNumber.trim();

	if (customPinMap) {
		if (customPinMap[numTrim])
			return customPinMap[numTrim];
		if (customPinMap[pinName.trim()])
			return customPinMap[pinName.trim()];
	}

	if (type === 'litz-crystal') {
		if (CRYSTAL_CASE_PIN_RE.test(nameUpper))
			return null;
		if (nameUpper === 'X1' || nameUpper === 'OSC1' || nameUpper === 'XI' || nameUpper === 'IN' || numTrim === '1')
			return '1';
		if (nameUpper === 'X2' || nameUpper === 'OSC2' || nameUpper === 'XO' || nameUpper === 'OUT' || numTrim === '3' || numTrim === '2')
			return '2';
		return null;
	}

	if (type.startsWith('board-')) {
		if (nameUpper === 'GND' || nameUpper === 'VSS' || nameUpper === 'EP' || nameUpper === 'EPAD')
			return 'GND';
		if (nameUpper === '3V3' || nameUpper === '3.3V' || nameUpper === 'VCC3V3' || nameUpper === 'VDD3V3' || nameUpper === 'VDD3P3' || nameUpper === 'VDD3P3_RTC' || nameUpper === 'VDD3P3_CPU' || nameUpper === 'VDDA' || (type.includes('ch32v003') && nameUpper === 'VDD'))
			return '3V3';
		if (nameUpper === '5V' || nameUpper === 'VBUS' || nameUpper === 'VIN')
			return '5V';
		if (type.includes('ch32v003')) {
			const head = nameUpper.split('/')[0] ?? '';
			if (/^P[ACD]\d+$/.test(head))
				return head;
		}
		if (type.includes('esp32-s3')) {
			const s3Alias: Record<string, string | null> = {
				EN: null,
				CHIP_EN: null,
				CHIP_PU: null,
				RXD0: 'GPIO44',
				TXD0: 'GPIO43',
			};
			if (nameUpper in s3Alias)
				return s3Alias[nameUpper];
		}
		if (type.includes('esp32-c3')) {
			const c3Alias: Record<string, string | null> = {
				XTAL_32K_P: 'GPIO0',
				XTAL_32K_N: 'GPIO1',
				MTMS: 'GPIO4',
				MTDI: 'GPIO5',
				MTCK: 'GPIO6',
				MTDO: 'GPIO7',
				U0RXD: 'GPIO20',
				U0TXD: 'GPIO21',
				CHIP_EN: null,
				LNA_IN: null,
				XTAL_N: null,
				XTAL_P: null,
				SPIQ: null,
				SPICLK: null,
				SPID: null,
				SPIHD: null,
				SPIWP: null,
				SPICS0: null,
				VDD_SPI: null,
			};
			if (nameUpper in c3Alias)
				return c3Alias[nameUpper];
		}
		const gpioMatch = /^(?:GP)?IO(\d+)$/.exec(nameUpper);
		if (gpioMatch)
			return type.includes('pico') ? `GP${gpioMatch[1]}` : `GPIO${gpioMatch[1]}`;
		if (/^GP\d+$/.test(nameUpper))
			return nameUpper;
		if (/^D\d+$/.test(nameUpper) || /^A\d+$/.test(nameUpper))
			return nameUpper;
		if (nameUpper === 'TX' || nameUpper === 'TXD' || nameUpper === 'U0TXD')
			return 'TX';
		if (nameUpper === 'RX' || nameUpper === 'RXD' || nameUpper === 'U0RXD')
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
		return nameUpper || numTrim;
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
		return nameUpper || numTrim;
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

	if (type === 'litz-resistor' || type === 'litz-capacitor' || type === 'litz-inductor' || type === 'litz-fuse') {
		return numTrim === '2' ? '2' : '1';
	}

	if (type === 'litz-diode' || type === 'litz-schottky-1n5819' || type === 'litz-schottky-ss34' || type === 'litz-tvs') {
		if (nameUpper === '-' || nameUpper === 'K' || nameUpper === 'C' || nameUpper === 'CATHODE')
			return 'C';
		if (nameUpper === '+' || nameUpper === 'A' || nameUpper === 'ANODE')
			return 'A';
		return numTrim === '2' ? 'C' : 'A';
	}

	if (type === 'litz-ina219') {
		if (nameUpper === 'VS' || nameUpper === 'VCC' || nameUpper === 'VDD')
			return 'VCC';
		if (nameUpper === 'GND' || nameUpper === 'VSS')
			return 'GND';
		if (nameUpper === 'SDA')
			return 'SDA';
		if (nameUpper === 'SCL')
			return 'SCL';
		if (nameUpper === 'VIN+' || nameUpper === 'IN+')
			return 'VIN+';
		if (nameUpper === 'VIN-' || nameUpper === 'IN-')
			return 'VIN-';
		if (nameUpper === 'A0' || nameUpper === 'A1' || nameUpper === 'VBUS')
			return null;
		return pinName.trim() || numTrim;
	}

	if (type === 'litz-neopixel') {
		if (nameUpper === 'GND' || nameUpper === 'VSS')
			return 'VSS';
		if (nameUpper === 'VDD' || nameUpper === 'VCC')
			return 'VDD';
		if (nameUpper === 'DOU' || nameUpper === 'DOUT')
			return 'DOUT';
		if (nameUpper === 'DIN' || nameUpper === 'DI')
			return 'DIN';
		return pinName.trim() || numTrim;
	}

	if (type === 'litz-7805' || type === 'litz-ams1117-3v3') {
		if (nameUpper.includes('GND') || nameUpper.includes('VSS') || nameUpper.includes('ADJ'))
			return 'GND';
		if (nameUpper === 'OUT' || nameUpper === 'VOUT' || nameUpper === 'VO' || nameUpper.includes('OUT'))
			return 'VO';
		if (nameUpper === 'IN' || nameUpper === 'VIN' || nameUpper === 'VI' || nameUpper.includes('IN'))
			return 'VI';
		if (numTrim === '1')
			return 'VI';
		if (numTrim === '3')
			return 'VO';
		if (numTrim === '2')
			return 'GND';
		return pinName.trim() || numTrim;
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
	const vendorTargets: SessionVendorTarget[] = [];
	let analogRecommended = false;

	const netEndpoints = new Map<string, string[]>();
	const usedIds = new Set<string>();

	let col = 0;
	for (const comp of snapshot.components) {
		let litzId = comp.designator.replace(/[^\w-]/g, '_');
		if (!litzId || usedIds.has(litzId)) {
			litzId = `${litzId || 'part'}_${parts.length + 1}`;
		}

		const cls = classifyComponent(comp, litzId);
		if (!cls) {
			unmapped.push({
				primitiveId: comp.primitiveId,
				designator: comp.designator,
				name: comp.name || comp.manufacturerPart || 'Unknown',
				lcscPart: comp.lcscPart ?? '',
				manufacturerPart: comp.manufacturerPart,
				footprint: comp.footprint ?? '',
				value: comp.value,
				pins: comp.pins.map(p => ({ number: p.number, name: p.name, net: p.net })),
			});
			continue;
		}

		usedIds.add(litzId);
		if (cls.kind === 'mcu')
			boardIds.push(litzId);
		if (cls.kind === 'analog')
			analogRecommended = true;
		if (cls.vendorTarget)
			vendorTargets.push(cls.vendorTarget);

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
			...(comp.lcscPart ? { lcscPart: comp.lcscPart } : {}),
			...(comp.footprint ? { footprint: comp.footprint } : {}),
			litzId,
			litzType: cls.type,
			kind: cls.kind,
			source: cls.source,
			...(cls.passiveMeta ? { passiveMeta: cls.passiveMeta } : {}),
			...(typeof comp.x === 'number' ? { x: comp.x } : {}),
			...(typeof comp.y === 'number' ? { y: comp.y } : {}),
		});

		for (const pin of comp.pins) {
			if (!pin.net)
				continue;
			const litzPin = normalizeLitzPin(cls.type, pin.number, pin.name, cls.pinMap);
			if (!litzPin)
				continue;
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

	const boardIdSet = new Set(boardIds);
	const regulatorTypes = new Set(['litz-ams1117-3v3', 'litz-7805', 'litz-voltage-regulator']);
	const regulatorIds = new Set(mapped.filter(m => regulatorTypes.has(m.litzType)).map(m => m.litzId));

	const connections: LitzConnection[] = [];
	const netEndpointsObj: Record<string, string[]> = {};
	for (const [netName, rawEndpoints] of netEndpoints.entries()) {
		const hasExternalRegOut = rawEndpoints.some((ep) => {
			const [id, pin] = ep.split(':');
			return regulatorIds.has(id) && (pin === 'VO' || pin === 'OUT');
		});
		const endpoints = hasExternalRegOut
			? rawEndpoints.filter((ep) => {
					const [id, pin] = ep.split(':');
					return !(boardIdSet.has(id) && pin === '3V3');
				})
			: rawEndpoints;
		netEndpointsObj[netName] = [...endpoints];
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
		vendorTargets,
		netEndpoints: netEndpointsObj,
	};
}

export function buildUnmappedInspectionPayload(
	snapshot: EdaSchematicSnapshot,
	mapping: LitzMappingResult,
): {
	totalComponents: number;
	mappedCount: number;
	unmappedCount: number;
	unmapped: UnmappedComponentSummary[];
} {
	return {
		totalComponents: snapshot.components.length,
		mappedCount: mapping.mapped.length,
		unmappedCount: mapping.unmapped.length,
		unmapped: mapping.unmapped,
	};
}
