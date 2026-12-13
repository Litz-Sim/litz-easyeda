import { WebSocket, WebSocketServer } from 'ws';

export interface BridgeOptions {
	host?: string;
	port?: number;
	token?: string;
	version?: string;
	onLog?: (msg: string) => void;
}

interface PendingMcpCall {
	resolve: (value: unknown) => void;
	reject: (err: Error) => void;
	timer: ReturnType<typeof setTimeout>;
}

export class EasyEdaMcpBridge {
	private host: string;
	private requestedPort: number;
	private token: string;
	private version: string;
	private onLog: (msg: string) => void;
	private wss: WebSocketServer | null = null;
	private activeSocket: WebSocket | null = null;
	private seq = 0;
	private pending = new Map<string, PendingMcpCall>();

	constructor(options: BridgeOptions = {}) {
		this.host = options.host ?? '127.0.0.1';
		this.requestedPort = options.port ?? 4193;
		this.token = (options.token ?? '').trim();
		this.version = options.version ?? '0.1.0';
		this.onLog = options.onLog ?? (msg => process.stderr.write(`[litz-easyeda-mcp] ${msg}\n`));
	}

	get port(): number {
		const addr = this.wss?.address();
		if (addr && typeof addr === 'object')
			return addr.port;
		return this.requestedPort;
	}

	get wsUrl(): string {
		return `ws://${this.host}:${this.port}/ws`;
	}

	get isConnected(): boolean {
		return this.activeSocket !== null && this.activeSocket.readyState === WebSocket.OPEN;
	}

	async start(): Promise<void> {
		if (this.wss)
			return;

		this.wss = new WebSocketServer({
			host: this.host,
			port: this.requestedPort,
			handleProtocols: (protocols) => {
				if (this.token && !protocols.has(this.token))
					return false;
				return protocols.has('litz') ? 'litz' : (protocols.values().next().value ?? 'litz');
			},
		});

		this.wss.on('connection', (ws) => {
			if (this.activeSocket && this.activeSocket !== ws) {
				try {
					this.activeSocket.close(1000, 'replaced by newer EasyEDA Pro connection');
				}
				catch {
					// ignore
				}
			}
			this.activeSocket = ws;
			this.onLog(`EasyEDA Pro connected (${this.wsUrl})`);

			ws.send(JSON.stringify({
				type: 'hello',
				version: this.version,
				project: 'easyeda-mcp',
				boards: [],
			}));

			ws.on('message', (data) => {
				this.handleMessage(String(data));
			});

			ws.on('close', () => {
				if (this.activeSocket === ws) {
					this.activeSocket = null;
					this.rejectAll('EasyEDA Pro disconnected');
					this.onLog('EasyEDA Pro disconnected');
				}
			});

			ws.on('error', (err) => {
				this.onLog(`WebSocket error: ${err.message}`);
			});
		});

		await new Promise<void>((resolve, reject) => {
			const onError = (err: Error) => {
				this.wss?.off('listening', onListening);
				reject(err);
			};
			const onListening = () => {
				this.wss?.off('error', onError);
				resolve();
			};
			this.wss!.once('error', onError);
			this.wss!.once('listening', onListening);
		});

		this.onLog(`WebSocket bridge listening at ${this.wsUrl}`);
	}

	async stop(): Promise<void> {
		this.rejectAll('Bridge stopped');
		if (this.activeSocket) {
			try {
				this.activeSocket.close(1000, 'server shutdown');
			}
			catch {
				// ignore
			}
			this.activeSocket = null;
		}
		if (this.wss) {
			await new Promise<void>(resolve => this.wss!.close(() => resolve()));
			this.wss = null;
		}
	}

	async callTool(method: string, params: Record<string, unknown> = {}, timeoutMs = 30_000): Promise<unknown> {
		if (!this.isConnected || !this.activeSocket) {
			throw new Error(
				`EasyEDA Pro is not connected. Open Litz Studio in EasyEDA Pro -> Tools/CLI tab -> connect to ${this.wsUrl}`,
			);
		}
		this.seq += 1;
		const id = `mcp-${this.seq}`;
		return new Promise<unknown>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(`EasyEDA Pro MCP tool timed out (${timeoutMs}ms): ${method}`));
			}, timeoutMs);
			this.pending.set(id, { resolve, reject, timer });
			this.activeSocket!.send(JSON.stringify({
				type: 'mcp.request',
				id,
				method,
				params,
			}));
		});
	}

	private handleMessage(raw: string): void {
		let msg: Record<string, unknown>;
		try {
			msg = JSON.parse(raw) as Record<string, unknown>;
		}
		catch {
			return;
		}

		const type = String(msg.type ?? '');
		if (type === 'ping') {
			this.activeSocket?.send(JSON.stringify({ type: 'pong' }));
			return;
		}

		if (type === 'mcp.response') {
			const id = String(msg.id ?? '');
			const pending = this.pending.get(id);
			if (!pending)
				return;
			this.pending.delete(id);
			clearTimeout(pending.timer);
			if (msg.error !== undefined && msg.error !== null && msg.error !== '') {
				pending.reject(new Error(String(msg.error)));
			}
			else {
				pending.resolve(msg.result);
			}
		}
	}

	private rejectAll(reason: string): void {
		for (const p of this.pending.values()) {
			clearTimeout(p.timer);
			p.reject(new Error(reason));
		}
		this.pending.clear();
	}
}
