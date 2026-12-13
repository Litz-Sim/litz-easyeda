/**
 * Litz CLI `connect-editor` WebSocket bridge client.
 * Matches the Litz Hub / CLI EditorLink protocol:
 *   - Subprotocol: `['litz', token]`
 *   - Inbound: `hello`, `build.started`, `log`, `build.failed`, `artifact`, `error`, `mcp.request`
 *   - Outbound: `ping`, `build`, `projects.list`, `project.read`, `project.write`, `project.remove`, `mcp.response`
 */
import { parseAttachUrl } from './attachUrl.ts';

export interface EditorLinkArtifact {
	name: string;
	sha256: string;
	size: number;
	board?: string;
	url: string;
	bytes?: Uint8Array;
}

export interface EditorLinkProject {
	key: string;
	name: string;
	size: number;
	modified: number;
}

export interface EditorLinkStatus {
	state: 'disconnected' | 'connecting' | 'connected' | 'error';
	url: string;
	version?: string;
	project?: string;
	library?: string;
	boards?: string[];
	building?: boolean;
	lastError?: string;
}

export interface EditorLinkCallbacks {
	onStatus: (status: EditorLinkStatus) => void;
	onLog: (chunk: string) => void;
	onArtifact: (artifact: EditorLinkArtifact) => void;
	onMcpRequest?: (id: string | number, method: string, params: Record<string, unknown>) => Promise<unknown>;
}

interface PendingRpc {
	resolve: (msg: Record<string, unknown>) => void;
	reject: (err: Error) => void;
	timer: ReturnType<typeof setTimeout>;
}

const WS_ID = 'litz-editor-link';

export class EditorLinkClient {
	private status: EditorLinkStatus = { state: 'disconnected', url: '' };
	private authCode = '';
	private httpBase = '';
	private nativeWs: WebSocket | null = null;
	private pingTimer: ReturnType<typeof setInterval> | null = null;
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private wanted = false;
	private attempts = 0;
	private seq = 0;
	private pending = new Map<number, PendingRpc>();
	private callbacks: EditorLinkCallbacks;

	constructor(callbacks: EditorLinkCallbacks) {
		this.callbacks = callbacks;
	}

	getStatus(): EditorLinkStatus {
		return { ...this.status };
	}

	connect(rawInput: string, fallbackAuth = ''): void {
		const parsed = parseAttachUrl(rawInput.trim(), fallbackAuth);
		if (!parsed) {
			this.updateStatus({ state: 'error', url: rawInput.trim(), lastError: '无效的 connect-editor 地址' });
			return;
		}
		this.disconnect(false);
		this.wanted = true;
		this.attempts = 0;
		this.authCode = parsed.token;
		this.httpBase = parsed.url.replace(/^ws(s?):\/\//i, 'http$1://').replace(/\/ws$/, '').replace(/\/+$/, '');
		this.openSocket(parsed.url);
	}

	private openSocket(url: string): void {
		this.updateStatus({ state: 'connecting', url, lastError: undefined });
		const protocols = this.authCode ? ['litz', this.authCode] : ['litz'];

		if (typeof eda !== 'undefined' && eda?.sys_WebSocket) {
			try {
				eda.sys_WebSocket.register(
					WS_ID,
					url,
					(event: MessageEvent<unknown>) => {
						void this.handleRawMessage(String(event?.data ?? ''));
					},
					() => {
						this.attempts = 0;
						this.startPing();
					},
					protocols,
				);
				return;
			}
			catch (err) {
				this.updateStatus({
					state: 'error',
					url,
					lastError: err instanceof Error ? err.message : String(err),
				});
				return;
			}
		}

		if (typeof WebSocket !== 'undefined') {
			const ws = new WebSocket(url, protocols);
			this.nativeWs = ws;
			ws.onopen = () => {
				this.attempts = 0;
				this.startPing();
			};
			ws.onmessage = (ev) => {
				void this.handleRawMessage(String(ev.data ?? ''));
			};
			ws.onerror = () => {
				this.updateStatus({ state: 'error', url, lastError: 'WebSocket 连接失败' });
			};
			ws.onclose = () => {
				this.stopPing();
				this.rejectAll('连接已断开');
				if (this.wanted) {
					this.updateStatus({ state: 'disconnected', url, building: false });
					this.scheduleRetry(url);
				}
			};
		}
	}

	disconnect(clearWanted = true): void {
		if (clearWanted)
			this.wanted = false;
		if (this.retryTimer !== null) {
			clearTimeout(this.retryTimer);
			this.retryTimer = null;
		}
		this.stopPing();
		this.rejectAll('主动断开连接');
		if (typeof eda !== 'undefined' && eda?.sys_WebSocket) {
			try {
				eda.sys_WebSocket.close(WS_ID, 1000, 'client disconnect');
			}
			catch {
				// ignore
			}
		}
		if (this.nativeWs) {
			try {
				this.nativeWs.close(1000, 'client disconnect');
			}
			catch {
				// ignore
			}
			this.nativeWs = null;
		}
		if (clearWanted) {
			this.updateStatus({ state: 'disconnected', url: this.status.url, building: false });
		}
	}

	private scheduleRetry(url: string): void {
		if (!this.wanted || this.retryTimer !== null)
			return;
		const delay = Math.min(30_000, 1000 * 2 ** Math.min(this.attempts, 5));
		this.attempts += 1;
		this.retryTimer = setTimeout(() => {
			this.retryTimer = null;
			if (this.wanted)
				this.openSocket(url);
		}, delay);
	}

	triggerBuild(board?: string): void {
		if (this.status.state !== 'connected' || this.status.building)
			return;
		this.send({ type: 'build', board: board || null });
	}

	async listProjects(): Promise<EditorLinkProject[]> {
		const res = await this.request('projects.list');
		return Array.isArray(res.items) ? (res.items as EditorLinkProject[]) : [];
	}

	async readProject(name: string): Promise<string> {
		const res = await this.request('project.read', { name });
		return typeof res.text === 'string' ? res.text : '';
	}

	async writeProject(name: string, text: string): Promise<void> {
		await this.request('project.write', { name, text });
	}

	async removeProject(name: string): Promise<void> {
		await this.request('project.remove', { name });
	}

	request(type: string, body: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<Record<string, unknown>> {
		if (this.status.state !== 'connected') {
			return Promise.reject(new Error('CLI 尚未连接'));
		}
		this.seq += 1;
		const id = this.seq;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(`CLI 请求超时: ${type}`));
			}, timeoutMs);
			this.pending.set(id, { resolve, reject, timer });
			this.send({ ...body, type, id });
		});
	}

	send(payload: Record<string, unknown>): void {
		const raw = JSON.stringify(payload);
		if (this.nativeWs && this.nativeWs.readyState === WebSocket.OPEN) {
			this.nativeWs.send(raw);
			return;
		}
		if (typeof eda !== 'undefined' && eda?.sys_WebSocket) {
			try {
				eda.sys_WebSocket.send(WS_ID, raw);
			}
			catch {
				// ignore
			}
		}
	}

	private startPing(): void {
		this.stopPing();
		this.pingTimer = setInterval(() => {
			this.send({ type: 'ping' });
		}, 20_000);
	}

	private stopPing(): void {
		if (this.pingTimer !== null) {
			clearInterval(this.pingTimer);
			this.pingTimer = null;
		}
	}

	private rejectAll(reason: string): void {
		for (const p of this.pending.values()) {
			clearTimeout(p.timer);
			p.reject(new Error(reason));
		}
		this.pending.clear();
	}

	private updateStatus(patch: Partial<EditorLinkStatus>): void {
		this.status = { ...this.status, ...patch };
		this.callbacks.onStatus(this.getStatus());
	}

	private async handleRawMessage(raw: string): Promise<void> {
		if (!raw)
			return;
		let msg: Record<string, unknown>;
		try {
			msg = JSON.parse(raw) as Record<string, unknown>;
		}
		catch {
			return;
		}

		if (typeof msg.id === 'number') {
			const p = this.pending.get(msg.id);
			if (p) {
				this.pending.delete(msg.id);
				clearTimeout(p.timer);
				if (msg.type === 'error')
					p.reject(new Error(String(msg.message ?? 'CLI error')));
				else
					p.resolve(msg);
				return;
			}
		}

		const type = String(msg.type ?? '');
		switch (type) {
			case 'hello': {
				this.updateStatus({
					state: 'connected',
					version: String(msg.version ?? ''),
					project: String(msg.project ?? 'projs'),
					library: typeof msg.library === 'string' ? msg.library : undefined,
					boards: Array.isArray(msg.boards) ? msg.boards.map(String) : [],
					building: false,
					lastError: undefined,
				});
				break;
			}
			case 'build.started': {
				this.updateStatus({ building: true });
				break;
			}
			case 'log': {
				if (typeof msg.chunk === 'string') {
					this.callbacks.onLog(msg.chunk);
				}
				break;
			}
			case 'build.failed': {
				const errMsg = String(msg.message ?? '构建失败');
				this.updateStatus({ building: false, lastError: errMsg });
				this.callbacks.onLog(`\n[build.failed] ${errMsg}\n`);
				break;
			}
			case 'artifact': {
				this.updateStatus({ building: false });
				const sha256 = String(msg.sha256 ?? '');
				const relUrl = String(msg.url ?? `/artifact/${sha256}`);
				const fullUrl = relUrl.startsWith('http') ? relUrl : `${this.httpBase}${relUrl}`;
				const artifact: EditorLinkArtifact = {
					name: String(msg.name ?? 'firmware.bin'),
					sha256,
					size: Number(msg.size ?? 0),
					board: typeof msg.board === 'string' ? msg.board : undefined,
					url: fullUrl,
				};
				try {
					const headers: Record<string, string> = {};
					if (this.authCode)
						headers.Authorization = `Bearer ${this.authCode}`;
					const resp = await fetch(fullUrl, { cache: 'no-store', headers });
					if (resp.ok) {
						artifact.bytes = new Uint8Array(await resp.arrayBuffer());
					}
				}
				catch (err) {
					this.callbacks.onLog(`[artifact fetch err] ${err instanceof Error ? err.message : String(err)}\n`);
				}
				this.callbacks.onArtifact(artifact);
				break;
			}
			case 'error': {
				const errMsg = String(msg.message ?? '未知错误');
				this.updateStatus({ lastError: errMsg });
				break;
			}
			case 'mcp.request': {
				const reqId = (msg.id ?? '') as string | number;
				const method = String(msg.method ?? '');
				const params = (msg.params && typeof msg.params === 'object' ? msg.params : {}) as Record<string, unknown>;
				if (!this.callbacks.onMcpRequest) {
					this.send({ type: 'mcp.response', id: reqId, error: 'MCP bridge not bound' });
					return;
				}
				try {
					const result = await this.callbacks.onMcpRequest(reqId, method, params);
					this.send({ type: 'mcp.response', id: reqId, result });
				}
				catch (err) {
					this.send({
						type: 'mcp.response',
						id: reqId,
						error: err instanceof Error ? err.message : String(err),
					});
				}
				break;
			}
		}
	}
}
