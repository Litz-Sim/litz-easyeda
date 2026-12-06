/**
 * Litz for EasyEDA — extension entry.
 *
 * The editor process only registers menus and opens the simulator iframe.
 * Everything that runs the Litz engine lives in /iframe, where browser APIs
 * (WebAssembly, workers, canvas) are available.
 */
import extensionConfig from '../extension.json' with { type: 'json' };

const SIMULATOR_WIDTH = 960;
const SIMULATOR_HEIGHT = 640;

// eslint-disable-next-line unused-imports/no-unused-vars
export function activate(status?: 'onStartupFinished', arg?: string): void {}

export function openSimulator(): void {
	eda.sys_IFrame.openIFrame('/iframe/index.html', SIMULATOR_WIDTH, SIMULATOR_HEIGHT);
}

export function about(): void {
	eda.sys_Dialog.showInformationMessage(
		eda.sys_I18n.text(
			'Litz for EasyEDA v',
			undefined,
			undefined,
			extensionConfig.version,
		),
		eda.sys_I18n.text('About Litz'),
	);
}
