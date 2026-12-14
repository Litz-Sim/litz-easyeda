/**
 * Litz built-in catalog metadata, intelligent pin-map suggestion, EasyEDA
 * `lib_Device` LCSC enrichment, and Litz Hub community package discovery.
 */
import type { EdaComponentInfo } from './schematic.ts';

export interface CatalogPartEntry {
	type: string;
	name: string;
	kind: 'mcu' | 'analog' | 'passive' | 'io';
	pins: string[];
	description: string;
}

export const LITZ_BUILTIN_CATALOG: CatalogPartEntry[] = [
	{ type: 'board-esp32-c3-devkitm-1', name: 'ESP32-C3 DevKitM-1', kind: 'mcu', pins: ['3V3', 'GND', '5V', 'TX', 'RX', 'GPIO0', 'GPIO1', 'GPIO2', 'GPIO3', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO8', 'GPIO9', 'GPIO10'], description: 'RISC-V Wi-Fi/BLE MCU 开发板' },
	{ type: 'board-esp32-s3-devkitc-1', name: 'ESP32-S3 DevKitC-1', kind: 'mcu', pins: ['3V3', 'GND', '5V', 'TX', 'RX', 'GPIO1', 'GPIO2', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO8', 'GPIO15', 'GPIO16', 'GPIO48'], description: '双核 Xtensa LX7 AI/屏显开发板' },
	{ type: 'board-esp32-c6-devkitm-1', name: 'ESP32-C6 DevKitM-1', kind: 'mcu', pins: ['3V3', 'GND', '5V', 'TX', 'RX', 'GPIO0', 'GPIO1', 'GPIO2', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO8'], description: 'RISC-V Wi-Fi 6 / Zigbee / Thread MCU' },
	{ type: 'board-raspberry-pi-pico', name: 'Raspberry Pi Pico (RP2040)', kind: 'mcu', pins: ['3V3', 'GND', 'VBUS', 'VSYS', 'GP0', 'GP1', 'GP2', 'GP3', 'GP4', 'GP5', 'GP25', 'GP26', 'GP27', 'GP28'], description: '双核 Cortex-M0+ + PIO' },
	{ type: 'board-raspberry-pi-pico-2', name: 'Raspberry Pi Pico 2 (RP2350)', kind: 'mcu', pins: ['3V3', 'GND', 'VBUS', 'VSYS', 'GP0', 'GP1', 'GP2', 'GP3', 'GP4', 'GP5', 'GP25'], description: 'Cortex-M33 / Hazard3 双架构' },
	{ type: 'board-arduino-uno', name: 'Arduino Uno (ATmega328P)', kind: 'mcu', pins: ['5V', '3V3', 'GND', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'], description: '8-bit AVR 经典开发板' },
	{ type: 'board-ch32v003', name: 'WCH CH32V003', kind: 'mcu', pins: ['VCC', 'GND', 'PA1', 'PA2', 'PC0', 'PC1', 'PC2', 'PC3', 'PC4', 'PC5', 'PC6', 'PC7', 'PD0', 'PD1', 'PD2', 'PD3', 'PD4', 'PD5', 'PD6', 'PD7'], description: '超低成本 RISC-V MCU' },
	{ type: 'board-stc89c52', name: 'STC89C52 (8051)', kind: 'mcu', pins: ['VCC', 'GND', 'P0.0', 'P1.0', 'P2.0', 'P3.0', 'P3.1'], description: '经典 8051 单片机' },
	{ type: 'litz-resistor', name: '电阻 (Resistor)', kind: 'passive', pins: ['1', '2'], description: '无源电阻器' },
	{ type: 'litz-capacitor', name: '电容 (Capacitor)', kind: 'analog', pins: ['1', '2'], description: '无源电容器（支持 ESR/ESL）' },
	{ type: 'litz-inductor', name: '电感 (Inductor)', kind: 'analog', pins: ['1', '2'], description: '无源电感器' },
	{ type: 'litz-diode', name: '二极管 (Diode)', kind: 'analog', pins: ['A', 'C'], description: '开关/肖特基/整流二极管' },
	{ type: 'litz-schottky-1n5819', name: '1N5819 肖特基二极管', kind: 'analog', pins: ['A', 'C'], description: '1A 40V 低压降肖特基二极管' },
	{ type: 'litz-schottky-ss34', name: 'SS34 肖特基二极管', kind: 'analog', pins: ['A', 'C'], description: '3A 40V 贴片肖特基二极管' },
	{ type: 'litz-tvs', name: 'TVS 瞬态抑制二极管', kind: 'analog', pins: ['A', 'C'], description: '单向/双向 ESD 与浪涌钳位保护' },
	{ type: 'litz-bridge-rectifier', name: '整流桥 (Bridge Rectifier)', kind: 'analog', pins: ['AC1', 'AC2', '+', '-'], description: '全波四二极管整流桥' },
	{ type: 'litz-fuse', name: '保险丝 (Fuse)', kind: 'analog', pins: ['1', '2'], description: '过流自动熔断保护器件' },
	{ type: 'litz-transformer', name: '理想变压器 (Transformer)', kind: 'analog', pins: ['P1', 'P2', 'S1', 'S2'], description: '隔离变压器（支持变比设置）' },
	{ type: 'litz-led', name: '发光二极管 (LED)', kind: 'io', pins: ['A', 'C'], description: '可编程颜色与压降的 LED' },
	{ type: 'litz-pushbutton', name: '轻触按键 (Pushbutton)', kind: 'io', pins: ['1.l', '2.l'], description: '交互式按键开关' },
	{ type: 'litz-potentiometer', name: '电位器 (Potentiometer)', kind: 'analog', pins: ['VCC', 'SIG', 'GND'], description: '可调分压电位器' },
	{ type: 'litz-opamp', name: '运算放大器 (Op-Amp)', kind: 'analog', pins: ['IN+', 'IN-', 'OUT', 'V+', 'V-'], description: '通用运放（TL072 / OPA 等）' },
	{ type: 'litz-lm358', name: 'LM358 双运放', kind: 'analog', pins: ['VOUTA', 'VINA-', 'VINA+', 'VSS', 'VINB+', 'VINB-', 'VOUTB', 'VDD'], description: '经典双路运算放大器' },
	{ type: 'litz-voltage-regulator', name: '线性稳压器 (LDO)', kind: 'analog', pins: ['IN', 'GND', 'OUT'], description: '通用 LDO 稳压芯片（ME6211 / LM317）' },
	{ type: 'litz-7805', name: '7805 线性稳压器', kind: 'analog', pins: ['VI', 'GND', 'VO'], description: '5V 固定正压线性稳压器' },
	{ type: 'litz-ams1117-3v3', name: 'AMS1117-3.3 LDO', kind: 'analog', pins: ['VI', 'GND', 'VO'], description: '3.3V 低压差线性稳压器' },
	{ type: 'litz-nmos', name: 'N-MOSFET', kind: 'analog', pins: ['G', 'D', 'S'], description: 'N 沟道增强型 MOSFET' },
	{ type: 'litz-pmos', name: 'P-MOSFET', kind: 'analog', pins: ['G', 'D', 'S'], description: 'P 沟道增强型 MOSFET' },
	{ type: 'litz-npn', name: 'NPN 三极管', kind: 'analog', pins: ['B', 'C', 'E'], description: 'NPN 双极型晶体管' },
	{ type: 'litz-pnp', name: 'PNP 三极管', kind: 'analog', pins: ['B', 'C', 'E'], description: 'PNP 双极型晶体管' },
	{ type: 'litz-bjt-2n3904', name: '2N3904 NPN 三极管', kind: 'analog', pins: ['C', 'B', 'E'], description: '通用小信号 NPN 三极管' },
	{ type: 'litz-bjt-2n3906', name: '2N3906 PNP 三极管', kind: 'analog', pins: ['C', 'B', 'E'], description: '通用小信号 PNP 三极管' },
	{ type: 'litz-ne555', name: 'NE555 定时器', kind: 'analog', pins: ['GND', 'TRIG', 'OUT', 'RESET', 'CTRL', 'THRES', 'DISCH', 'VCC'], description: '经典 555 时基芯片' },
	{ type: 'litz-lm386', name: 'LM386 音频功放', kind: 'analog', pins: ['GAIN1', 'IN-', 'IN+', 'GND', 'OUT', 'VS', 'BYPASS', 'GAIN8'], description: '低电压音频功率放大器' },
	{ type: 'litz-crystal', name: '晶振 (Crystal)', kind: 'analog', pins: ['1', '2'], description: '2 脚或 4 脚无源晶振' },
	{ type: 'litz-battery', name: '电池 / 直流电源', kind: 'analog', pins: ['+', '-'], description: '恒压直流供电电池' },
	{ type: 'litz-ssd1306', name: 'SSD1306 OLED (128x64)', kind: 'io', pins: ['VCC', 'GND', 'SCL', 'SDA'], description: 'I2C OLED 显示屏' },
	{ type: 'litz-sh1106', name: 'SH1106 OLED (128x64)', kind: 'io', pins: ['VCC', 'GND', 'SCL', 'SDA'], description: 'I2C OLED 显示屏' },
	{ type: 'litz-st7789', name: 'ST7789 TFT LCD', kind: 'io', pins: ['VCC', 'GND', 'SCL', 'SDA', 'RES', 'DC', 'CS', 'BLK'], description: 'SPI 彩色 TFT 屏幕' },
	{ type: 'litz-ili9341', name: 'ILI9341 TFT LCD', kind: 'io', pins: ['VCC', 'GND', 'SCK', 'MOSI', 'MISO', 'CS', 'DC', 'RST'], description: 'SPI 彩色触摸屏' },
	{ type: 'litz-ws2812b', name: 'WS2812B RGB LED', kind: 'io', pins: ['VCC', 'GND', 'DIN', 'DOUT'], description: '单总线可寻址 RGB 灯珠' },
	{ type: 'litz-dht22', name: 'DHT22 温湿度传感器', kind: 'io', pins: ['VCC', 'SDA', 'GND'], description: '单总线温湿度传感器' },
	{ type: 'litz-bmp280', name: 'BMP280 气压温度传感器', kind: 'io', pins: ['VCC', 'GND', 'SCL', 'SDA'], description: 'I2C/SPI 气压计' },
	{ type: 'litz-mpu6050', name: 'MPU6050 六轴 IMU', kind: 'io', pins: ['VCC', 'GND', 'SCL', 'SDA'], description: 'I2C 三轴加速度计+陀螺仪' },
	{ type: 'litz-ina219', name: 'INA219 电流功率计', kind: 'analog', pins: ['VCC', 'GND', 'SCL', 'SDA', 'VIN+', 'VIN-'], description: 'I2C 高侧电流/电压监测' },
	{ type: 'litz-74hc595', name: '74HC595 移位寄存器', kind: 'io', pins: ['VCC', 'GND', 'DS', 'SHCP', 'STCP', 'Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'], description: '串入并出 8 位移位寄存器' },
	{ type: 'litz-74hc74', name: '74HC74 双 D 触发器', kind: 'io', pins: ['1CLR', '1D', '1CLK', '1PRE', '1Q', '1QN', 'GND', '2QN', '2Q', '2PRE', '2CLK', '2D', '2CLR', 'VCC'], description: '带置位/清零的双上升沿 D 触发器' },
	{ type: 'litz-74hc245', name: '74HC245 8位总线收发器', kind: 'io', pins: ['DIR', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'GND', 'B7', 'B6', 'B5', 'B4', 'B3', 'B2', 'B1', 'B0', 'OE', 'VCC'], description: '三态双向 8 位总线收发器' },
	{ type: 'litz-pattern-generator', name: '码型发生器 (Pattern Generator)', kind: 'io', pins: ['OUT', 'GND'], description: '可编程数字/模拟比特流激励源' },
	{ type: 'litz-i2c-slave', name: '可编程 I2C 从机', kind: 'io', pins: ['VCC', 'GND', 'SDA', 'SCL'], description: '256 字节寄存器映射的可编程 I2C 从设备' },
	{ type: 'litz-spi-slave', name: '可编程 SPI 从机', kind: 'io', pins: ['VCC', 'GND', 'SCK', 'MISO', 'MOSI', 'CS'], description: '128 字节寄存器映射的可编程 SPI 从设备' },
	{ type: 'litz-custom', name: '自定义 SPICE 器件', kind: 'analog', pins: [], description: '通过 .SUBCKT 绑定的自定义模型' },
];

export function searchLitzCatalog(query: string): CatalogPartEntry[] {
	const q = query.trim().toLowerCase();
	if (!q)
		return LITZ_BUILTIN_CATALOG;
	return LITZ_BUILTIN_CATALOG.filter(entry =>
		entry.type.toLowerCase().includes(q)
		|| entry.name.toLowerCase().includes(q)
		|| entry.description.toLowerCase().includes(q)
		|| entry.kind.toLowerCase().includes(q),
	);
}

const PIN_SYNONYMS: Record<string, string[]> = {
	'VCC': ['VCC', 'VDD', 'V+', 'VS', 'VBUS', '5V', '3V3', '3.3V', 'VIN', 'PWR', 'AVCC', 'DVDD'],
	'V+': ['V+', 'VCC', 'VDD', 'VS', 'PWR'],
	'V-': ['V-', 'VEE', 'VSS', 'GND', 'AGND'],
	'GND': ['GND', 'VSS', 'AGND', 'DGND', 'PGND', 'V-', 'COM', '0'],
	'IN': ['IN', 'VIN', 'VI', 'INPUT'],
	'OUT': ['OUT', 'VOUT', 'VO', 'OUTPUT', 'Y'],
	'IN+': ['IN+', 'INP', '+IN', 'NONINV', 'VP', 'INA+'],
	'IN-': ['IN-', 'INN', '-IN', 'INV', 'VN', 'INA-'],
	'SDA': ['SDA', 'SDI', 'DATA', 'DIN', 'SI'],
	'SCL': ['SCL', 'SCK', 'CLK', 'SCLK'],
	'SCK': ['SCK', 'SCL', 'CLK', 'SCLK'],
	'MOSI': ['MOSI', 'SDI', 'SDA', 'DIN', 'DI', 'SI'],
	'MISO': ['MISO', 'SDO', 'DOUT', 'DO', 'SO'],
	'CS': ['CS', 'CSN', 'NSS', 'SS', 'CE'],
	'TX': ['TX', 'TXD', 'U0TXD', 'TXO'],
	'RX': ['RX', 'RXD', 'U0RXD', 'RXI'],
	'A': ['A', 'ANODE', '+'],
	'C': ['C', 'K', 'CATHODE', '-'],
	'+': ['+', 'POS', 'VCC', 'BAT+'],
	'-': ['-', 'NEG', 'GND', 'BAT-'],
	'G': ['G', 'GATE'],
	'D': ['D', 'DRAIN'],
	'S': ['S', 'SOURCE'],
	'B': ['B', 'BASE'],
	'E': ['E', 'EMITTER'],
	'SIG': ['SIG', 'WIPER', 'W', 'OUT', 'MID'],
};

/**
 * Suggest a schematic-pin -> Litz-pin map for a given catalog type or explicit target pin list.
 */
export function suggestPinMap(
	partTypeOrPins: string | string[],
	edaPins: Array<{ number: string; name: string }>,
): Record<string, string> {
	const targetPins = Array.isArray(partTypeOrPins)
		? partTypeOrPins
		: (LITZ_BUILTIN_CATALOG.find(c => c.type === partTypeOrPins)?.pins ?? []);

	const result: Record<string, string> = {};
	if (targetPins.length === 0 || edaPins.length === 0)
		return result;

	const usedTargets = new Set<string>();

	for (const pin of edaPins) {
		const num = pin.number.trim();
		const nameUpper = pin.name.trim().toUpperCase().replace(/\s+/g, '');
		const key = num || pin.name.trim();
		if (!key)
			continue;

		const exact = targetPins.find(tp => !usedTargets.has(tp) && (tp.toUpperCase() === nameUpper || tp === num));
		if (exact) {
			result[key] = exact;
			usedTargets.add(exact);
			continue;
		}

		let matched: string | undefined;
		// Exact synonym match first (prevents 'VSS' from matching 'VS' on V+)
		for (const tp of targetPins) {
			if (usedTargets.has(tp))
				continue;
			const synonyms = PIN_SYNONYMS[tp.toUpperCase()] ?? [tp.toUpperCase()];
			if (synonyms.includes(nameUpper)) {
				matched = tp;
				break;
			}
		}
		if (!matched) {
			for (const tp of targetPins) {
				if (usedTargets.has(tp))
					continue;
				const synonyms = PIN_SYNONYMS[tp.toUpperCase()] ?? [tp.toUpperCase()];
				if (synonyms.some(syn => syn.length >= 3 && nameUpper.includes(syn))) {
					matched = tp;
					break;
				}
			}
		}
		if (matched) {
			result[key] = matched;
			usedTargets.add(matched);
		}
	}

	return result;
}

/**
 * Enrich components missing footprint / manufacturerPart using EasyEDA Pro's
 * `eda.lib_Device.getByLcscIds(...)` when available.
 */
export async function enrichComponentsWithLcsc(components: EdaComponentInfo[]): Promise<number> {
	if (typeof eda === 'undefined' || !eda?.lib_Device?.getByLcscIds)
		return 0;

	const targets = components.filter(c => c.lcscPart && (!c.footprint || !c.manufacturerPart));
	if (targets.length === 0)
		return 0;

	const lcscIds = [...new Set(targets.map(c => c.lcscPart!).filter(Boolean))];
	let enriched = 0;

	try {
		const items = await eda.lib_Device.getByLcscIds(lcscIds).catch(() => []);
		if (!Array.isArray(items) || items.length === 0)
			return 0;

		const byLcsc = new Map<string, Record<string, unknown>>();
		for (const raw of items) {
			const item = raw as unknown as Record<string, unknown>;
			const sid = String(item.supplierId ?? item.lcscId ?? '').trim().toUpperCase();
			if (sid)
				byLcsc.set(sid, item);
		}

		for (const comp of targets) {
			const hit = byLcsc.get(comp.lcscPart!.toUpperCase());
			if (!hit)
				continue;
			if (!comp.manufacturerPart && typeof hit.mpn === 'string' && hit.mpn.trim()) {
				comp.manufacturerPart = hit.mpn.trim();
				enriched += 1;
			}
			else if (!comp.manufacturerPart && typeof hit.name === 'string' && hit.name.trim()) {
				comp.manufacturerPart = hit.name.trim();
				enriched += 1;
			}
			if (!comp.footprint && typeof hit.footprintName === 'string' && hit.footprintName.trim()) {
				comp.footprint = hit.footprintName.trim();
				enriched += 1;
			}
		}
	}
	catch {
		// Graceful no-op when offline or restricted
	}

	return enriched;
}

export interface HubPartSummary {
	slug: string;
	name: string;
	description: string;
	zipUrl: string;
	author?: string;
}

export async function fetchHubCustomParts(hubBaseUrl: string, query = ''): Promise<HubPartSummary[]> {
	const base = hubBaseUrl.replace(/\/+$/, '');
	const url = `${base}/api/parts?q=${encodeURIComponent(query)}`;
	const resp = await fetch(url, { headers: { Accept: 'application/json' } });
	if (!resp.ok)
		throw new Error(`Litz Hub 请求失败 (${resp.status})`);
	const data = (await resp.json()) as unknown;
	const list = Array.isArray(data) ? data : ((data as { items?: unknown[] })?.items ?? []);
	return list
		.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
		.map(x => ({
			slug: String(x.slug ?? x.id ?? x.name ?? ''),
			name: String(x.name ?? x.title ?? x.slug ?? ''),
			description: String(x.description ?? ''),
			zipUrl: String(x.zipUrl ?? x.downloadUrl ?? `${base}/api/parts/${encodeURIComponent(String(x.slug ?? x.id ?? ''))}/download`),
			...(typeof x.author === 'string' ? { author: x.author } : {}),
		}))
		.filter(x => Boolean(x.slug));
}
