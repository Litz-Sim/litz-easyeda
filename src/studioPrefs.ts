/**
 * Persists Studio preferences & per-board runtime/files across window reopens
 * via EasyEDA Pro `eda.sys_Storage` (with in-memory fallback for tests).
 */
import type { ProgramFile, RuntimeMode } from './python.ts';

export interface PersistedBoardConfig {
	runtime: RuntimeMode;
	files: ProgramFile[];
	mac?: string;
	flashSize?: number | null;
	asmSource?: string;
}

export interface PersistedStudioPrefs {
	probes?: Array<{ name: string; point: string }>;
	decoderSpecs?: string[];
	speedMultiplier?: number;
	parasiticsEnabled?: boolean;
	lastCliUrl?: string;
	selectedBoardId?: string | null;
	storageFiles?: Record<string, Array<{ path: string; base64: string }>>;
}

const BOARD_CONFIG_KEY = 'litz:board-configs:v1';
const STUDIO_PREFS_KEY = 'litz:studio-prefs:v1';

let memoryBoardConfigs: Record<string, PersistedBoardConfig> = {};
let memoryStudioPrefs: PersistedStudioPrefs = {};

export function loadPersistedBoardConfigs(): Record<string, PersistedBoardConfig> {
	try {
		if (typeof eda !== 'undefined' && eda?.sys_Storage) {
			const saved = eda.sys_Storage.getExtensionUserConfig(BOARD_CONFIG_KEY);
			if (saved && typeof saved === 'object') {
				memoryBoardConfigs = saved as Record<string, PersistedBoardConfig>;
				return memoryBoardConfigs;
			}
		}
	}
	catch {
		// fall back to memory
	}
	return memoryBoardConfigs;
}

export function savePersistedBoardConfigs(configs: Record<string, PersistedBoardConfig>): void {
	memoryBoardConfigs = configs;
	try {
		if (typeof eda !== 'undefined' && eda?.sys_Storage) {
			void eda.sys_Storage.setExtensionUserConfig(BOARD_CONFIG_KEY, configs);
		}
	}
	catch {
		// ignore
	}
}

export function loadStudioPrefs(): PersistedStudioPrefs {
	try {
		if (typeof eda !== 'undefined' && eda?.sys_Storage) {
			const saved = eda.sys_Storage.getExtensionUserConfig(STUDIO_PREFS_KEY);
			if (saved && typeof saved === 'object') {
				memoryStudioPrefs = saved as PersistedStudioPrefs;
				return memoryStudioPrefs;
			}
		}
	}
	catch {
		// fall back to memory
	}
	return memoryStudioPrefs;
}

export function saveStudioPrefs(patch: Partial<PersistedStudioPrefs>): void {
	memoryStudioPrefs = { ...loadStudioPrefs(), ...patch };
	try {
		if (typeof eda !== 'undefined' && eda?.sys_Storage) {
			void eda.sys_Storage.setExtensionUserConfig(STUDIO_PREFS_KEY, memoryStudioPrefs);
		}
	}
	catch {
		// ignore
	}
}
