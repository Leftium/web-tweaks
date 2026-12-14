export interface FormattedHrefParts {
	host: string;
	pathText: string;
	normalizedPath: string;
}

export function parseSearchParams(href: string | null, origin: string): URLSearchParams | null {
	if (!href) return null;
	try {
		const url = new URL(href, origin);
		if (url.pathname !== '/search') return null;
		return url.searchParams;
	} catch {
		return null;
	}
}

export function isWebParams(params: URLSearchParams | null): boolean {
	if (!params) return false;
	const udm = params.get('udm');
	return udm === '14' || udm === 'web';
}

export function isAllParams(params: URLSearchParams | null): boolean {
	if (!params) return false;
	return !params.get('udm') && !params.get('tbm');
}

export function buildFallbackWebHref(currentHref: string): string {
	const url = new URL(currentHref);
	url.searchParams.set('udm', '14');
	url.searchParams.delete('tbm');
	url.searchParams.delete('start');
	return url.pathname + url.search;
}

export function resolveTargetUrl(rawHref: string | null, origin: string): URL | null {
	if (!rawHref) return null;
	try {
		let url = new URL(rawHref, origin);
		if (/(?:^|\.)google\.[^/]+$/i.test(url.hostname) && url.pathname === '/url') {
			const nested = url.searchParams.get('url') || url.searchParams.get('q');
			if (nested) url = new URL(nested);
		}
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
		return url;
	} catch {
		return null;
	}
}

export function stripWww(host: string): string {
	return host.replace(/^www\.(?=[^/\s›]+\.[^/\s›]+)/i, '');
}

export function isCiteTextUrl(
	rawCiteText: string,
	hasBreadcrumbSpan: boolean | (() => boolean),
	targetUrl: URL | null
): boolean {
	const raw = rawCiteText.trim();
	if (!raw) return false;
	if (/^https?:\/\//i.test(raw) || /^www\./i.test(raw)) return true;
	if (typeof hasBreadcrumbSpan === 'function' ? hasBreadcrumbSpan() : hasBreadcrumbSpan)
		return true;
	if (targetUrl) {
		const bareHost = stripWww(targetUrl.hostname).toLowerCase();
		const lower = raw.toLowerCase();
		if (
			lower === bareHost ||
			lower.startsWith(`${bareHost}/`) ||
			lower.startsWith(`${bareHost} `) ||
			lower.startsWith(`${bareHost}›`)
		) {
			return true;
		}
	}
	return false;
}

export function simplifyUrlText(text: string, hasSpan: boolean): string {
	let val = text.replace(/^(\s*)(?:https?:\/\/)?(?:www\.(?=[^/\s›]+\.[^/\s›]+))?/i, '$1');
	if (!hasSpan) {
		val = val.replace(/\/+(\s*)$/, '$1');
	}
	return val;
}

export function formatHrefParts(targetUrl: URL): FormattedHrefParts {
	const host = stripWww(targetUrl.hostname);
	const segments = targetUrl.pathname
		.split('/')
		.filter(Boolean)
		.slice(0, 6)
		.map((seg) => {
			try {
				return decodeURIComponent(seg);
			} catch {
				return seg;
			}
		});
	const pathText = segments.length > 0 ? ` › ${segments.join(' › ')}` : '';
	return { host, pathText, normalizedPath: segments.join('/').toLowerCase() };
}

export function extractUniqueSiteExtra(
	siteName: string,
	normalizedPath: string,
	host: string
): string {
	if (!siteName) return '';
	const parts = siteName
		.split(/\s*·\s*/)
		.map((p) => p.trim())
		.filter(Boolean);
	if (parts.length < 2) return '';

	const extra = parts.slice(1).join(' · ');
	const extraNorm = extra.toLowerCase().replace(/^\/+/, '');
	if (!extraNorm) return '';
	if (normalizedPath.includes(extraNorm) || host.toLowerCase().includes(extraNorm)) {
		return '';
	}
	return extra;
}
