/**
 * Direct WASM ABI helpers for `@litz-sim/litz` v0.17.0 exports that are not yet
 * wrapped on `Session.prototype` (`litz_scope_fft`, `litz_scope_math`,
 * `litz_fidelity_monte_carlo`).
 */
import type { Litz, Session } from '@litz-sim/litz';

export interface ScopeFftBin {
	hz: number;
	magVolts: number;
	magDbv: number;
	phaseDeg: number;
}

export interface ScopeFftReport {
	sampleRateHz: number;
	fftSize: number;
	dcVolts: number;
	rmsVolts: number;
	fundamentalHz: number;
	fundamentalMagDb: number;
	thdPercent: number;
	thdDb: number;
	bins: ScopeFftBin[];
}

export interface ScopeMathStats {
	count: number;
	min: number;
	max: number;
	peakToPeak: number;
	mean: number;
	rms: number;
	integral: number;
}

export interface ScopeMathReport {
	samples: Array<[number, number]>;
	stats: ScopeMathStats;
}

export interface MonteCarloReport {
	runs: number;
	baseline: number;
	min: number;
	max: number;
	mean: number;
	stdDev: number;
	p5: number;
	p95: number;
	samples: number[];
}

const U32_ERR = 0xFFFF_FFFF;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

type WasmJsonFn = (
	handle: number,
	reqPtr: number,
	reqLen: number,
	dstPtr: number,
	cap: number,
) => number;

interface LitzRawExports {
	memory: WebAssembly.Memory;
	litz_alloc: (len: number) => number;
	litz_free: (ptr: number, len: number) => void;
	litz_last_error: (dstPtr: number, cap: number) => number;
	litz_scope_fft?: WasmJsonFn;
	litz_scope_math?: WasmJsonFn;
	litz_fidelity_monte_carlo?: WasmJsonFn;
}

function readLastError(exports: LitzRawExports): string {
	const cap = 4096;
	const ptr = exports.litz_alloc(cap);
	if (!ptr)
		return 'WASM allocation failed';
	try {
		const n = exports.litz_last_error(ptr, cap);
		const bytes = new Uint8Array(exports.memory.buffer, ptr, Math.min(n, cap));
		return decoder.decode(bytes) || 'Unknown WASM error';
	}
	finally {
		exports.litz_free(ptr, cap);
	}
}

function invokeSessionJson<T>(
	litz: Litz,
	session: Session,
	fnName: 'litz_scope_fft' | 'litz_scope_math' | 'litz_fidelity_monte_carlo',
	payload: unknown,
): T {
	const exports = litz.exports as unknown as LitzRawExports;
	const fn = exports[fnName];
	if (typeof fn !== 'function')
		throw new Error(`@litz-sim/litz WASM export "${fnName}" is unavailable (requires >= 0.17.0)`);

	const reqBytes = encoder.encode(JSON.stringify(payload));
	const reqPtr = exports.litz_alloc(Math.max(1, reqBytes.length));
	if (!reqPtr)
		throw new Error('WASM allocation failed for request');

	let cap = 64 * 1024;
	let dstPtr = 0;
	try {
		new Uint8Array(exports.memory.buffer, reqPtr, reqBytes.length).set(reqBytes);
		dstPtr = exports.litz_alloc(cap);
		if (!dstPtr)
			throw new Error('WASM allocation failed for response');

		let written = fn(session.handle, reqPtr, reqBytes.length, dstPtr, cap) >>> 0;
		if (written === 0 || written === U32_ERR)
			throw new Error(readLastError(exports));

		if (written > cap) {
			exports.litz_free(dstPtr, cap);
			cap = written;
			dstPtr = exports.litz_alloc(cap);
			if (!dstPtr)
				throw new Error('WASM allocation failed for grown response');
			written = fn(session.handle, reqPtr, reqBytes.length, dstPtr, cap) >>> 0;
			if (written === 0 || written === U32_ERR)
				throw new Error(readLastError(exports));
		}

		const outBytes = new Uint8Array(exports.memory.buffer, dstPtr, Math.min(written, cap));
		return JSON.parse(decoder.decode(outBytes)) as T;
	}
	finally {
		exports.litz_free(reqPtr, Math.max(1, reqBytes.length));
		if (dstPtr)
			exports.litz_free(dstPtr, cap);
	}
}

export function runScopeFft(
	litz: Litz,
	session: Session,
	req: { probe: string; fftSize?: number; hannWindow?: boolean },
): ScopeFftReport {
	return invokeSessionJson<ScopeFftReport>(litz, session, 'litz_scope_fft', req);
}

export function runScopeMath(
	litz: Litz,
	session: Session,
	req: { left: string; right?: string; op: 'add' | 'sub' | 'mul' | 'div' | 'abs' },
): ScopeMathReport {
	return invokeSessionJson<ScopeMathReport>(litz, session, 'litz_scope_math', req);
}

export function runFidelityMonteCarlo(
	litz: Litz,
	session: Session,
	req: { part: string; pin: string; runs?: number; tolerancePct?: number; seed?: number; gaussian?: boolean },
): MonteCarloReport {
	return invokeSessionJson<MonteCarloReport>(litz, session, 'litz_fidelity_monte_carlo', req);
}
