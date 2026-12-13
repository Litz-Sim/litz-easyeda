/**
 * Multi-board firmware, runtime (Native / MicroPython / CircuitPython),
 * bundled firmware/ROM auto-loading, auxiliary image, and board file manager.
 */
import type { BoardImage, Litz } from '@litz-sim/litz';
import type { ProgramFile, RuntimeMode } from './python.ts';
import { defaultPythonTemplate, findEntry, pythonEntry } from './python.ts';
import { loadPersistedBoardConfigs, savePersistedBoardConfigs } from './studioPrefs.ts';

export type FirmwareImageKind = 'app' | 'rom' | 'boot' | 'ptable';

export interface BundledFirmwareSpec {
	appName: string;
	appUri: string;
	romName?: string;
	romUri?: string;
}

const NATIVE_FIRMWARE: Record<string, BundledFirmwareSpec> = {
	atmega328p: { appName: 'uno-blink.hex', appUri: 'iframe/firmware/uno-blink.hex' },
	rp2040: { appName: 'pico-blink.bin', appUri: 'iframe/firmware/pico-blink.bin' },
};

const PYTHON_FIRMWARE: Record<string, Partial<Record<Exclude<RuntimeMode, 'native'>, BundledFirmwareSpec>>> = {
	esp32c3: {
		micropython: {
			appName: 'micropython-esp32c3.bin',
			appUri: 'iframe/firmware/micropython-esp32c3.bin',
			romName: 'esp32c3-rom.elf',
			romUri: 'iframe/firmware/esp32c3-rom.elf',
		},
		circuitpython: {
			appName: 'circuitpython-esp32c3.bin',
			appUri: 'iframe/firmware/circuitpython-esp32c3.bin',
			romName: 'esp32c3-rom.elf',
			romUri: 'iframe/firmware/esp32c3-rom.elf',
		},
	},
	esp32c6: {
		micropython: {
			appName: 'micropython-esp32c6.bin',
			appUri: 'iframe/firmware/micropython-esp32c6.bin',
			romName: 'esp32c6-rom.elf',
			romUri: 'iframe/firmware/esp32c6-rom.elf',
		},
	},
	rp2040: {
		micropython: {
			appName: 'micropython-rp2040.bin',
			appUri: 'iframe/firmware/micropython-rp2040.bin',
		},
	},
};

export function bundledFirmwareInfo(chipType: string, runtime: RuntimeMode): BundledFirmwareSpec | undefined {
	if (!chipType)
		return undefined;
	if (runtime === 'native')
		return NATIVE_FIRMWARE[chipType];
	return PYTHON_FIRMWARE[chipType]?.[runtime];
}

export interface BoardSlot {
	boardId: string;
	designator: string;
	chipType: string;
	litzType: string;
	runtime: RuntimeMode;
	appName: string;
	appBytes: Uint8Array | null;
	romName?: string;
	romBytes?: Uint8Array | null;
	bootName?: string;
	bootBytes?: Uint8Array | null;
	ptableName?: string;
	ptableBytes?: Uint8Array | null;
	mac?: string;
	flashSize?: number | null;
	asmSource?: string;
	files: ProgramFile[];
}

export interface BoardSlotSummary {
	boardId: string;
	designator: string;
	chipType: string;
	litzType: string;
	runtime: RuntimeMode;
	appName: string;
	hasApp: boolean;
	isBundledApp: boolean;
	romName?: string;
	isBundledRom: boolean;
	bootName?: string;
	ptableName?: string;
	mac?: string;
	flashSize?: number | null;
	hasAsm: boolean;
	asmSource?: string;
	files: ProgramFile[];
	entryFile: string | null;
	supportsMicroPython: boolean;
	supportsCircuitPython: boolean;
	supportsAsm: boolean;
}

export function inferChipFromLitzType(litzType: string): string {
	const t = litzType.toLowerCase();
	if (t.includes('esp32-c3') || t.includes('esp32c3'))
		return 'esp32c3';
	if (t.includes('esp32-c6') || t.includes('esp32c6'))
		return 'esp32c6';
	if (t.includes('esp32-s3') || t.includes('esp32s3'))
		return 'esp32s3';
	if (t.includes('esp32-p4') || t.includes('esp32p4'))
		return 'esp32p4';
	if (t.includes('pico-2') || t.includes('rp2350'))
		return 'rp2350';
	if (t.includes('pico') || t.includes('rp2040'))
		return 'rp2040';
	if (t.includes('ch32v003'))
		return 'ch32v003';
	if (t.includes('stc89c52'))
		return 'stc89c52';
	if (t.includes('attiny85'))
		return 'attiny85';
	if (t.includes('mega'))
		return 'atmega2560';
	if (t.includes('leonardo'))
		return 'atmega32u4';
	if (t.includes('uno') || t.includes('atmega328'))
		return 'atmega328p';
	return t.replace(/^board-/, '');
}

export class MultiBoardManager {
	private slots = new Map<string, BoardSlot>();
	private selectedBoardId: string | null = null;

	private persistConfigs(): void {
		const saved = loadPersistedBoardConfigs();
		for (const [id, slot] of this.slots.entries()) {
			saved[id] = {
				runtime: slot.runtime,
				files: slot.files.map(f => ({ ...f })),
				...(slot.mac ? { mac: slot.mac } : {}),
				...(slot.flashSize !== undefined ? { flashSize: slot.flashSize } : {}),
				...(slot.asmSource !== undefined ? { asmSource: slot.asmSource } : {}),
			};
		}
		savePersistedBoardConfigs(saved);
	}

	syncBoards(boards: Array<{ litzId: string; designator: string; litzType: string }>): void {
		const activeIds = new Set(boards.map(b => b.litzId));
		const saved = loadPersistedBoardConfigs();

		for (const id of [...this.slots.keys()]) {
			if (!activeIds.has(id))
				this.slots.delete(id);
		}

		for (const b of boards) {
			const existing = this.slots.get(b.litzId);
			const chipType = inferChipFromLitzType(b.litzType);
			if (existing) {
				existing.designator = b.designator;
				existing.litzType = b.litzType;
				existing.chipType = chipType;
			}
			else {
				const cfg = saved[b.litzId];
				this.slots.set(b.litzId, {
					boardId: b.litzId,
					designator: b.designator,
					chipType,
					litzType: b.litzType,
					runtime: cfg?.runtime ?? 'native',
					appName: '',
					appBytes: null,
					files: Array.isArray(cfg?.files) ? cfg.files.map(f => ({ ...f })) : [],
					...(cfg?.mac ? { mac: cfg.mac } : {}),
					...(cfg?.flashSize !== undefined ? { flashSize: cfg.flashSize } : {}),
					...(cfg?.asmSource !== undefined ? { asmSource: cfg.asmSource } : {}),
				});
			}
		}

		if (!this.selectedBoardId || !this.slots.has(this.selectedBoardId)) {
			this.selectedBoardId = boards[0]?.litzId ?? null;
		}
	}

	getSelectedBoardId(): string | null {
		return this.selectedBoardId;
	}

	setSelectedBoardId(boardId: string): void {
		if (this.slots.has(boardId))
			this.selectedBoardId = boardId;
	}

	getSlot(boardId: string): BoardSlot | undefined {
		const target = this.resolveTargetBoard(boardId);
		return target ? this.slots.get(target) : undefined;
	}

	resolveTargetBoard(preferred?: string): string | null {
		if (preferred) {
			if (this.slots.has(preferred))
				return preferred;
			const lower = preferred.toLowerCase();
			for (const [id, slot] of this.slots.entries()) {
				if (id.toLowerCase() === lower || slot.designator.toLowerCase() === lower || slot.chipType.toLowerCase() === lower) {
					return id;
				}
			}
		}
		if (this.selectedBoardId && this.slots.has(this.selectedBoardId))
			return this.selectedBoardId;
		return this.slots.keys().next().value ?? null;
	}

	setRuntime(boardId: string, runtime: RuntimeMode): boolean {
		const targetId = this.resolveTargetBoard(boardId);
		if (!targetId)
			return false;
		const slot = this.slots.get(targetId);
		if (!slot)
			return false;
		slot.runtime = runtime;
		const entryName = pythonEntry(runtime);
		if (entryName && !slot.files.some(f => f.name === entryName)) {
			slot.files = [
				{ name: entryName, text: defaultPythonTemplate(runtime) },
				...slot.files,
			];
		}
		this.persistConfigs();
		return true;
	}

	useBundledFirmware(boardId: string): boolean {
		const slot = this.getSlot(boardId);
		if (!slot)
			return false;
		slot.appName = '';
		slot.appBytes = null;
		slot.romName = undefined;
		slot.romBytes = null;
		slot.bootName = undefined;
		slot.bootBytes = null;
		slot.ptableName = undefined;
		slot.ptableBytes = null;
		slot.asmSource = undefined;
		this.persistConfigs();
		return true;
	}

	addBoardFile(boardId: string, name: string, text?: string): boolean {
		const slot = this.getSlot(boardId);
		const trimmed = name.trim();
		if (!slot || !trimmed || trimmed.includes('..'))
			return false;
		if (slot.files.some(f => f.name === trimmed))
			return false;
		slot.files = [...slot.files, { name: trimmed, text: text ?? '' }];
		this.persistConfigs();
		return true;
	}

	setBoardFile(boardId: string, name: string, text: string): boolean {
		const slot = this.getSlot(boardId);
		const trimmed = name.trim();
		if (!slot || !trimmed || trimmed.includes('..'))
			return false;
		const existing = slot.files.find(f => f.name === trimmed);
		if (existing) {
			slot.files = slot.files.map(f => (f.name === trimmed ? { name: trimmed, text } : f));
		}
		else {
			slot.files = [...slot.files, { name: trimmed, text }];
		}
		this.persistConfigs();
		return true;
	}

	removeBoardFile(boardId: string, name: string): boolean {
		const slot = this.getSlot(boardId);
		if (!slot)
			return false;
		const next = slot.files.filter(f => f.name !== name);
		if (next.length === slot.files.length)
			return false;
		slot.files = next;
		this.persistConfigs();
		return true;
	}

	setFirmware(boardId: string | undefined, kind: FirmwareImageKind, name: string, bytes: Uint8Array): string | null {
		const targetId = this.resolveTargetBoard(boardId);
		if (!targetId)
			return null;
		const slot = this.slots.get(targetId);
		if (!slot)
			return null;

		if (kind === 'app') {
			slot.appName = name;
			slot.appBytes = bytes;
			slot.asmSource = undefined;
		}
		else if (kind === 'rom') {
			slot.romName = name;
			slot.romBytes = bytes;
		}
		else if (kind === 'boot') {
			slot.bootName = name;
			slot.bootBytes = bytes;
		}
		else if (kind === 'ptable') {
			slot.ptableName = name;
			slot.ptableBytes = bytes;
		}
		return targetId;
	}

	setMeta(boardId: string, patch: { mac?: string; flashSize?: number | null; asmSource?: string }): boolean {
		const targetId = this.resolveTargetBoard(boardId);
		if (!targetId)
			return false;
		const slot = this.slots.get(targetId);
		if (!slot)
			return false;
		if (patch.mac !== undefined)
			slot.mac = patch.mac.trim() || undefined;
		if (patch.flashSize !== undefined)
			slot.flashSize = patch.flashSize;
		if (patch.asmSource !== undefined)
			slot.asmSource = patch.asmSource;
		this.persistConfigs();
		return true;
	}

	clearSlot(boardId: string): boolean {
		return this.useBundledFirmware(boardId);
	}

	getSummaries(): BoardSlotSummary[] {
		return [...this.slots.values()].map((s) => {
			const bundled = bundledFirmwareInfo(s.chipType, s.runtime);
			const isBundledApp = !s.appBytes?.length && !(s.runtime === 'native' && s.asmSource?.trim()) && Boolean(bundled);
			const isBundledRom = !s.romBytes?.length && Boolean(bundled?.romUri);
			const effectiveAppName = (s.runtime === 'native' && s.asmSource?.trim())
				? 'program.asm'
				: (s.appBytes?.length ? s.appName : (bundled?.appName ?? ''));
			const effectiveRomName = s.romBytes?.length ? s.romName : bundled?.romName;

			return {
				boardId: s.boardId,
				designator: s.designator,
				chipType: s.chipType,
				litzType: s.litzType,
				runtime: s.runtime,
				appName: effectiveAppName,
				hasApp: Boolean(s.appBytes?.length || (s.runtime === 'native' && s.asmSource?.trim()) || bundled),
				isBundledApp,
				...(effectiveRomName ? { romName: effectiveRomName } : {}),
				isBundledRom,
				...(s.bootName ? { bootName: s.bootName } : {}),
				...(s.ptableName ? { ptableName: s.ptableName } : {}),
				...(s.mac ? { mac: s.mac } : {}),
				...(s.flashSize !== undefined ? { flashSize: s.flashSize } : {}),
				hasAsm: Boolean(s.asmSource?.trim()),
				...(s.asmSource !== undefined ? { asmSource: s.asmSource } : {}),
				files: s.files.map(f => ({ ...f })),
				entryFile: findEntry(s.runtime, s.files),
				supportsMicroPython: Boolean(bundledFirmwareInfo(s.chipType, 'micropython')),
				supportsCircuitPython: Boolean(bundledFirmwareInfo(s.chipType, 'circuitpython')),
				supportsAsm: s.chipType === 'stc89c52',
			};
		});
	}

	async buildSessionImagesAsync(
		engine: Litz,
		loadAsset: (uri: string) => Promise<Uint8Array>,
	): Promise<{
		app?: Uint8Array;
		rom?: Uint8Array | null;
		boot?: Uint8Array | null;
		ptable?: Uint8Array | null;
		mac?: string | null;
		flashSize?: number | null;
		boardImages?: BoardImage[];
		missingBoards: string[];
		asmErrors: string[];
		pythonBoards: Array<{ boardId: string; runtime: Exclude<RuntimeMode, 'native'>; chipType: string; files: ProgramFile[]; entry: string }>;
	}> {
		const list = [...this.slots.values()];
		if (list.length === 0) {
			return { missingBoards: [], asmErrors: [], pythonBoards: [] };
		}

		const resolved: Array<{ slot: BoardSlot; app: Uint8Array | null; rom: Uint8Array | null }> = [];
		const missingBoards: string[] = [];
		const asmErrors: string[] = [];
		const pythonBoards: Array<{ boardId: string; runtime: Exclude<RuntimeMode, 'native'>; chipType: string; files: ProgramFile[]; entry: string }> = [];

		for (const slot of list) {
			const bundled = bundledFirmwareInfo(slot.chipType, slot.runtime);
			let app = slot.appBytes;

			if (slot.runtime === 'native' && slot.asmSource?.trim()) {
				const report = engine.assemble(slot.chipType, slot.asmSource);
				if (report.diagnostics.length > 0) {
					const first = report.diagnostics[0];
					asmErrors.push(`${slot.boardId} (line ${first.line}): ${first.message}`);
					app = null;
				}
				else {
					app = report.bytes;
					slot.appName = 'program.asm';
				}
			}
			else if ((!app || app.byteLength === 0) && bundled) {
				app = await loadAsset(bundled.appUri);
			}

			let rom = slot.romBytes ?? null;
			if (!rom && bundled?.romUri) {
				rom = await loadAsset(bundled.romUri);
			}

			if (!app || app.byteLength === 0) {
				missingBoards.push(slot.boardId);
			}

			if (slot.runtime !== 'native' && slot.files.length > 0) {
				const entry = findEntry(slot.runtime, slot.files);
				if (entry) {
					pythonBoards.push({
						boardId: slot.boardId,
						runtime: slot.runtime,
						chipType: slot.chipType,
						files: slot.files,
						entry,
					});
				}
			}

			resolved.push({ slot, app, rom });
		}

		if (resolved.length === 1) {
			const only = resolved[0];
			return {
				app: only.app ?? undefined,
				rom: only.rom ?? null,
				boot: only.slot.bootBytes ?? null,
				ptable: only.slot.ptableBytes ?? null,
				mac: only.slot.mac ?? null,
				flashSize: only.slot.flashSize ?? null,
				missingBoards,
				asmErrors,
				pythonBoards,
			};
		}

		const boardImages: BoardImage[] = resolved
			.filter((r): r is { slot: BoardSlot; app: Uint8Array; rom: Uint8Array | null } => r.app !== null && r.app.byteLength > 0)
			.map(r => ({
				id: r.slot.boardId,
				app: r.app,
				...(r.rom ? { rom: r.rom } : {}),
				...(r.slot.bootBytes ? { boot: r.slot.bootBytes } : {}),
				...(r.slot.ptableBytes ? { ptable: r.slot.ptableBytes } : {}),
				...(r.slot.mac ? { mac: r.slot.mac } : {}),
				...(r.slot.flashSize !== undefined ? { flashSize: r.slot.flashSize } : {}),
			}));

		return {
			boardImages,
			missingBoards,
			asmErrors,
			pythonBoards,
		};
	}
}
