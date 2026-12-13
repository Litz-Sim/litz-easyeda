/**
 * Parse the attach URL printed by `litz connect-editor`.
 */
export function parseAttachUrl(rawText: string, fallbackAuth = ''): { url: string; token: string } | null {
	const address = /(?:wss?|https?):\/\/[^\s#]+/i.exec(rawText)?.[0];
	if (!address)
		return null;
	let url = address;
	if (url.startsWith('https://'))
		url = `wss://${url.slice('https://'.length)}`;
	else if (url.startsWith('http://'))
		url = `ws://${url.slice('http://'.length)}`;

	let parsed: URL;
	try {
		parsed = new URL(url);
	}
	catch {
		return null;
	}

	const idx = rawText.indexOf(address);
	const rest = rawText.slice(idx >= 0 ? idx + address.length : 0);
	const hashVal = /#([^\s#]+)/.exec(rest)?.[1];
	const codeVal = /(?:^|[\s:])([0-9a-f]{4}(?:-[0-9a-f]{4}){3})(?=\s|$)/i.exec(rawText)?.[1];
	const queryVal = parsed.searchParams.get('token');
	const token = (hashVal ?? codeVal ?? queryVal ?? fallbackAuth).trim();

	if (!parsed.pathname || parsed.pathname === '/')
		parsed.pathname = '/ws';
	parsed.search = '';
	parsed.hash = '';
	return { url: parsed.toString(), token };
}
