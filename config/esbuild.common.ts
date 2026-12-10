import type esbuild from 'esbuild';

export default {
	entryPoints: {
		index: './src/index',
	},
	entryNames: '[name]',
	assetNames: '[name]',
	bundle: true, // 用于内部方法调用，请勿修改
	minify: false, // 用于内部方法调用，请勿修改
	loader: {},
	outdir: './dist/',
	sourcemap: undefined,
	platform: 'browser', // 用于内部方法调用，请勿修改
	format: 'iife', // 用于内部方法调用，请勿修改
	globalName: 'edaEsbuildExportName', // 用于内部方法调用，请勿修改
	treeShaking: true,
	ignoreAnnotations: true,
	define: {
		'import.meta.url': '"https://litz.local/dist/index.js"',
	},
	banner: {
		js: 'var URL = globalThis.URL || function(u, b) { this.href = b ? String(b).replace(/[^/]+$/, "") + String(u) : String(u); this.protocol = ""; };',
	},
	external: ['node:fs/promises'],
} satisfies Parameters<(typeof esbuild)['build']>[0];
