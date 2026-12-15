import type { CachedPartRule } from '../../src/cache';
import type { MappedComponentSummary, UnmappedComponentSummary } from '../../src/mapper';
import type { PartPackageSummary } from '../../src/partPackages';
import { LITZ_BUILTIN_CATALOG, suggestPinMap } from '../../src/catalog';
import { arrayBufferToBase64, sendCmd, setStatus } from './bridge';

const btnOpenCustomParts = document.querySelector<HTMLButtonElement>('#btn-open-custom-parts')!;
const badgeUnmappedEl = document.querySelector<HTMLSpanElement>('#badge-unmapped')!;
const mapperSummaryEl = document.querySelector<HTMLSpanElement>('#mapper-summary')!;
const btnMapperCustomParts = document.querySelector<HTMLButtonElement>('#btn-mapper-custom-parts')!;
const mapperListEl = document.querySelector<HTMLDivElement>('#mapper-list')!;

const cpModalEl = document.querySelector<HTMLDivElement>('#custom-part-modal')!;
const cpImportZip = document.querySelector<HTMLInputElement>('#cp-import-zip')!;
const cpImportFile = document.querySelector<HTMLInputElement>('#cp-import-file')!;
const cpExportBtn = document.querySelector<HTMLButtonElement>('#cp-export-btn')!;
const cpCloseBtn = document.querySelector<HTMLButtonElement>('#cp-close-btn')!;
const cpSearchInput = document.querySelector<HTMLInputElement>('#cp-search')!;
const cpNewBtn = document.querySelector<HTMLButtonElement>('#cp-new-btn')!;
const cpListEl = document.querySelector<HTMLDivElement>('#cp-list')!;
const cpForm = document.querySelector<HTMLFormElement>('#cp-form')!;
const cpKeyInput = document.querySelector<HTMLInputElement>('#cp-key')!;
const cpTypeInput = document.querySelector<HTMLInputElement>('#cp-type')!;
const cpTypePresets = document.querySelector<HTMLDataListElement>('#cp-type-presets')!;
const cpKindSelect = document.querySelector<HTMLSelectElement>('#cp-kind')!;
const cpFallbackSelect = document.querySelector<HTMLSelectElement>('#cp-fallback')!;
const cpPinMapInput = document.querySelector<HTMLInputElement>('#cp-pinmap')!;
const cpAutoPinmapBtn = document.querySelector<HTMLButtonElement>('#cp-auto-pinmap')!;
const cpSpiceInput = document.querySelector<HTMLTextAreaElement>('#cp-spice')!;
const cpNoteInput = document.querySelector<HTMLInputElement>('#cp-note')!;
const cpHubUrlInput = document.querySelector<HTMLInputElement>('#cp-hub-url')!;
const cpHubInstallBtn = document.querySelector<HTMLButtonElement>('#cp-hub-install')!;
const cpResetBtn = document.querySelector<HTMLButtonElement>('#cp-reset-btn')!;

let cachedCustomParts: CachedPartRule[] = [];
let cachedPartPackages: PartPackageSummary[] = [];
let selectedCustomPartKey = '';
let latestUnmapped: UnmappedComponentSummary[] = [];
let currentCustomTargetPins: Array<{ number: string; name: string }> = [];
let lastMapperRenderKey = '';
let lastCustomPartsRenderKey = '';

function formatPinMapText(pinMap?: Record<string, string>): string {
	if (!pinMap)
		return '';
	return Object.entries(pinMap).map(([k, v]) => `${k}=${v}`).join(', ');
}

function parsePinMapText(raw: string): Record<string, string> | undefined {
	const out: Record<string, string> = {};
	for (const seg of raw.split(/[,;\n]/)) {
		const trimmed = seg.trim();
		if (!trimmed)
			continue;
		const eqIdx = trimmed.indexOf('=');
		if (eqIdx <= 0)
			continue;
		const k = trimmed.slice(0, eqIdx).trim();
		const v = trimmed.slice(eqIdx + 1).trim();
		if (k && v)
			out[k] = v;
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

function resetCustomPartForm(prefillKey = '', prefillNote = '', pins: Array<{ number: string; name: string }> = []): void {
	selectedCustomPartKey = prefillKey;
	currentCustomTargetPins = pins;
	cpKeyInput.value = prefillKey;
	cpTypeInput.value = '';
	cpKindSelect.value = 'analog';
	cpFallbackSelect.value = '';
	cpPinMapInput.value = '';
	cpSpiceInput.value = '';
	cpNoteInput.value = prefillNote;
}

function loadCustomPartIntoForm(rule: CachedPartRule): void {
	selectedCustomPartKey = rule.key;
	cpKeyInput.value = rule.key;
	cpTypeInput.value = rule.litzType;
	cpKindSelect.value = rule.kind;
	cpFallbackSelect.value = rule.fallback ?? '';
	cpPinMapInput.value = formatPinMapText(rule.pinMap);
	cpSpiceInput.value = rule.vendorSpice?.libraryText ?? '';
	cpNoteInput.value = rule.note ?? '';
	lastCustomPartsRenderKey = '';
	renderCustomPartsList();
}

export function updateCustomPartsState(parts: CachedPartRule[], packages: PartPackageSummary[]): number {
	cachedCustomParts = parts;
	cachedPartPackages = packages;
	return parts.length + packages.length;
}

export function renderCustomPartsList(): void {
	const q = cpSearchInput.value.trim().toLowerCase();
	const totalCount = cachedCustomParts.length + cachedPartPackages.length;
	btnOpenCustomParts.textContent = `Custom Part (${totalCount})`;

	const key = `${JSON.stringify(cachedCustomParts)}|${JSON.stringify(cachedPartPackages)}|${selectedCustomPartKey}|${q}`;
	if (key === lastCustomPartsRenderKey)
		return;
	lastCustomPartsRenderKey = key;

	const items = cachedCustomParts.filter(item =>
		!q || item.key.toLowerCase().includes(q) || item.litzType.toLowerCase().includes(q) || (item.note ?? '').toLowerCase().includes(q),
	);
	const pkgs = cachedPartPackages.filter(pkg =>
		!q || pkg.name.toLowerCase().includes(q) || pkg.types.some(t => t.toLowerCase().includes(q)),
	);

	cpListEl.innerHTML = '';
	for (const pkg of pkgs) {
		const row = document.createElement('div');
		row.className = 'cp-item';
		row.style.borderLeft = '3px solid var(--accent)';
		const head = document.createElement('div');
		head.className = 'cp-item-head';
		head.innerHTML = `<span>📦 ${pkg.name}</span>`;
		const delBtn = document.createElement('button');
		delBtn.type = 'button';
		delBtn.className = 'danger';
		delBtn.style.cssText = 'padding:1px 6px;font-size:10px;';
		delBtn.textContent = '卸载';
		delBtn.addEventListener('click', () => sendCmd({ cmd: 'remove-part-package', name: pkg.name }));
		head.appendChild(delBtn);
		row.appendChild(head);

		const meta = document.createElement('div');
		meta.className = 'cp-item-meta';
		meta.textContent = `${pkg.types.join(', ')}${pkg.spiceLabels.length ? ' · SPICE' : ''}`;
		row.appendChild(meta);
		cpListEl.appendChild(row);
	}

	if (items.length === 0 && pkgs.length === 0) {
		cpListEl.innerHTML = '<div class="card-detail" style="padding:6px;">暂无匹配的 Custom Part，可点击右上角「导入 Part 包 (.zip)」或右侧新建。</div>';
		return;
	}
	for (const item of items) {
		const row = document.createElement('div');
		row.className = `cp-item ${item.key === selectedCustomPartKey ? 'active' : ''}`;
		row.addEventListener('click', () => loadCustomPartIntoForm(item));

		const head = document.createElement('div');
		head.className = 'cp-item-head';
		head.innerHTML = `<span>${item.key}</span>`;
		const delBtn = document.createElement('button');
		delBtn.type = 'button';
		delBtn.className = 'danger';
		delBtn.style.cssText = 'padding:1px 6px;font-size:10px;';
		delBtn.textContent = '删除';
		delBtn.addEventListener('click', (ev) => {
			ev.stopPropagation();
			sendCmd({ cmd: 'delete-custom-part', cacheKey: item.key });
			if (selectedCustomPartKey === item.key)
				resetCustomPartForm();
		});
		head.appendChild(delBtn);
		row.appendChild(head);

		const tags = [item.kind, item.litzType];
		if (item.vendorSpice)
			tags.push('SPICE');
		else if (item.fallback)
			tags.push(item.fallback);
		const meta = document.createElement('div');
		meta.className = 'cp-item-meta';
		meta.textContent = tags.join(' · ');
		row.appendChild(meta);
		cpListEl.appendChild(row);
	}
}

export function openCustomPartModal(prefill?: { key?: string; note?: string; pins?: Array<{ number: string; name: string }> }): void {
	cpModalEl.classList.add('open');
	if (prefill?.pins)
		currentCustomTargetPins = prefill.pins;
	if (prefill?.key) {
		const existing = cachedCustomParts.find(c => c.key === prefill.key.trim().toUpperCase());
		if (existing)
			loadCustomPartIntoForm(existing);
		else
			resetCustomPartForm(prefill.key, prefill.note ?? '', prefill.pins ?? []);
	}
	lastCustomPartsRenderKey = '';
	renderCustomPartsList();
}

export function closeCustomPartModal(): void {
	cpModalEl.classList.remove('open');
}

export function renderMapper(mapped: MappedComponentSummary[], unmapped: UnmappedComponentSummary[], customCount: number): void {
	latestUnmapped = unmapped;
	badgeUnmappedEl.textContent = String(unmapped.length);
	badgeUnmappedEl.className = `tab-badge ${unmapped.length > 0 ? 'warn' : ''}`;
	mapperSummaryEl.textContent = `已映射 ${mapped.length} 个 · 未映射 ${unmapped.length} 个 · Custom Part ${customCount} 条`;

	const key = `${JSON.stringify(mapped)}|${JSON.stringify(unmapped)}|${customCount}`;
	if (key === lastMapperRenderKey)
		return;
	lastMapperRenderKey = key;

	mapperListEl.innerHTML = '';
	for (const u of unmapped) {
		const card = document.createElement('div');
		card.className = 'card warn';
		const head = document.createElement('div');
		head.className = 'card-head';
		head.innerHTML = `<span>未映射 · ${u.designator} (${u.name})</span>`;
		const regBtn = document.createElement('button');
		regBtn.type = 'button';
		regBtn.textContent = '注册为 Custom Part';
		regBtn.addEventListener('click', () => {
			const k = u.lcscPart || u.manufacturerPart || u.name;
			sendCmd({ cmd: 'cross-probe', primitiveId: u.primitiveId });
			openCustomPartModal({ key: k, note: `${u.designator} (${u.footprint || u.name})`, pins: u.pins });
		});
		head.appendChild(regBtn);
		card.appendChild(head);

		const detail = document.createElement('div');
		detail.className = 'card-detail';
		detail.textContent = `LCSC: ${u.lcscPart || '无'} · 封装: ${u.footprint || '无'} · 引脚: ${u.pins.map(p => `${p.number}:${p.name}(${p.net || 'NC'})`).join(', ')}`;
		card.appendChild(detail);
		mapperListEl.appendChild(card);
	}

	if (mapped.length > 0) {
		const table = document.createElement('table');
		table.className = 'mini';
		const rows = mapped.map(m =>
			`<tr><td>${m.designator}</td><td>${m.litzType}</td><td>${m.source}</td><td>${m.lcscPart ?? '-'}</td></tr>`,
		).join('');
		table.innerHTML = `<thead><tr><th>位号</th><th>Litz 模型</th><th>来源</th><th>LCSC</th></tr></thead><tbody>${rows}</tbody>`;
		mapperListEl.appendChild(table);
	}
}

export function initPartsModal(): void {
	cpTypePresets.innerHTML = LITZ_BUILTIN_CATALOG
		.map(c => `<option value="${c.type}" label="${c.name} · ${c.description}"></option>`)
		.join('');

	btnOpenCustomParts.addEventListener('click', () => openCustomPartModal());
	btnMapperCustomParts.addEventListener('click', () => openCustomPartModal());

	cpCloseBtn.addEventListener('click', () => closeCustomPartModal());
	cpModalEl.addEventListener('click', (ev) => {
		if (ev.target === cpModalEl)
			closeCustomPartModal();
	});
	cpSearchInput.addEventListener('input', () => renderCustomPartsList());
	cpNewBtn.addEventListener('click', () => {
		resetCustomPartForm();
		lastCustomPartsRenderKey = '';
		renderCustomPartsList();
		cpKeyInput.focus();
	});
	cpResetBtn.addEventListener('click', () => resetCustomPartForm());

	cpAutoPinmapBtn.addEventListener('click', () => {
		const keyUpper = cpKeyInput.value.trim().toUpperCase();
		const matchedUnmapped = latestUnmapped.find(u =>
			u.lcscPart.toUpperCase() === keyUpper
			|| u.manufacturerPart.toUpperCase() === keyUpper
			|| u.name.toUpperCase() === keyUpper,
		);
		const pins = currentCustomTargetPins.length > 0 ? currentCustomTargetPins : (matchedUnmapped?.pins ?? []);
		if (pins.length === 0) {
			setStatus('请先从「器件映射」点击未映射器件的「注册为 Custom Part」，以获取引脚列表', true);
			return;
		}
		const suggested = suggestPinMap(cpTypeInput.value.trim(), pins);
		const formatted = formatPinMapText(suggested);
		if (!formatted) {
			setStatus('未能自动匹配到引脚，请确认器件类型或手动填写', true);
			return;
		}
		cpPinMapInput.value = formatted;
		setStatus(`已自动匹配 ${Object.keys(suggested).length} 个引脚`);
	});

	cpHubInstallBtn.addEventListener('click', () => {
		const url = cpHubUrlInput.value.trim();
		if (!url) {
			setStatus('请输入 Litz Hub Part 包 .zip URL', true);
			return;
		}
		sendCmd({ cmd: 'install-hub-part', url });
	});

	cpForm.addEventListener('submit', (e) => {
		e.preventDefault();
		const key = cpKeyInput.value.trim();
		if (!key)
			return;
		sendCmd({
			cmd: 'register-part',
			cacheKey: key,
			litzType: cpTypeInput.value.trim() || 'litz-custom',
			kind: cpKindSelect.value,
			fallback: cpFallbackSelect.value || undefined,
			pinMap: parsePinMapText(cpPinMapInput.value),
			spiceText: cpSpiceInput.value.trim() || undefined,
			note: cpNoteInput.value.trim() || undefined,
		});
		selectedCustomPartKey = key.toUpperCase();
	});

	cpExportBtn.addEventListener('click', () => sendCmd({ cmd: 'export-cache' }));

	cpImportZip.addEventListener('change', async () => {
		const file = cpImportZip.files?.[0];
		if (!file)
			return;
		const base64 = arrayBufferToBase64(await file.arrayBuffer());
		sendCmd({ cmd: 'install-part-package', name: file.name, base64 });
		cpImportZip.value = '';
	});

	cpImportFile.addEventListener('change', async () => {
		const file = cpImportFile.files?.[0];
		if (!file)
			return;
		const jsonText = await file.text();
		sendCmd({ cmd: 'import-cache', jsonText });
		cpImportFile.value = '';
	});
}
