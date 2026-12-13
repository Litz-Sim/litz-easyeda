import type { Readable, Writable } from 'node:stream';
import readline from 'node:readline';
import type { EasyEdaMcpBridge } from './bridge.js';
import { MCP_TOOLS } from './tools.js';

interface JsonRpcRequest {
	jsonrpc?: string;
	id?: string | number | null;
	method?: string;
	params?: Record<string, unknown>;
}

export interface McpStdioOptions {
	input?: Readable;
	output?: Writable;
	serverName?: string;
	serverVersion?: string;
}

export function createMcpMessageHandler(
	bridge: EasyEdaMcpBridge,
	options: Pick<McpStdioOptions, 'serverName' | 'serverVersion'> = {},
) {
	const serverName = options.serverName ?? '@litz-sim/litz_easyeda_mcp';
	const serverVersion = options.serverVersion ?? '0.1.0';

	return async function handleJsonRpc(req: JsonRpcRequest): Promise<Record<string, unknown> | null> {
		const id = req.id;
		const method = req.method ?? '';

		// Notifications have no id and expect no response
		if (id === undefined || id === null) {
			return null;
		}

		try {
			switch (method) {
				case 'initialize': {
					const clientProtocol = typeof req.params?.protocolVersion === 'string'
						? req.params.protocolVersion
						: '2024-11-05';
					return {
						jsonrpc: '2.0',
						id,
						result: {
							protocolVersion: clientProtocol,
							capabilities: {
								tools: {},
							},
							serverInfo: {
								name: serverName,
								version: serverVersion,
							},
						},
					};
				}

				case 'ping': {
					return { jsonrpc: '2.0', id, result: {} };
				}

				case 'tools/list': {
					return {
						jsonrpc: '2.0',
						id,
						result: {
							tools: MCP_TOOLS,
						},
					};
				}

				case 'tools/call': {
					const name = String(req.params?.name ?? '').trim();
					const args = (req.params?.arguments && typeof req.params.arguments === 'object')
						? (req.params.arguments as Record<string, unknown>)
						: {};
					if (!name) {
						return {
							jsonrpc: '2.0',
							id,
							error: { code: -32602, message: 'Missing tool name' },
						};
					}
					if (!MCP_TOOLS.some(t => t.name === name)) {
						return {
							jsonrpc: '2.0',
							id,
							error: { code: -32601, message: `Unknown tool: ${name}` },
						};
					}

					try {
						const result = await bridge.callTool(name, args);
						return {
							jsonrpc: '2.0',
							id,
							result: {
								content: [
									{
										type: 'text',
										text: JSON.stringify(result ?? null, null, 2),
									},
								],
							},
						};
					}
					catch (err) {
						return {
							jsonrpc: '2.0',
							id,
							result: {
								isError: true,
								content: [
									{
										type: 'text',
										text: err instanceof Error ? err.message : String(err),
									},
								],
							},
						};
					}
				}

				default: {
					return {
						jsonrpc: '2.0',
						id,
						error: { code: -32601, message: `Method not found: ${method}` },
					};
				}
			}
		}
		catch (err) {
			return {
				jsonrpc: '2.0',
				id,
				error: {
					code: -32603,
					message: err instanceof Error ? err.message : String(err),
				},
			};
		}
	};
}

export function startMcpStdioServer(bridge: EasyEdaMcpBridge, options: McpStdioOptions = {}): () => void {
	const input = options.input ?? process.stdin;
	const output = options.output ?? process.stdout;
	const handle = createMcpMessageHandler(bridge, options);

	const rl = readline.createInterface({ input, crlfDelay: Infinity });
	rl.on('line', (line) => {
		const trimmed = line.trim();
		if (!trimmed)
			return;
		let parsed: JsonRpcRequest;
		try {
			parsed = JSON.parse(trimmed) as JsonRpcRequest;
		}
		catch {
			output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
			return;
		}
		void handle(parsed).then((res) => {
			if (res)
				output.write(`${JSON.stringify(res)}\n`);
		});
	});

	return () => {
		rl.close();
	};
}
