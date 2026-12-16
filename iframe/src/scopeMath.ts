import type { ProbeRecord } from '@litz-sim/litz';

export function formatProbeStat(rec: ProbeRecord): string {
	const freq = rec.frequency_hz ? ` ${rec.frequency_hz.toFixed(1)}Hz` : '';
	const duty = rec.duty !== null && rec.duty !== undefined ? ` ${(rec.duty * 100).toFixed(0)}%` : '';
	const vpp = (rec.max_volts !== null && rec.min_volts !== null)
		? ` Vpp:${(rec.max_volts - rec.min_volts).toFixed(2)}V`
		: (rec.max_volts !== null && rec.max_volts !== undefined ? ` ${rec.max_volts.toFixed(2)}V` : '');
	return `${freq}${duty}${vpp}`;
}

export function formatTimeAxis(ns: number): string {
	const abs = Math.abs(ns);
	if (abs >= 1_000_000_000)
		return `${(ns / 1_000_000_000).toFixed(2)} s`;
	if (abs >= 1_000_000)
		return `${(ns / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)} ms`;
	if (abs >= 1_000)
		return `${(ns / 1_000).toFixed(1)} µs`;
	return `${Math.round(ns)} ns`;
}

export function niceStepNs(spanNs: number, targetTicks = 6): number {
	const raw = Math.max(1, spanNs / Math.max(1, targetTicks));
	const mag = 10 ** Math.floor(Math.log10(raw));
	const norm = raw / mag;
	if (norm <= 1)
		return 1 * mag;
	if (norm <= 2)
		return 2 * mag;
	if (norm <= 5)
		return 5 * mag;
	return 10 * mag;
}

export function upperBoundTuple(pts: ReadonlyArray<readonly [number, number]>, targetNs: number): number {
	let lo = 0;
	let hi = pts.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (pts[mid][0] <= targetNs)
			lo = mid + 1;
		else
			hi = mid;
	}
	return lo;
}

export function lowerBoundTuple(pts: ReadonlyArray<readonly [number, number]>, targetNs: number): number {
	let lo = 0;
	let hi = pts.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (pts[mid][0] < targetNs)
			lo = mid + 1;
		else
			hi = mid;
	}
	return lo;
}

export function sampleProbeValueAt(rec: ProbeRecord, tNs: number): string | null {
	if (rec.volts.length > 0) {
		const idx = Math.max(0, upperBoundTuple(rec.volts, tNs) - 1);
		return `${rec.volts[idx][1].toFixed(2)}V`;
	}
	if (rec.digital.length > 0) {
		const idx = Math.max(0, upperBoundTuple(rec.digital, tNs) - 1);
		return rec.digital[idx][1] ? 'H (1)' : 'L (0)';
	}
	return null;
}
