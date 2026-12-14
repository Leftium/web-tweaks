export const CONFIG = {
	storageWidthKey: 'ytfw_panel_width',
	defaultWidth: 400,
	minWidth: 260,
	maxWidthRatio: 0.6,
	enableOnLoad: true,
	curtainColdMs: 2500,
	curtainBootMs: 800,
	curtainNavMs: 600,
	toggleCode: 'KeyW'
} as const;

export const DOCKABLE_ID_RE = /transcript|macro-markers|chapters|timeline/;
export const NON_DOCKABLE_ID_RE =
	/description|comment|chat|clip|product|shopping|merch|ads|info-panel|sponsor|playlist/;

export const SCROLL_KEYS = new Set([
	'PageDown',
	'PageUp',
	'Home',
	'End',
	'ArrowDown',
	'ArrowUp',
	' '
]);

export interface WatchRoute {
	isWatch: boolean;
	videoId: string | null;
}

export function parseWatchRoute(pathname: string, search: string): WatchRoute {
	const videoId =
		pathname === '/watch'
			? new URLSearchParams(search).get('v') || null
			: pathname.startsWith('/live/')
				? pathname.split('/')[2] || null
				: /^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)\/live\/?$/.test(pathname)
					? pathname
					: null;
	return { isWatch: Boolean(videoId), videoId };
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

export function extractTargetUrlFromNavDetail(detail: unknown, origin: string): URL | null {
	const detailObj = asRecord(detail);
	const endpoint = asRecord(detailObj?.endpoint);
	const commandMetadata = asRecord(endpoint?.commandMetadata);
	const webCommandMetadata = asRecord(commandMetadata?.webCommandMetadata);
	const raw =
		typeof detailObj?.url === 'string'
			? detailObj.url
			: typeof webCommandMetadata?.url === 'string'
				? webCommandMetadata.url
				: null;
	if (!raw) return null;
	try {
		return new URL(raw, origin);
	} catch {
		return null;
	}
}

export function parseSavedWidth(rawValue: string | null): number {
	if (!rawValue) return CONFIG.defaultWidth;
	const parsed = Number.parseInt(rawValue, 10);
	return Number.isFinite(parsed) && parsed > 0
		? Math.max(CONFIG.minWidth, parsed)
		: CONFIG.defaultWidth;
}

export function clampWidth(width: number, viewportWidth: number): number {
	if (viewportWidth <= 0) return Math.max(CONFIG.minWidth, width);
	const maxWidth = Math.max(CONFIG.minWidth, Math.floor(viewportWidth * CONFIG.maxWidthRatio));
	return Math.min(maxWidth, Math.max(CONFIG.minWidth, width));
}

export function classifyTargetId(targetId: string): 'dockable' | 'non-dockable' | 'unknown' {
	const lower = targetId.toLowerCase();
	if (DOCKABLE_ID_RE.test(lower)) return 'dockable';
	if (NON_DOCKABLE_ID_RE.test(lower)) return 'non-dockable';
	return 'unknown';
}

export interface PanelScrollGeometry {
	elTop: number;
	elBottom: number;
	elHeight: number;
	scTop: number;
	scBottom: number;
	scScrollTop: number;
	scClientHeight: number;
	block: ScrollLogicalPosition;
}

/**
 * Compute target scrollTop within a panel scroller for `scrollIntoView` interception.
 * Returns `null` when `block === 'nearest'` and the element is already fully visible.
 */
export function computePanelScrollTarget(geom: PanelScrollGeometry): number | null {
	const relTop = geom.elTop - geom.scTop + geom.scScrollTop;
	const bottomAligned = relTop - (geom.scClientHeight - geom.elHeight);

	let targetTop = relTop;
	if (geom.block === 'center') {
		targetTop = relTop - (geom.scClientHeight - geom.elHeight) / 2;
	} else if (geom.block === 'end') {
		targetTop = bottomAligned;
	} else if (geom.block === 'nearest') {
		if (geom.elTop < geom.scTop) targetTop = relTop;
		else if (geom.elBottom > geom.scBottom) targetTop = bottomAligned;
		else return null;
	}

	return Math.max(0, targetTop);
}
