import assert from 'node:assert/strict';
import test from 'node:test';
import { WebSocket } from 'ws';
import { EasyEdaMcpBridge } from '../dist/bridge.js';
import { createMcpMessageHandler } from '../dist/mcpStdio.js';
import { MCP_TOOLS } from '../dist/tools.js';

test('MCP stdio handler responds to initialize, tools/list, and disconnected error cleanly', async () => {
	const bridge = new EasyEdaMcpBridge({ port: 0, onLog: () => {} });
	await bridge.start();
	try {
		const handle = createMcpMessageHandler(bridge);

		const initRes = await handle({
			jsonrpc: '2.0',
			id: 1,
			method: 'initialize',
			params: { protocolVersion: '2024-11-05' },
		});
		assert.equal((initRes?.result as { protocolVersion: string }).protocolVersion, '2024-11-05');

		const listRes = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
		const tools = (listRes?.result as { tools: typeof MCP_TOOLS }).tools;
		assert.equal(tools.length, 9);
		assert.ok(tools.some(t => t.name === 'read_schematic'));

		const disconnectedRes = await handle({
			jsonrpc: '2.0',
			id: 3,
			method: 'tools/call',
			params: { name: 'read_schematic', arguments: {} },
		});
		const discResult = disconnectedRes?.result as { isError?: boolean; content: Array<{ text: string }> };
		assert.equal(discResult.isError, true);
		assert.match(discResult.content[0].text, /not connected/i);
	}
	finally {
		await bridge.stop();
	}
});

test('Bridge forwards mcp.request to connected EasyEDA Pro client and returns mcp.response', async () => {
	const bridge = new EasyEdaMcpBridge({ port: 0, token: 'secret-123', onLog: () => {} });
	await bridge.start();

	const ws = new WebSocket(bridge.wsUrl, ['litz', 'secret-123']);
	let gotHello = false;

	try {
		await new Promise<void>((resolve, reject) => {
			ws.on('error', reject);
			ws.on('message', (data) => {
				const msg = JSON.parse(String(data)) as Record<string, unknown>;
				if (msg.type === 'hello') {
					gotHello = true;
					resolve();
					return;
				}
				if (msg.type === 'mcp.request') {
					if (msg.method === 'read_schematic') {
						ws.send(JSON.stringify({
							type: 'mcp.response',
							id: msg.id,
							result: { componentCount: 3, netCount: 2 },
						}));
					}
					else if (msg.method === 'get_health_report') {
						ws.send(JSON.stringify({
							type: 'mcp.response',
							id: msg.id,
							error: '仿真未启动',
						}));
					}
				}
			});
		});

		assert.equal(gotHello, true);
		assert.equal(bridge.isConnected, true);

		const handle = createMcpMessageHandler(bridge);
		const okRes = await handle({
			jsonrpc: '2.0',
			id: 10,
			method: 'tools/call',
			params: { name: 'read_schematic', arguments: {} },
		});
		const okContent = (okRes?.result as { content: Array<{ text: string }> }).content[0].text;
		assert.deepEqual(JSON.parse(okContent), { componentCount: 3, netCount: 2 });

		const errRes = await handle({
			jsonrpc: '2.0',
			id: 11,
			method: 'tools/call',
			params: { name: 'get_health_report', arguments: {} },
		});
		const errResult = errRes?.result as { isError?: boolean; content: Array<{ text: string }> };
		assert.equal(errResult.isError, true);
		assert.match(errResult.content[0].text, /仿真未启动/);
	}
	finally {
		ws.close();
		await bridge.stop();
	}
});
