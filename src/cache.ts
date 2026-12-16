/**
 * Self-evolving local mapping cache keyed by LCSC Part # or Manufacturer Part.
 * Persisted in EasyEDA Pro `sys_Storage` with an in-memory fallback for tests.
 */

export type FallbackStubKind = 'ideal-power' | 'fixed-high' | 'fixed-low' | 'hi-z';

export interface VendorSpiceBinding {
	libraryName: string;
	libraryText: string;
	subcircuit: string;
	/** [modelPin, partPin] pairs in subcircuit pin order */
	mapping: Array<[string, string]>;
}

export interface CachedPartRule {
	key: string;
	litzType: string;
	kind: 'mcu' | 'analog' | 'passive' | 'io';
	pinMap?: Record<string, string>;
	attrs?: Record<string, string | number | boolean>;
	vendorSpice?: VendorSpiceBinding;
	fallback?: FallbackStubKind;
	note?: string;
	updatedAt: number;
}

const STORAGE_KEY = 'litz:part-cache:v1';
const memoryStore = new Map<string, CachedPartRule>();
let hydratedFromStorage = false;
let cachedSnapshot: Record<string, CachedPartRule> | null = null;

function normalizeKey(raw: string): string {
	return raw.trim().toUpperCase();
}

export function loadPartCache(): Record<string, CachedPartRule> {
	if (cachedSnapshot && hydratedFromStorage)
		return cachedSnapshot;
	try {
		if (typeof eda !== 'undefined' && eda?.sys_Storage) {
			const saved = eda.sys_Storage.getExtensionUserConfig(STORAGE_KEY);
			hydratedFromStorage = true;
			if (saved && typeof saved === 'object') {
				cachedSnapshot = saved as Record<string, CachedPartRule>;
				return cachedSnapshot;
			}
		}
	}
	catch {
		// Fall back to in-memory cache
	}
	const out: Record<string, CachedPartRule> = {};
	for (const [k, v] of memoryStore.entries()) {
		out[k] = v;
	}
	cachedSnapshot = out;
	return out;
}

export async function savePartCacheRule(rule: Omit<CachedPartRule, 'updatedAt'>): Promise<CachedPartRule> {
	const key = normalizeKey(rule.key);
	const full: CachedPartRule = {
		...rule,
		key,
		updatedAt: Date.now(),
	};
	memoryStore.set(key, full);
	cachedSnapshot = null;

	try {
		if (typeof eda !== 'undefined' && eda?.sys_Storage) {
			const current = loadPartCache();
			current[key] = full;
			await eda.sys_Storage.setExtensionUserConfig(STORAGE_KEY, current);
		}
	}
	catch {
		// Keep in-memory copy even if host storage is unavailable
	}
	return full;
}

export async function removePartCacheRule(rawKey: string): Promise<boolean> {
	const key = normalizeKey(rawKey);
	const existed = memoryStore.delete(key);
	cachedSnapshot = null;
	try {
		if (typeof eda !== 'undefined' && eda?.sys_Storage) {
			const current = loadPartCache();
			if (key in current) {
				delete current[key];
				await eda.sys_Storage.setExtensionUserConfig(STORAGE_KEY, current);
				return true;
			}
		}
	}
	catch {
		// ignore
	}
	return existed;
}

export function lookupPartCache(keys: Array<string | undefined>): CachedPartRule | null {
	const cache = loadPartCache();
	for (const raw of keys) {
		if (!raw)
			continue;
		const k = normalizeKey(raw);
		if (!k)
			continue;
		if (cache[k])
			return cache[k];
		if (memoryStore.has(k))
			return memoryStore.get(k)!;
	}
	return null;
}

export function exportPartCacheJson(): string {
	return JSON.stringify(loadPartCache(), null, 2);
}

export async function importPartCacheJson(jsonText: string): Promise<number> {
	const parsed = JSON.parse(jsonText) as Record<string, CachedPartRule>;
	let count = 0;
	for (const [k, v] of Object.entries(parsed)) {
		if (!v || typeof v !== 'object' || !v.litzType)
			continue;
		await savePartCacheRule({
			key: k,
			litzType: v.litzType,
			kind: v.kind ?? 'analog',
			pinMap: v.pinMap,
			attrs: v.attrs,
			vendorSpice: v.vendorSpice,
			fallback: v.fallback,
			note: v.note,
		});
		count += 1;
	}
	return count;
}

export function clearMemoryPartCache(): void {
	memoryStore.clear();
}
