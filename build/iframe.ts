import path from 'node:path';
import process from 'node:process';
import { build } from 'esbuild';
import fs from 'fs-extra';

const root = path.join(import.meta.dirname, '..');
const iframe = path.join(root, 'iframe');

async function main(): Promise<void> {
	await build({
		entryPoints: [path.join(iframe, 'src/main.ts')],
		bundle: true,
		format: 'esm',
		platform: 'browser',
		target: 'es2020',
		outfile: path.join(iframe, 'app.js'),
		// The engine imports node:fs only behind a file: URL, which never
		// happens in the extension iframe; leave it out of the browser bundle.
		external: ['node:fs/promises'],
		logLevel: 'warning',
	});

	await fs.copy(
		path.join(root, 'node_modules/@litz-sim/litz/litz_wasm.wasm'),
		path.join(iframe, 'litz_wasm.wasm'),
	);
	await fs.copy(
		path.join(root, 'assets/blinky.diagram.json'),
		path.join(iframe, 'blinky.diagram.json'),
	);
	await fs.copy(path.join(root, 'assets/blinky.bin'), path.join(iframe, 'blinky.bin'));

	console.log('Iframe bundle ready: iframe/app.js');
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
