/**
 * Editor-aligned Custom Part Package (.zip) manager.
 *
 * Parses `litz-part-package` zip archives (`part.json`, `manifest.toml`, SPICE `.lib`)
 * and persists installed packages in EasyEDA Pro `sys_Storage`.
 */
import type { VendorSpiceBinding } from './cache.ts';
import JSZip from 'jszip';
import { buildSpiceManifest, extractManifestSpiceLibrary, parseSpiceSubcircuits } from './spice.ts';

export type ManifestSpec = string | { toml: string; schematic?: string; spice?: string };

export const PACKAGE_FORMAT = 'litz-part-package';
const STORAGE_KEY = 'litz:part-packages:v1';

export interface InstalledPartEntry {
	type: string;
	name: string;
	chip: string | null;
	manifest: string | null;
	spice?: VendorSpiceBinding | null;
}

export interface InstalledPartPackage {
	name: string;
	zipBase64: string;
	parts: InstalledPartEntry[];
	updatedAt: number;
}

export interface PartPackageSummary {
	name: string;
	types: string[];
	spiceLabels: string[];
	updatedAt: number;
}

const memoryPackages = new Map<string, InstalledPartPackage>();
let hydrated = false;

function decodeBase64(b64: string): Uint8Array {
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

function hydratePackages(): void {
	if (hydrated)
		return;
	hydrated = true;
	try {
		if (typeof eda !== 'undefined' && eda?.sys_Storage) {
			const saved = eda.sys_Storage.getExtensionUserConfig(STORAGE_KEY);
			if (Array.isArray(saved)) {
				for (const item of saved) {
					if (item && typeof item === 'object' && typeof (item as InstalledPartPackage).name === 'string') {
						const pkg = item as InstalledPartPackage;
						memoryPackages.set(pkg.name, pkg);
					}
				}
			}
		}
	}
	catch {
		// Fall back to in-memory map
	}
}

async function persistPackages(): Promise<void> {
	try {
		if (typeof eda !== 'undefined' && eda?.sys_Storage) {
			await eda.sys_Storage.setExtensionUserConfig(STORAGE_KEY, [...memoryPackages.values()]);
		}
	}
	catch {
		// Keep in-memory copy
	}
}

function normalizeSafePath(raw: string): string {
	const cleaned = raw.replace(/\\/g, '/').replace(/^\/+/, '');
	if (cleaned.split('/').includes('..'))
		throw new Error(`非法包内路径: ${raw}`);
	return cleaned;
}

export async function installPartPackageFromBase64(
	zipBase64: string,
	fallbackName = 'custom-part-package',
): Promise<InstalledPartPackage> {
	hydratePackages();
	const bytes = decodeBase64(zipBase64);
	const zip = await JSZip.loadAsync(bytes);
	const partJsonFile = zip.file('part.json');
	if (!partJsonFile)
		throw new Error('Part 包缺少 part.json');

	const doc = JSON.parse(await partJsonFile.async('string')) as Record<string, unknown>;
	if (doc.format !== PACKAGE_FORMAT)
		throw new Error(`part.json format 必须为 ${PACKAGE_FORMAT}`);
	if (!Array.isArray(doc.parts) || doc.parts.length === 0)
		throw new Error('Part 包中至少需要包含 1 个器件定义');

	const pkgName = typeof doc.name === 'string' && doc.name.trim()
		? doc.name.trim()
		: fallbackName.replace(/\.zip$/i, '');

	const defaultManifestFile = zip.file('manifest.toml');
	const defaultManifest = defaultManifestFile ? await defaultManifestFile.async('string') : null;

	const entries: InstalledPartEntry[] = [];
	for (const rawPart of doc.parts) {
		if (!rawPart || typeof rawPart !== 'object')
			continue;
		const p = rawPart as Record<string, unknown>;
		const type = typeof p.type === 'string' ? p.type.trim() : '';
		const name = typeof p.name === 'string' ? p.name.trim() : type;
		if (!type)
			throw new Error('Part 包中的器件缺少 type 字段');

		let manifest = defaultManifest;
		if (typeof p.manifest === 'string' && p.manifest.trim()) {
			const mPath = normalizeSafePath(p.manifest.trim());
			const mf = zip.file(mPath);
			if (!mf)
				throw new Error(`找不到 manifest 文件: ${mPath}`);
			manifest = await mf.async('string');
		}

		const pinNames: string[] = Array.isArray(p.pins)
			? p.pins
					.map((raw) => {
						if (typeof raw === 'string')
							return raw.trim();
						if (raw && typeof raw === 'object') {
							const r = raw as Record<string, unknown>;
							return typeof r.name === 'string' ? r.name.trim() : typeof r.id === 'string' ? r.id.trim() : '';
						}
						return '';
					})
					.filter(Boolean)
			: [];

		let spice: VendorSpiceBinding | null = null;
		if (p.spice && (typeof p.spice === 'string' || typeof p.spice === 'object')) {
			const spiceObj = typeof p.spice === 'string' ? { library: p.spice } : p.spice as Record<string, unknown>;
			const libPath = typeof spiceObj.library === 'string' ? normalizeSafePath(spiceObj.library) : '';
			if (libPath) {
				const sf = zip.file(libPath);
				if (!sf)
					throw new Error(`找不到 SPICE 模型文件: ${libPath}`);
				const libraryText = await sf.async('string');
				const subs = parseSpiceSubcircuits(libraryText);
				const reqSub = typeof spiceObj.subcircuit === 'string' ? spiceObj.subcircuit.trim() : '';
				const chosen = reqSub
					? subs.find(s => s.name.toLowerCase() === reqSub.toLowerCase())
					: subs[0];
				if (chosen) {
					const mapping: Array<[string, string]> = Array.isArray(spiceObj.mapping)
						? (spiceObj.mapping as Array<[string, string]>)
						: chosen.pins.map(pin => [pin, pin] as [string, string]);
					spice = {
						libraryName: libPath.split('/').pop() || libPath,
						libraryText,
						subcircuit: chosen.name,
						mapping,
					};
				}
			}
		}
		else if (manifest) {
			const manifestLib = extractManifestSpiceLibrary(manifest);
			if (manifestLib) {
				const libPath = normalizeSafePath(manifestLib);
				const sf = zip.file(libPath);
				if (!sf)
					throw new Error(`找不到 SPICE 模型文件: ${libPath}`);
				const libraryText = await sf.async('string');
				const subs = parseSpiceSubcircuits(libraryText);
				const chosen = subs[0];
				if (chosen) {
					spice = {
						libraryName: libPath.split('/').pop() || libPath,
						libraryText,
						subcircuit: chosen.name,
						mapping: chosen.pins.map(pin => [pin, pin] as [string, string]),
					};
				}
			}
		}

		if (!manifest && spice) {
			manifest = buildSpiceManifest(type, name || type, pinNames, spice);
		}

		entries.push({
			type,
			name: name || type,
			chip: typeof p.chip === 'string' && p.chip.trim() ? p.chip.trim() : null,
			manifest,
			spice,
		});
	}

	const pkg: InstalledPartPackage = {
		name: pkgName,
		zipBase64,
		parts: entries,
		updatedAt: Date.now(),
	};
	memoryPackages.set(pkgName, pkg);
	await persistPackages();
	return pkg;
}

export async function removePartPackage(name: string): Promise<boolean> {
	hydratePackages();
	const deleted = memoryPackages.delete(name);
	if (deleted)
		await persistPackages();
	return deleted;
}

export function listPartPackageSummaries(): PartPackageSummary[] {
	hydratePackages();
	return [...memoryPackages.values()]
		.sort((a, b) => b.updatedAt - a.updatedAt)
		.map(pkg => ({
			name: pkg.name,
			types: pkg.parts.map(p => p.type),
			spiceLabels: pkg.parts
				.filter(p => Boolean(p.spice))
				.map(p => `${p.type}: ${p.spice!.libraryName} (${p.spice!.subcircuit})`),
			updatedAt: pkg.updatedAt,
		}));
}

export function collectPackageManifests(): ManifestSpec[] {
	hydratePackages();
	const seen = new Set<string>();
	const out: ManifestSpec[] = [];
	for (const pkg of memoryPackages.values()) {
		for (const part of pkg.parts) {
			if (part.manifest && !seen.has(part.type)) {
				seen.add(part.type);
				if (part.spice)
					out.push({ toml: part.manifest, spice: part.spice.libraryText });
				else
					out.push(part.manifest);
			}
		}
	}
	return out;
}

export function collectPackageSpiceMap(): Record<string, VendorSpiceBinding> {
	hydratePackages();
	const out: Record<string, VendorSpiceBinding> = {};
	for (const pkg of memoryPackages.values()) {
		for (const part of pkg.parts) {
			if (part.spice && (!part.manifest || !extractManifestSpiceLibrary(part.manifest)))
				out[part.type] = part.spice;
		}
	}
	return out;
}
