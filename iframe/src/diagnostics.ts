import type { DecodeRecord, FidelityAc } from '@litz-sim/litz';
import type { DcOpSummary, DebugSnapshot, ParametricSweepResult, SimStatePayload } from '../../src/engine';
import type { HealthReport } from '../../src/health';
import type { MappedComponentSummary } from '../../src/mapper';
import type { MonteCarloReport, ScopeFftReport, ScopeMathReport } from '../../src/wasmAbi';
import { sendCmd, setStatus } from './bridge';

const decoderForm = document.querySelector<HTMLFormElement>('#decoder-form')!;
const decoderSpecInput = document.querySelector<HTMLInputElement>('#decoder-spec')!;
const decodeListEl = document.querySelector<HTMLDivElement>('#decode-list')!;
const badgeDecodeEl = document.querySelector<HTMLSpanElement>('#badge-decode')!;
const badgeHealthEl = document.querySelector<HTMLSpanElement>('#badge-health')!;

const debugBoardSelect = document.querySelector<HTMLSelectElement>('#debug-board-select')!;
const debugStepBtn = document.querySelector<HTMLButtonElement>('#debug-step-btn')!;
const debugRunBtn = document.querySelector<HTMLButtonElement>('#debug-run-btn')!;
const debugBpInput = document.querySelector<HTMLInputElement>('#debug-bp-input')!;
const debugBpAddBtn = document.querySelector<HTMLButtonElement>('#debug-bp-add')!;
const debugBpClearBtn = document.querySelector<HTMLButtonElement>('#debug-bp-clear')!;
const debugMemInput = document.querySelector<HTMLInputElement>('#debug-mem-input')!;
const debugMemBtn = document.querySelector<HTMLButtonElement>('#debug-mem-btn')!;
const debugRegsEl = document.querySelector<HTMLPreElement>('#debug-regs')!;
const debugDisasmEl = document.querySelector<HTMLPreElement>('#debug-disasm')!;

const btnRunHealth = document.querySelector<HTMLButtonElement>('#btn-run-health')!;
const btnRunHealthDrc = document.querySelector<HTMLButtonElement>('#btn-run-health-drc')!;
const btnDcOp = document.querySelector<HTMLButtonElement>('#btn-dc-op')!;
const btnSpiceDeck = document.querySelector<HTMLButtonElement>('#btn-spice-deck')!;
const btnExportBom = document.querySelector<HTMLButtonElement>('#btn-export-bom')!;
const parasiticSummaryEl = document.querySelector<HTMLSpanElement>('#parasitic-summary')!;
const acDriveInput = document.querySelector<HTMLInputElement>('#ac-drive')!;
const acProbeInput = document.querySelector<HTMLInputElement>('#ac-probe')!;
const acStartInput = document.querySelector<HTMLInputElement>('#ac-start')!;
const acStopInput = document.querySelector<HTMLInputElement>('#ac-stop')!;
const acSweepSelect = document.querySelector<HTMLSelectElement>('#ac-sweep')!;
const btnRunAc = document.querySelector<HTMLButtonElement>('#btn-run-ac')!;
const paramTargetSelect = document.querySelector<HTMLSelectElement>('#param-target')!;
const paramValuesInput = document.querySelector<HTMLInputElement>('#param-values')!;
const btnRunParam = document.querySelector<HTMLButtonElement>('#btn-run-param')!;
const fftProbeInput = document.querySelector<HTMLInputElement>('#fft-probe')!;
const fftSizeSelect = document.querySelector<HTMLSelectElement>('#fft-size')!;
const fftHannToggle = document.querySelector<HTMLInputElement>('#fft-hann')!;
const btnRunFft = document.querySelector<HTMLButtonElement>('#btn-run-fft')!;
const mathLeftInput = document.querySelector<HTMLInputElement>('#math-left')!;
const mathOpSelect = document.querySelector<HTMLSelectElement>('#math-op')!;
const mathRightInput = document.querySelector<HTMLInputElement>('#math-right')!;
const btnRunMath = document.querySelector<HTMLButtonElement>('#btn-run-math')!;
const mcPointInput = document.querySelector<HTMLInputElement>('#mc-point')!;
const mcRunsInput = document.querySelector<HTMLInputElement>('#mc-runs')!;
const mcTolInput = document.querySelector<HTMLInputElement>('#mc-tol')!;
const btnRunMc = document.querySelector<HTMLButtonElement>('#btn-run-mc')!;
const bodeCanvas = document.querySelector<HTMLCanvasElement>('#bode-canvas')!;
const healthContentEl = document.querySelector<HTMLDivElement>('#health-content')!;

let lastDecodesKey = '';
let lastHealthRenderKey = '';
let lastDebugRenderKey = '';
let lastParamTargetKey = '';
let dcOpHighlighted = false;

export function renderDecodes(decodes: DecodeRecord[]): void {
	badgeDecodeEl.textContent = String(decodes.length);
	const key = JSON.stringify(decodes);
	if (key === lastDecodesKey)
		return;
	lastDecodesKey = key;

	if (decodes.length === 0) {
		decodeListEl.innerHTML = '<div class="card-detail">暂无协议解码器，可在上方添加 UART / I2C / SPI 解码规则。</div>';
		return;
	}
	decodeListEl.innerHTML = '';
	for (const d of decodes) {
		const card = document.createElement('div');
		card.className = 'card';
		const framesHtml = d.frames.slice(-12).map(f =>
			`<tr><td>${(f.at / 1e6).toFixed(3)} ms</td><td>${f.text}</td><td>${f.error ? String(f.error) : 'OK'}</td></tr>`,
		).join('');
		card.innerHTML = `
			<div class="card-head"><span>${d.kind.toUpperCase()} · ${d.name}</span><span class="card-detail">${d.spec}</span></div>
			<table class="mini"><thead><tr><th>时间</th><th>数据</th><th>状态</th></tr></thead><tbody>${framesHtml || '<tr><td colspan="3">等待总线帧…</td></tr>'}</tbody></table>
		`;
		decodeListEl.appendChild(card);
	}
}

export function renderDebugTab(debug: DebugSnapshot, boards: SimStatePayload['boards']): void {
	const key = `${JSON.stringify(debug)}|${boards.map(b => b.id).join(',')}`;
	if (key === lastDebugRenderKey)
		return;
	lastDebugRenderKey = key;

	if (debugBoardSelect.options.length !== boards.length)
		debugBoardSelect.innerHTML = boards.map(b => `<option value="${b.id}">${b.id} (${b.name})</option>`).join('');
	if (debug.boardId && debugBoardSelect.value !== debug.boardId)
		debugBoardSelect.value = debug.boardId;

	if (!debug.available) {
		debugRegsEl.textContent = '当前板卡不支持在线调试或仿真未启动。';
		debugDisasmEl.textContent = '';
		return;
	}

	const pcStr = debug.pc !== null ? `0x${(debug.pc >>> 0).toString(16).padStart(8, '0')}` : '-';
	const bpsStr = debug.breakpoints.map(bp => `0x${(bp >>> 0).toString(16)}`).join(', ') || '无';
	const regLines = [`PC = ${pcStr} · Stop = ${debug.stopWord ?? '-'} · 断点: ${bpsStr}`, ''];
	for (let i = 0; i < debug.registers.length; i += 4) {
		const row = debug.registers
			.slice(i, i + 4)
			.map((v, j) => `x${String(i + j).padEnd(2, ' ')}=0x${(v >>> 0).toString(16).padStart(8, '0')}`)
			.join('  ');
		regLines.push(row);
	}
	if (debug.memoryHex)
		regLines.push('', `Memory @ 0x${debug.memoryAddr.toString(16)}:`, debug.memoryHex);
	debugRegsEl.textContent = regLines.join('\n');
	debugDisasmEl.textContent = debug.disassembly || '(无反汇编)';
}

function drawBodePlot(acSweep?: FidelityAc | null, parametricAc?: ParametricSweepResult | null): void {
	const seriesList: Array<{ label: string; hz: number[]; magnitude: number[] }> = [];
	if (parametricAc && parametricAc.series.length > 0)
		seriesList.push(...parametricAc.series);
	else if (acSweep && acSweep.hz.length > 1)
		seriesList.push({ label: 'AC 幅频响应', hz: acSweep.hz, magnitude: acSweep.magnitude });

	if (seriesList.length === 0) {
		bodeCanvas.classList.remove('visible');
		return;
	}
	bodeCanvas.classList.add('visible');
	const rect = bodeCanvas.getBoundingClientRect();
	const dpr = window.devicePixelRatio || 1;
	const w = Math.max(240, Math.floor((rect.width || 500) * dpr));
	const h = Math.max(150, Math.floor((rect.height || 170) * dpr));
	if (bodeCanvas.width !== w || bodeCanvas.height !== h) {
		bodeCanvas.width = w;
		bodeCanvas.height = h;
	}
	const ctx = bodeCanvas.getContext('2d');
	if (!ctx)
		return;

	ctx.fillStyle = '#0f1110';
	ctx.fillRect(0, 0, w, h);

	const padL = 44 * dpr;
	const padR = 14 * dpr;
	const padT = 18 * dpr;
	const padB = 22 * dpr;
	const plotW = Math.max(40, w - padL - padR);
	const plotH = Math.max(40, h - padT - padB);

	const toDb = (mag: number) => 20 * Math.log10(Math.max(1e-6, mag));
	let minHz = Infinity;
	let maxHz = -Infinity;
	let minDbVal = -40;
	let maxDbVal = 6;
	for (const s of seriesList) {
		for (const f of s.hz) {
			if (f > 0) {
				if (f < minHz)
					minHz = f;
				if (f > maxHz)
					maxHz = f;
			}
		}
		for (const mag of s.magnitude) {
			const db = toDb(mag);
			if (db < minDbVal)
				minDbVal = db;
			if (db > maxDbVal)
				maxDbVal = db;
		}
	}
	const minLog = Math.log10(Math.max(1, Number.isFinite(minHz) ? minHz : 1));
	const maxLog = Math.log10(Math.max(10, Number.isFinite(maxHz) ? maxHz : 10));
	const logSpan = Math.max(0.5, maxLog - minLog);

	const minDb = Math.floor(minDbVal / 10) * 10;
	const maxDb = Math.ceil(maxDbVal / 10) * 10;
	const dbSpan = Math.max(10, maxDb - minDb);

	ctx.strokeStyle = '#222723';
	ctx.fillStyle = '#8b9487';
	ctx.font = `${9.5 * dpr}px ui-monospace, monospace`;

	for (let db = minDb; db <= maxDb; db += 20) {
		const y = padT + ((maxDb - db) / dbSpan) * plotH;
		ctx.beginPath();
		ctx.moveTo(padL, y);
		ctx.lineTo(w - padR, y);
		ctx.stroke();
		ctx.fillText(`${db}dB`, 4 * dpr, y + 3 * dpr);
	}

	for (let dec = Math.ceil(minLog); dec <= Math.floor(maxLog); dec++) {
		const x = padL + ((dec - minLog) / logSpan) * plotW;
		ctx.beginPath();
		ctx.moveTo(x, padT);
		ctx.lineTo(x, h - padB);
		ctx.stroke();
		const f = 10 ** dec;
		const lbl = f >= 1e6 ? `${f / 1e6}M` : f >= 1e3 ? `${f / 1e3}k` : `${f}`;
		ctx.fillText(`${lbl}Hz`, x - 10 * dpr, h - 6 * dpr);
	}

	const colors = ['#4ade80', '#60a5fa', '#fbbf24', '#f472b6', '#a78bfa', '#2dd4bf'];
	seriesList.forEach((s, idx) => {
		const color = colors[idx % colors.length];
		ctx.strokeStyle = color;
		ctx.lineWidth = 1.6 * dpr;
		ctx.beginPath();
		let started = false;
		for (let i = 0; i < s.hz.length && i < s.magnitude.length; i++) {
			const f = s.hz[i];
			if (f <= 0)
				continue;
			const x = padL + ((Math.log10(f) - minLog) / logSpan) * plotW;
			const y = padT + ((maxDb - toDb(s.magnitude[i])) / dbSpan) * plotH;
			if (!started) {
				ctx.moveTo(x, y);
				started = true;
			}
			else {
				ctx.lineTo(x, y);
			}
		}
		ctx.stroke();
		ctx.fillStyle = color;
		ctx.fillText(s.label, padL + (idx * 105) * dpr, 12 * dpr);
	});
}

export function syncParametricTargetOptions(mapped: MappedComponentSummary[]): void {
	const sweepable = mapped.filter(m => m.kind === 'passive' || /resistor|capacitor|inductor/i.test(m.litzType));
	const key = sweepable.map(m => `${m.litzId}:${m.designator}`).join('|');
	if (key === lastParamTargetKey)
		return;
	lastParamTargetKey = key;
	paramTargetSelect.innerHTML = '<option value="">选参数器件</option>';
	for (const m of sweepable) {
		const opt = document.createElement('option');
		opt.value = m.litzId;
		opt.textContent = `${m.designator} (${m.litzType.replace('litz-', '')})`;
		paramTargetSelect.appendChild(opt);
	}
}

export function renderHealth(
	health: HealthReport | null,
	parasiticsCount: number,
	spiceDeck?: string,
	acSweep?: FidelityAc | null,
	parametricAc?: ParametricSweepResult | null,
	dcOp?: DcOpSummary | null,
	scopeFft?: ScopeFftReport | null,
	scopeMath?: ScopeMathReport | null,
	monteCarlo?: MonteCarloReport | null,
): void {
	parasiticSummaryEl.textContent = parasiticsCount > 0 ? `已注入 ${parasiticsCount} 条 PCB RLC 寄生网络` : '';
	dcOpHighlighted = Boolean(dcOp?.highlighted);
	btnDcOp.classList.toggle('active', dcOpHighlighted);

	const totalAlerts = health ? health.summary.errors + health.summary.warnings : 0;
	badgeHealthEl.textContent = String(totalAlerts);
	badgeHealthEl.className = `tab-badge ${health && health.summary.errors > 0 ? 'err' : totalAlerts > 0 ? 'warn' : ''}`;

	const renderKey = JSON.stringify({ health, spiceDeck, acSweep, parametricAc, dcOp, scopeFft, scopeMath, monteCarlo });
	if (renderKey === lastHealthRenderKey)
		return;
	lastHealthRenderKey = renderKey;

	drawBodePlot(acSweep, parametricAc);

	if (!health && !spiceDeck && !dcOp && !scopeFft && !scopeMath && !monteCarlo) {
		healthContentEl.innerHTML = '<div class="card-detail">运行仿真后将自动采集工作点、电流功耗与 PI/SI 健康状态。</div>';
		return;
	}

	healthContentEl.innerHTML = '';
	if (scopeFft) {
		const card = document.createElement('div');
		card.className = 'card';
		card.innerHTML = `<div class="card-head"><span>FFT 频谱 (${scopeFft.fftSize} 点 · ${Math.round(scopeFft.sampleRateHz)} Hz)</span><span class="card-detail">基波 ${scopeFft.fundamentalHz.toFixed(1)} Hz (${scopeFft.fundamentalMagDb.toFixed(1)} dBV) · THD ${scopeFft.thdPercent.toFixed(2)}% (${scopeFft.thdDb.toFixed(1)} dB) · DC ${scopeFft.dcVolts.toFixed(3)}V · RMS ${scopeFft.rmsVolts.toFixed(3)}V</span></div>`;
		const topBins = [...scopeFft.bins].sort((a, b) => b.magVolts - a.magVolts).slice(0, 8);
		if (topBins.length > 0) {
			const table = document.createElement('table');
			table.className = 'mini';
			const rows = topBins.map(b => `<tr><td>${b.hz.toFixed(1)} Hz</td><td>${b.magVolts.toFixed(4)} V</td><td>${b.magDbv.toFixed(1)} dBV</td><td>${b.phaseDeg.toFixed(1)}°</td></tr>`).join('');
			table.innerHTML = `<thead><tr><th>频率</th><th>幅值</th><th>dBV</th><th>相位</th></tr></thead><tbody>${rows}</tbody>`;
			card.appendChild(table);
		}
		healthContentEl.appendChild(card);
	}
	if (scopeMath) {
		const card = document.createElement('div');
		card.className = 'card';
		const st = scopeMath.stats;
		card.innerHTML = `<div class="card-head"><span>波形数学统计 (${st.count} 采样)</span><span class="card-detail">Min ${st.min.toFixed(3)}V · Max ${st.max.toFixed(3)}V · Vpp ${st.peakToPeak.toFixed(3)}V · Mean ${st.mean.toFixed(3)}V · RMS ${st.rms.toFixed(3)}V</span></div>`;
		healthContentEl.appendChild(card);
	}
	if (monteCarlo) {
		const card = document.createElement('div');
		card.className = 'card';
		card.innerHTML = `<div class="card-head"><span>蒙特卡洛容差分析 (${monteCarlo.runs} 次)</span><span class="card-detail">基准 ${monteCarlo.baseline.toFixed(3)}V · 均值 ${monteCarlo.mean.toFixed(3)}V · σ ${monteCarlo.stdDev.toFixed(4)}V · [P5, P95] [${monteCarlo.p5.toFixed(3)}, ${monteCarlo.p95.toFixed(3)}]V · [Min, Max] [${monteCarlo.min.toFixed(3)}, ${monteCarlo.max.toFixed(3)}]V</span></div>`;
		healthContentEl.appendChild(card);
	}
	if (spiceDeck) {
		const pre = document.createElement('pre');
		pre.className = 'term';
		pre.style.cssText = 'border:1px solid var(--line);background:#0f1110;max-height:110px;';
		pre.textContent = spiceDeck;
		healthContentEl.appendChild(pre);
	}

	if (dcOp && dcOp.nodes.length > 0) {
		const card = document.createElement('div');
		card.className = 'card';
		card.innerHTML = `<div class="card-head"><span>DC 直流工作点 (${dcOp.nodes.length} 节点)</span></div>`;
		const table = document.createElement('table');
		table.className = 'mini';
		const rows = dcOp.nodes.slice(0, 20).map(n => `<tr><td>${n.name}</td><td>${n.volts.toFixed(3)} V</td></tr>`).join('');
		table.innerHTML = `<thead><tr><th>节点</th><th>直流电压</th></tr></thead><tbody>${rows}</tbody>`;
		card.appendChild(table);
		healthContentEl.appendChild(card);
	}

	if (health) {
		for (const d of health.diagnostics) {
			const card = document.createElement('div');
			card.className = `card ${d.severity}`;
			const head = document.createElement('div');
			head.className = 'card-head';
			head.innerHTML = `<span>${d.title}</span>`;

			const btns = document.createElement('div');
			btns.style.display = 'flex';
			btns.style.gap = '4px';
			if (d.primitiveId) {
				const probeBtn = document.createElement('button');
				probeBtn.type = 'button';
				probeBtn.textContent = '定位器件';
				probeBtn.addEventListener('click', () => sendCmd({ cmd: 'cross-probe', primitiveId: d.primitiveId }));
				btns.appendChild(probeBtn);
			}
			if (d.action) {
				const act = d.action;
				const wbBtn = document.createElement('button');
				wbBtn.type = 'button';
				wbBtn.className = 'primary';
				wbBtn.textContent = act.label;
				wbBtn.addEventListener('click', () => sendCmd({
					cmd: 'apply-writeback',
					primitiveId: act.primitiveId,
					designator: act.designator,
					newValue: act.newValue,
				}));
				btns.appendChild(wbBtn);
			}
			head.appendChild(btns);
			card.appendChild(head);

			const detail = document.createElement('div');
			detail.className = 'card-detail';
			detail.textContent = d.detail;
			card.appendChild(detail);
			healthContentEl.appendChild(card);
		}

		if (health.readings.length > 0) {
			const table = document.createElement('table');
			table.className = 'mini';
			const rows = health.readings.slice(0, 30).map(r =>
				`<tr><td>${r.designator}</td><td>${r.litzType}</td><td>${r.voltageDiffV ?? '-'} V</td><td>${r.currentMa ?? '-'} mA</td><td>${r.powerMw ?? '-'} mW</td></tr>`,
			).join('');
			table.innerHTML = `<thead><tr><th>位号</th><th>模型</th><th>压差</th><th>电流</th><th>功耗</th></tr></thead><tbody>${rows}</tbody>`;
			healthContentEl.appendChild(table);
		}
	}
}

function parseSweepEndpoint(raw: string): { part: string; pin: string } | null {
	const s = raw.trim();
	const idx = s.indexOf(':');
	if (idx <= 0 || idx >= s.length - 1)
		return null;
	return { part: s.slice(0, idx).trim(), pin: s.slice(idx + 1).trim() };
}

export function initDiagnostics(): void {
	decoderForm.addEventListener('submit', (e) => {
		e.preventDefault();
		const spec = decoderSpecInput.value.trim();
		if (!spec)
			return;
		decoderSpecInput.value = '';
		sendCmd({ cmd: 'add-decoder', spec });
	});

	debugBoardSelect.addEventListener('change', () => sendCmd({ cmd: 'debug-select-board', boardId: debugBoardSelect.value }));
	debugStepBtn.addEventListener('click', () => sendCmd({ cmd: 'debug-step', boardId: debugBoardSelect.value }));
	debugRunBtn.addEventListener('click', () => sendCmd({ cmd: 'debug-run', boardId: debugBoardSelect.value }));
	debugBpAddBtn.addEventListener('click', () => {
		const raw = debugBpInput.value.trim();
		const addr = Number.parseInt(raw, raw.startsWith('0x') ? 16 : 10);
		if (Number.isFinite(addr))
			sendCmd({ cmd: 'debug-bp-add', boardId: debugBoardSelect.value, addr });
	});
	debugBpClearBtn.addEventListener('click', () => sendCmd({ cmd: 'debug-bp-clear', boardId: debugBoardSelect.value }));
	debugMemBtn.addEventListener('click', () => {
		const raw = debugMemInput.value.trim() || '0x3fc80000';
		const addr = Number.parseInt(raw, raw.startsWith('0x') ? 16 : 10);
		if (Number.isFinite(addr))
			sendCmd({ cmd: 'debug-mem', boardId: debugBoardSelect.value, addr });
	});

	btnRunHealth.addEventListener('click', () => sendCmd({ cmd: 'run-health' }));
	btnRunHealthDrc.addEventListener('click', () => sendCmd({ cmd: 'run-health-drc' }));
	btnDcOp.addEventListener('click', () => sendCmd({ cmd: 'highlight-dc-op', enabled: !dcOpHighlighted }));
	btnSpiceDeck.addEventListener('click', () => sendCmd({ cmd: 'get-spice-deck' }));
	btnExportBom.addEventListener('click', () => sendCmd({ cmd: 'export-bom-report' }));

	btnRunAc.addEventListener('click', () => {
		const drive = parseSweepEndpoint(acDriveInput.value);
		const probe = parseSweepEndpoint(acProbeInput.value);
		if (!drive || !probe) {
			setStatus('请输入有效的激励源与探测点 (格式 part:pin)', true);
			return;
		}
		sendCmd({
			cmd: 'run-ac-sweep',
			drivePart: drive.part,
			drivePin: drive.pin,
			probePart: probe.part,
			probePin: probe.pin,
			startHz: Number(acStartInput.value) || 10,
			stopHz: Number(acStopInput.value) || 1_000_000,
			points: 64,
			sweep: acSweepSelect.value as 'decade' | 'octave' | 'linear',
		});
	});

	btnRunParam.addEventListener('click', () => {
		const targetId = paramTargetSelect.value;
		const values = paramValuesInput.value.split(/[,;\s]+/).map(v => v.trim()).filter(Boolean);
		const drive = parseSweepEndpoint(acDriveInput.value);
		const probe = parseSweepEndpoint(acProbeInput.value);
		if (!targetId || values.length === 0 || !drive || !probe) {
			setStatus('参数扫描需先选择器件、输入步进值，并填写激励源与探测点 (part:pin)', true);
			return;
		}
		sendCmd({
			cmd: 'run-parametric-sweep',
			targetId,
			values,
			drivePart: drive.part,
			drivePin: drive.pin,
			probePart: probe.part,
			probePin: probe.pin,
			startHz: Number(acStartInput.value) || 10,
			stopHz: Number(acStopInput.value) || 1_000_000,
			points: 48,
			sweep: acSweepSelect.value as 'decade' | 'octave' | 'linear',
		});
	});

	btnRunFft.addEventListener('click', () => {
		const probe = fftProbeInput.value.trim();
		if (!probe) {
			setStatus('请输入要进行 FFT 分析的探针名或 part:pin', true);
			return;
		}
		sendCmd({
			cmd: 'run-scope-fft',
			probe,
			fftSize: Number(fftSizeSelect.value) || 1024,
			hannWindow: fftHannToggle.checked,
		});
	});

	btnRunMath.addEventListener('click', () => {
		const left = mathLeftInput.value.trim();
		const op = mathOpSelect.value as 'add' | 'sub' | 'mul' | 'div' | 'abs';
		const right = mathRightInput.value.trim();
		if (!left || (op !== 'abs' && !right)) {
			setStatus('请输入有效的波形数学探针', true);
			return;
		}
		sendCmd({
			cmd: 'run-scope-math',
			left,
			...(right ? { right } : {}),
			op,
		});
	});

	btnRunMc.addEventListener('click', () => {
		const ep = parseSweepEndpoint(mcPointInput.value);
		if (!ep) {
			setStatus('请输入有效的蒙特卡洛探测点 (格式 part:pin)', true);
			return;
		}
		sendCmd({
			cmd: 'run-monte-carlo',
			part: ep.part,
			pin: ep.pin,
			runs: Number(mcRunsInput.value) || 50,
			tolerancePct: Number(mcTolInput.value) || 5,
			gaussian: true,
		});
	});
}
