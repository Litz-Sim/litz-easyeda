/**
 * Litz for EasyEDA Pro — extension entry.
 *
 * Runs the Litz WASM engine + `connect editor` CLI/MCP bridge inside the
 * extension host and streams scope, bus decodes, health diagnostics, display,
 * audio, and serial state to `/iframe/index.html` over `eda.sys_MessageBus`.
 */
import extensionConfig from '../extension.json' with { type: 'json' };
import {
	connectCliBridge,
	handleSimCmd,
	runHealthCheckOnCanvas,
	syncFromActiveSchematic,
	TOPIC_SIM_CMD,
} from './engine.ts';
import { mapSchematicToLitz } from './mapper.ts';
import { extractActiveSchematic } from './schematic.ts';
import { clearCrossProbeMarkers, crossProbeComponents } from './writeback.ts';

const SIMULATOR_WIDTH = 980;
const SIMULATOR_HEIGHT = 720;

let busBound = false;
let eventsBound = false;
let selectionDebounce: ReturnType<typeof setTimeout> | null = null;

function ensureMessageBus(): void {
	if (busBound)
		return;
	busBound = true;

	eda.sys_MessageBus.subscribe(TOPIC_SIM_CMD, (msg: unknown) => {
		void handleSimCmd((msg ?? {}) as Parameters<typeof handleSimCmd>[0]);
	});
}

function ensureEditorEvents(): void {
	if (eventsBound)
		return;
	eventsBound = true;

	try {
		const schListenerId = 'litz-sch-mouse-watcher';
		if (eda.sch_Event && !eda.sch_Event.isEventListenerAlreadyExist?.(schListenerId)) {
			eda.sch_Event.addMouseEventListener(schListenerId, 'all', () => {
				if (selectionDebounce)
					clearTimeout(selectionDebounce);
				selectionDebounce = setTimeout(() => {
					void (async () => {
						const ids = await eda.sch_SelectControl.getAllSelectedPrimitives_PrimitiveId().catch(() => []);
						if (!ids || ids.length === 0)
							return;
						const comp = await eda.sch_PrimitiveComponent.get(ids[0]).catch(() => undefined);
						const designator = comp?.getState_Designator?.()?.trim() ?? '';
						if (designator) {
							eda.sys_MessageBus.publish('litz:canvas-selection', {
								primitiveId: ids[0],
								designator,
							});
						}
					})();
				}, 180);
			}, false);
		}
	}
	catch {
		// Graceful fallback on older EDA versions
	}

	try {
		const tabListenerId = 'litz-tab-watcher';
		if (eda.dmt_Event && !eda.dmt_Event.isEventListenerAlreadyExist?.(tabListenerId)) {
			eda.dmt_Event.addEditorTabEventListener(tabListenerId, 'all', () => {
				eda.sys_MessageBus.publish('litz:schematic-dirty', { at: Date.now() });
			}, false);
		}
	}
	catch {
		// Graceful fallback on older EDA versions
	}
}

// eslint-disable-next-line unused-imports/no-unused-vars
export function activate(status?: 'onStartupFinished', arg?: string): void {
	ensureMessageBus();
	ensureEditorEvents();
}

export function openSimulator(): void {
	ensureMessageBus();
	ensureEditorEvents();
	eda.sys_IFrame.openIFrame('/iframe/index.html', SIMULATOR_WIDTH, SIMULATOR_HEIGHT);
}

export function openSimulatorPanel(): void {
	ensureMessageBus();
	ensureEditorEvents();
	const panelApi = eda.sys_IFrame as unknown as {
		openIFrameToPanel?: (
			id: string,
			html: string,
			pos: ESYS_PanelPosition,
			tab: ESYS_PanelTab,
			props?: { title?: string; closeButton?: boolean },
		) => Promise<boolean>;
	};
	if (typeof panelApi.openIFrameToPanel === 'function') {
		void panelApi.openIFrameToPanel(
			'litz-studio-panel',
			'/iframe/index.html',
			ESYS_PanelPosition.BOTTOM,
			'litz-studio' as unknown as ESYS_PanelTab,
			{ title: 'Litz 仿真器', closeButton: true },
		).then((ok) => {
			if (!ok)
				openSimulator();
		}).catch(() => {
			openSimulator();
		});
	}
	else {
		eda.sys_Message.showToastMessage('当前 EDA 版本暂不支持底部停靠面板，已使用弹窗打开', ESYS_ToastMessageType.INFO, 3);
		openSimulator();
	}
}

export function openCustomParts(): void {
	openSimulator();
	setTimeout(() => {
		eda.sys_MessageBus.publish('litz:open-modal', { modal: 'custom-parts' });
	}, 450);
}

export function syncSchematic(): void {
	ensureMessageBus();
	void syncFromActiveSchematic().then(() => {
		eda.sys_Message.showToastMessage('已同步原理图到 Litz 仿真器', ESYS_ToastMessageType.SUCCESS, 2);
	});
}

export function bindSelectedPart(): void {
	ensureMessageBus();
	void (async () => {
		const selectedIds = await eda.sch_SelectControl.getAllSelectedPrimitives_PrimitiveId();
		if (!selectedIds || selectedIds.length === 0) {
			eda.sys_Message.showToastMessage('请先在原理图中选中一个器件', ESYS_ToastMessageType.WARNING, 3);
			return;
		}

		const targetId = selectedIds[0];
		const comp = await eda.sch_PrimitiveComponent.get(targetId);
		if (!comp) {
			eda.sys_Message.showToastMessage('选中的图元不是原理图器件', ESYS_ToastMessageType.WARNING, 3);
			return;
		}

		const designator = (comp.getState_Designator() ?? '').trim() || targetId;
		const existing = comp.getState_OtherProperty() ?? {};
		const currentPart = String(
			existing['Litz Part'] ?? existing.LitzPart ?? existing.litz_part ?? '',
		).trim();

		eda.sys_Dialog.showInputDialog(
			`为器件 ${designator} 设置 Litz Part ID（留空则清除）：`,
			'常用示例：litz-led / litz-pushbutton / litz-opamp / litz-sn76489 / litz-crystal / board-esp32-c3-devkitm-1',
			`绑定 Litz Part · ${designator}`,
			'text',
			currentPart,
			{ placeholder: '如 litz-opamp 或 board-esp32-c3-devkitm-1' },
			(value: string | undefined) => {
				if (value === undefined)
					return;
				const nextVal = String(value).trim();
				void (async () => {
					const nextProps = { ...existing };
					if (nextVal) {
						nextProps['Litz Part'] = nextVal;
					}
					else {
						delete nextProps['Litz Part'];
					}
					await eda.sch_PrimitiveComponent.modify(targetId, { otherProperty: nextProps });
					await syncFromActiveSchematic();
					eda.sys_Message.showToastMessage(
						nextVal ? `${designator} 已绑定为 ${nextVal}` : `已清除 ${designator} 的 Litz Part`,
						ESYS_ToastMessageType.SUCCESS,
						2,
					);
				})().catch((err) => {
					eda.sys_Message.showToastMessage(
						`写入属性失败：${err instanceof Error ? err.message : String(err)}`,
						ESYS_ToastMessageType.ERROR,
						4,
					);
				});
			},
		);
	})().catch((err) => {
		eda.sys_Message.showToastMessage(
			`读取选中器件失败：${err instanceof Error ? err.message : String(err)}`,
			ESYS_ToastMessageType.ERROR,
			4,
		);
	});
}

export function highlightUnmapped(): void {
	ensureMessageBus();
	void (async () => {
		const snapshot = await extractActiveSchematic();
		const mapped = mapSchematicToLitz(snapshot);
		if (mapped.unmapped.length === 0) {
			await clearCrossProbeMarkers();
			eda.sys_Message.showToastMessage(
				`全部 ${mapped.mapped.length} 个器件均已映射`,
				ESYS_ToastMessageType.SUCCESS,
				3,
			);
			return;
		}
		const ids = mapped.unmapped.map(u => u.primitiveId);
		await crossProbeComponents(ids, { zoom: true, color: { r: 251, g: 191, b: 36, alpha: 0.9 } });
		const names = mapped.unmapped.map(u => u.designator).join(', ');
		eda.sys_Message.showToastMessage(
			`已高亮 ${ids.length} 个未映射器件：${names}`,
			ESYS_ToastMessageType.INFO,
			4,
		);
	})().catch((err) => {
		eda.sys_Message.showToastMessage(
			`检查失败：${err instanceof Error ? err.message : String(err)}`,
			ESYS_ToastMessageType.ERROR,
			4,
		);
	});
}

export function runHealthCheck(): void {
	ensureMessageBus();
	const report = runHealthCheckOnCanvas();
	if (!report) {
		eda.sys_Message.showToastMessage('请先打开 Litz 仿真面板并启动一次仿真', ESYS_ToastMessageType.WARNING, 3);
		return;
	}
	const { errors, warnings } = report.summary;
	if (errors === 0 && warnings === 0) {
		eda.sys_Message.showToastMessage('电路健康检查通过：未发现电气应力或 PI/SI 异常', ESYS_ToastMessageType.SUCCESS, 3);
	}
	else {
		eda.sys_Message.showToastMessage(
			`健康检查发现 ${errors} 个错误、${warnings} 个警告，已在画布与面板标出`,
			errors > 0 ? ESYS_ToastMessageType.ERROR : ESYS_ToastMessageType.WARNING,
			4,
		);
	}
}

function connectBridgeUrl(raw: string): void {
	let wsUrl = raw.trim();
	let token = '';
	try {
		const parsed = new URL(wsUrl);
		token = parsed.searchParams.get('token') ?? '';
		if (!token && parsed.hash.startsWith('#')) {
			const hashParams = new URLSearchParams(parsed.hash.slice(1));
			token = hashParams.get('token') ?? '';
			parsed.hash = '';
		}
		parsed.searchParams.delete('token');
		wsUrl = parsed.toString();
	}
	catch {
		// keep raw
	}
	connectCliBridge(wsUrl, token);
	eda.sys_Message.showToastMessage(`正在连接 ${wsUrl}...`, ESYS_ToastMessageType.INFO, 2);
}

export function connectMcpPrompt(): void {
	ensureMessageBus();
	eda.sys_Dialog.showInputDialog(
		'输入本地 MCP 中继 WebSocket 地址（默认端口 4193）：',
		'配合 @litz-sim/litz_easyeda_mcp 使用，AI Agent 可直接读取/修改原理图、跑仿真与健康检查。',
		'连接本地 MCP 中继',
		'text',
		'ws://127.0.0.1:4193/ws',
		{ placeholder: 'ws://127.0.0.1:4193/ws' },
		(value: string | undefined) => {
			if (!value)
				return;
			connectBridgeUrl(String(value));
		},
	);
}

export function connectCliPrompt(): void {
	ensureMessageBus();
	eda.sys_Dialog.showInputDialog(
		'输入 `litz connect editor` 输出的 WebSocket 地址（可附带 ?token=...）：',
		'连接后可在本地 CLI 编译固件并推送至 EasyEDA Pro。',
		'连接 Litz CLI Bridge',
		'text',
		'ws://127.0.0.1:4190',
		{ placeholder: 'ws://127.0.0.1:4190' },
		(value: string | undefined) => {
			if (!value)
				return;
			connectBridgeUrl(String(value));
		},
	);
}

export function about(): void {
	eda.sys_Dialog.showInformationMessage(
		eda.sys_I18n.text(
			'Litz for EasyEDA Pro v',
			undefined,
			undefined,
			extensionConfig.version,
		),
		eda.sys_I18n.text('About Litz'),
	);
}
