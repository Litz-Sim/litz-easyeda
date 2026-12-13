/**
 * MicroPython / CircuitPython runtime helpers ported from Litz Editor:
 *   - Entry file resolution (`main.py` / `code.py`)
 *   - Raw-REPL filesystem bootstrap (`storageBootstrap` + `rawPaste`)
 *   - Staging traffic filter (`afterStaging`)
 */

export type RuntimeMode = 'native' | 'micropython' | 'circuitpython';

export interface ProgramFile {
	name: string;
	text: string;
}

export function pythonEntry(runtime: RuntimeMode): string | null {
	if (runtime === 'micropython')
		return 'main.py';
	if (runtime === 'circuitpython')
		return 'code.py';
	return null;
}

export function defaultPythonTemplate(runtime: RuntimeMode): string {
	if (runtime === 'circuitpython') {
		return [
			'import time',
			'',
			'print("Hello from CircuitPython")',
			'',
			'while True:',
			'    time.sleep(1)',
			'',
		].join('\n');
	}
	return [
		'import time',
		'',
		'print("Hello from MicroPython")',
		'',
		'while True:',
		'    time.sleep(1)',
		'',
	].join('\n');
}

export function findEntry(runtime: RuntimeMode, files: ProgramFile[]): string | null {
	if (runtime === 'micropython') {
		return files.some(file => file.name === 'main.py') ? 'main.py' : null;
	}
	if (runtime === 'circuitpython') {
		if (files.some(file => file.name === 'code.py'))
			return 'code.py';
		if (files.some(file => file.name === 'main.py'))
			return 'main.py';
	}
	return null;
}

function quote(text: string): string {
	return JSON.stringify(text);
}

export function storageBootstrap(
	_runtime: RuntimeMode,
	files: ProgramFile[],
	entry: string,
): string {
	const writes = files
		.map(file => `_litz_write(${quote(file.name)}, ${quote(file.text)})`)
		.join('\n');
	return [
		'def _litz_mkdir(path):',
		'    import os',
		'    cur = ""',
		'    for part in path.split("/")[:-1]:',
		'        cur = part if not cur else cur + "/" + part',
		'        try:',
		'            os.mkdir(cur)',
		'        except OSError:',
		'            pass',
		'',
		'def _litz_write(name, text):',
		'    _litz_mkdir(name)',
		'    f = open(name, "w")',
		'    f.write(text)',
		'    f.close()',
		'',
		writes,
		'',
		`# ${entry} is now on the board.`,
		'',
	].join('\n');
}

export const RUN_MARKER = '__litz_run__';

export function afterStaging(text: string): string | null {
	const markers = [
		'MPY: soft reboot',
		'soft reboot',
		'soft reload',
		'Code done running',
		RUN_MARKER,
	];
	let end = -1;
	for (const marker of markers) {
		const at = text.lastIndexOf(marker);
		if (at !== -1)
			end = Math.max(end, at + marker.length);
	}
	return end === -1 ? null : text.slice(end).replace(/^\r?\n/, '');
}

export function restartCommand(runtime: RuntimeMode): string {
	return runtime === 'circuitpython'
		? 'import supervisor; supervisor.reload()\r\n'
		: 'import machine; machine.soft_reset()\r\n';
}

export function rawPaste(
	runtime: RuntimeMode,
	bootstrap: string,
	chip: string | null,
	entry: string,
): string {
	if (runtime === 'micropython' && chip === 'rp2040') {
		const run = `print(${JSON.stringify(RUN_MARKER)}); exec(open(${JSON.stringify(entry)}).read())`;
		return `\x03\x01${bootstrap}\x04${run}\x04`;
	}
	return `\x03\x01${bootstrap}\x04\x02${restartCommand(runtime)}`;
}
