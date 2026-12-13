#!/usr/bin/env node
import { EasyEdaMcpBridge } from './bridge.js';
import { startMcpStdioServer } from './mcpStdio.js';

function parseArgs(argv: string[]): { host: string; port: number; token: string; help: boolean } {
	let host = process.env.LITZ_EASYEDA_WS_HOST || '127.0.0.1';
	let port = Number.parseInt(process.env.LITZ_EASYEDA_WS_PORT || '4193', 10);
	let token = process.env.LITZ_EASYEDA_TOKEN || '';
	let help = false;

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '-h' || arg === '--help') {
			help = true;
		}
		else if (arg === '--host' && argv[i + 1]) {
			host = argv[++i];
		}
		else if (arg === '--port' && argv[i + 1]) {
			const parsed = Number.parseInt(argv[++i], 10);
			if (Number.isFinite(parsed) && parsed > 0)
				port = parsed;
		}
		else if (arg === '--token' && argv[i + 1]) {
			token = argv[++i];
		}
	}

	return { host, port, token, help };
}

async function main(): Promise<void> {
	const opts = parseArgs(process.argv.slice(2));
	if (opts.help) {
		process.stderr.write(
			[
				'Usage: litz-easyeda-mcp [options]',
				'',
				'Options:',
				'  --host <host>    WebSocket bind host (default: 127.0.0.1, env: LITZ_EASYEDA_WS_HOST)',
				'  --port <port>    WebSocket bind port (default: 4193, env: LITZ_EASYEDA_WS_PORT)',
				'  --token <token>  Optional auth token (env: LITZ_EASYEDA_TOKEN)',
				'  -h, --help       Show this help',
			].join('\n') + '\n',
		);
		process.exit(0);
	}

	const bridge = new EasyEdaMcpBridge({
		host: opts.host,
		port: opts.port,
		token: opts.token,
	});
	await bridge.start();
	const stopStdio = startMcpStdioServer(bridge);

	const shutdown = async () => {
		stopStdio();
		await bridge.stop();
		process.exit(0);
	};
	process.on('SIGINT', () => {
		void shutdown();
	});
	process.on('SIGTERM', () => {
		void shutdown();
	});
}

void main().catch((err) => {
	process.stderr.write(`[litz-easyeda-mcp] fatal: ${err instanceof Error ? err.message : String(err)}\n`);
	process.exit(1);
});
