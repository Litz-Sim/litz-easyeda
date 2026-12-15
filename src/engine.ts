/**
 * Dual-mode Litz simulation engine for EasyEDA Pro (modular barrel).
 */
export { handleSimCmd } from './engine/commands.ts';
export { buildLitzToml, buildScopeCsv, encodeWavPcm16 } from './engine/exports.ts';
export {
	connectCliBridge,
	runHealthCheckOnCanvas,
	setHostFirmware,
	startOrRestartSession,
	syncFromActiveSchematic,
} from './engine/session.ts';
export {
	type DcOpSummary,
	type DebugSnapshot,
	type NamedControlItem,
	type ParametricSweepResult,
	type ProbeCandidate,
	type SimCmdMessage,
	type SimDisplayFrame,
	type SimStatePayload,
	type StoragePartInfo,
	TOPIC_SIM_CMD,
	TOPIC_SIM_EXPORT,
	TOPIC_SIM_LOG,
	TOPIC_SIM_STATE,
} from './engine/types.ts';
