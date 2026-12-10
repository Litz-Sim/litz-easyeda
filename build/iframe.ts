import path from 'node:path';
import process from 'node:process';
import { build } from 'esbuild';
import fs from 'fs-extra';

const root = path.join(import.meta.dirname, '..');
const iframe = path.join(root, 'iframe');

async function main(): Promise<void> {
	const result = await build({
		entryPoints: [path.join(iframe, 'src/main.ts')],
		bundle: true,
		format: 'iife',
		platform: 'browser',
		target: 'es2020',
		minify: true,
		write: false,
		define: {
			'import.meta.url': '"https://litz.local/iframe/index.html"',
		},
		// The engine imports node:fs only behind a file: URL, which never
		// happens in the extension iframe; leave it out of the browser bundle.
		external: ['node:fs/promises'],
		logLevel: 'warning',
	});

	const jsCode = result.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
	const template = await fs.readFile(path.join(iframe, 'src/index.html'), 'utf8');
	const html = template.replace(
		'<script src="./app.js"></script>',
		() => `<script>\n${jsCode}\n</script>`,
	);
	await fs.writeFile(path.join(iframe, 'index.html'), html, 'utf8');

	await fs.copy(
		path.join(root, 'node_modules/@litz-sim/litz/litz_wasm.wasm'),
		path.join(iframe, 'litz_wasm.wasm'),
	);
	await fs.copy(
		path.join(root, 'assets/blinky.diagram.json'),
		path.join(iframe, 'blinky.diagram.json'),
	);
	await fs.copy(path.join(root, 'assets/blinky.bin'), path.join(iframe, 'blinky.bin'));

	console.log('Iframe bundle inlined into: iframe/index.html');
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
