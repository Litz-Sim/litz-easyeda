import type { ProbeRecord } from '@litz-sim/litz';

export function encodeBase64Bytes(bytes: Uint8Array): string {
	// eslint-disable-next-line node/prefer-global/buffer
	if (typeof Buffer !== 'undefined') {
		// eslint-disable-next-line node/prefer-global/buffer
		return Buffer.from(bytes).toString('base64');
	}
	let bin = '';
	for (let i = 0; i < bytes.length; i++) {
		bin += String.fromCharCode(bytes[i]);
	}
	return btoa(bin);
}

export function decodeBase64Bytes(b64: string): Uint8Array {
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

export function encodeWavPcm16(samples: Int16Array, sampleRate: number, channels: number): Uint8Array {
	const dataByteLength = samples.length * 2;
	const buf = new ArrayBuffer(44 + dataByteLength);
	const view = new DataView(buf);
	const writeStr = (offset: number, str: string) => {
		for (let i = 0; i < str.length; i++) {
			view.setUint8(offset + i, str.charCodeAt(i));
		}
	};
	writeStr(0, 'RIFF');
	view.setUint32(4, 36 + dataByteLength, true);
	writeStr(8, 'WAVE');
	writeStr(12, 'fmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, channels, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * channels * 2, true);
	view.setUint16(32, channels * 2, true);
	view.setUint16(34, 16, true);
	writeStr(36, 'data');
	view.setUint32(40, dataByteLength, true);
	let offset = 44;
	for (let i = 0; i < samples.length; i++) {
		view.setInt16(offset, samples[i], true);
		offset += 2;
	}
	return new Uint8Array(buf);
}

export function buildScopeCsv(records: ProbeRecord[]): string {
	const lines = ['probe,point,time_ns,kind,value'];
	for (const rec of records) {
		for (const [t, v] of rec.volts) {
			lines.push(`${rec.name},${rec.point},${t},volts,${v}`);
		}
		if (rec.volts.length === 0) {
			for (const [t, lvl] of rec.digital) {
				lines.push(`${rec.name},${rec.point},${t},digital,${lvl}`);
			}
		}
	}
	return lines.join('\n');
}

export function buildLitzToml(chipName: string, firmwareFile: string): string {
	return [
		'[project]',
		'name = "easyeda-project"',
		`board = "${chipName || 'esp32c3'}"`,
		`firmware = "${firmwareFile || 'firmware.bin'}"`,
		'diagram = "diagram.json"',
		'',
	].join('\n');
}

export function formatMemoryHex(baseAddr: number, bytes: Uint8Array): string {
	if (!bytes.length)
		return '';
	const lines: string[] = [];
	for (let i = 0; i < bytes.length; i += 16) {
		const addr = (baseAddr + i).toString(16).padStart(8, '0');
		const hexParts: string[] = [];
		let ascii = '';
		for (let j = 0; j < 16; j++) {
			if (i + j < bytes.length) {
				const b = bytes[i + j];
				hexParts.push(b.toString(16).padStart(2, '0'));
				ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
			}
			else {
				hexParts.push('  ');
				ascii += ' ';
			}
		}
		lines.push(`${addr}: ${hexParts.join(' ')}  |${ascii}|`);
	}
	return lines.join('\n');
}
