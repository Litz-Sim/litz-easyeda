/**
 * Litz for EasyEDA Pro — extension entry.
 *
 * Runs the Litz WASM engine inside the extension host and streams oscilloscope,
 * LED/button, and UART state to the lightweight `/iframe/index.html` monitor
 * over `eda.sys_MessageBus`.
 */
import extensionConfig from '../extension.json' with { type: 'json' };
import {
	handleSimCmd,
	setHostFirmware,
	syncFromActiveSchematic,
	TOPIC_SIM_CMD,
} from './engine';
import { mapSchematicToLitz } from './mapper';
import { extractActiveSchematic } from './schematic';

const SIMULATOR_WIDTH = 760;
const SIMULATOR_HEIGHT = 540;

let busBound = false;

function ensureMessageBus(): void {
	if (busBound)
		return;
	busBound = true;

	eda.sys_MessageBus.subscribe(TOPIC_SIM_CMD, (msg: unknown) => {
		void handleSimCmd((msg ?? {}) as Parameters<typeof handleSimCmd>[0]);
	});
}

// eslint-disable-next-line unused-imports/no-unused-vars
export function activate(status?: 'onStartupFinished', arg?: string): void {
	ensureMessageBus();
}

export function openSimulator(): void {
	ensureMessageBus();
	eda.sys_IFrame.openIFrame('/iframe/index.html', SIMULATOR_WIDTH, SIMULATOR_HEIGHT);
	setTimeout(() => {
		void handleSimCmd({ cmd: 'ready' });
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
			'常用示例：litz-led / litz-pushbutton / litz-opamp / board-esp32-c3-devkitm-1',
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
			eda.sys_Message.showToastMessage(
				`全部 ${mapped.mapped.length} 个器件均已映射`,
				ESYS_ToastMessageType.SUCCESS,
				3,
			);
			return;
		}
		const ids = mapped.unmapped.map(u => u.primitiveId);
		eda.sch_SelectControl.clearSelected();
		await eda.sch_SelectControl.doSelectPrimitives(ids);
		const names = mapped.unmapped.map(u => u.designator).join(', ');
		eda.sys_Message.showToastMessage(
			`已选中 ${ids.length} 个未映射器件：${names}`,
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

export function loadFirmware(): void {
	ensureMessageBus();
	void (async () => {
		const file = await eda.sys_FileSystem.openReadFileDialog(['.bin', '.elf', '.uf2'], false);
		if (!file)
			return;
		const buf = await file.arrayBuffer();
		setHostFirmware(file.name, new Uint8Array(buf));
		eda.sys_Message.showToastMessage(`已加载固件：${file.name}`, ESYS_ToastMessageType.SUCCESS, 2);
	})().catch((err) => {
		eda.sys_Message.showToastMessage(
			`读取固件失败：${err instanceof Error ? err.message : String(err)}`,
			ESYS_ToastMessageType.ERROR,
			4,
		);
	});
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
