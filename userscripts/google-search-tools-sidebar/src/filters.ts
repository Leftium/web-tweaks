export interface PageState {
	udm: string;
	tbm: string;
	tbsRaw: string;
	lrRaw: string;
	tbs: Map<string, string>;
	isEligible: boolean;
	isImages: boolean;
	isNews: boolean;
	hasActiveFilter: boolean;
}

export interface LinkFilterParams {
	tbs: Map<string, string>;
	lr: string;
}

export type GroupKind =
	| 'actions'
	| 'stats'
	| 'empty'
	| 'size'
	| 'color'
	| 'type'
	| 'time'
	| 'rights'
	| 'matching'
	| 'sort'
	| 'duration'
	| 'quality'
	| 'captions'
	| 'source'
	| 'language'
	| 'other';

export interface GroupClassification {
	kind: GroupKind;
	order: number;
}

export interface TimePreset {
	code: string;
	label: string;
}

export interface PreAiPreset {
	code: string;
	cdMax: string;
	label: string;
	title: string;
}

export const INCOMPATIBLE_UDM = new Set([
	'1',
	'3',
	'5',
	'8',
	'15',
	'28',
	'44',
	'48',
	'50',
	'places',
	'products',
	'jobs',
	'shopping',
	'flights',
	'finance',
	'maps',
	'patents',
	'lodging',
	'lens'
]);

export const INCOMPATIBLE_TBM = new Set(['shop', 'lcl', 'map', 'flm', 'fin', 'pts']);

export const EXTRA_TIME_PRESETS: readonly TimePreset[] = [
	{ code: 'm3', label: 'Past 3 months' },
	{ code: 'm6', label: 'Past 6 months' }
];

export const PRE_AI_PRESET: Readonly<{ default: PreAiPreset; images: PreAiPreset }> = {
	default: {
		code: 'pre-ai-2023',
		cdMax: '12/31/2022',
		label: 'Pre-AI (<2023)',
		title: 'Results up to Dec 31, 2022'
	},
	images: {
		code: 'pre-ai-2022',
		cdMax: '12/31/2021',
		label: 'Pre-AI (<2022)',
		title: 'Results up to Dec 31, 2021'
	}
};

export const LICENSE_LABELS = {
	default: 'Any license',
	cl: 'Creative Commons',
	ol: 'Commercial & other'
} as const;

export const TRACKED_TBS_KEYS = [
	'qdr',
	'li',
	'ar',
	'sbd',
	'dur',
	'hq',
	'cc',
	'srcf',
	'isz',
	'isc',
	'ic',
	'itp',
	'il',
	'sur'
] as const;

const COMPACT_NUMBER_FORMAT = new Intl.NumberFormat('en-US', {
	notation: 'compact',
	maximumFractionDigits: 1
});

/**
 * Parse a Google `tbs` query parameter string (comma-separated `key:value` tokens).
 */
export function parseTbs(tbsRaw: string): Map<string, string> {
	const map = new Map<string, string>();
	if (!tbsRaw) return map;
	for (const part of tbsRaw.split(',')) {
		const idx = part.indexOf(':');
		if (idx <= 0) continue;
		const key = part.slice(0, idx).trim();
		const val = part.slice(idx + 1).trim();
		if (key) map.set(key, val);
	}
	return map;
}

/**
 * Read mode and active-filter state directly from a URL query string.
 */
export function parsePageState(search: string): PageState {
	const params = new URLSearchParams(search);
	const udm = (params.get('udm') ?? '').toLowerCase();
	const tbm = (params.get('tbm') ?? '').toLowerCase();
	const tbsRaw = params.get('tbs') ?? '';
	const lrRaw = params.get('lr') ?? '';
	const tbs = parseTbs(tbsRaw);

	const isEligible = !INCOMPATIBLE_UDM.has(udm) && !INCOMPATIBLE_TBM.has(tbm);
	const isImages = udm === '2' || udm === 'images' || tbm === 'isch';
	const isNews = udm === '12' || tbm === 'nws';
	const hasActiveFilter = Boolean(tbsRaw || (lrRaw && lrRaw.includes('lang_')));

	return { udm, tbm, tbsRaw, lrRaw, tbs, isEligible, isImages, isNews, hasActiveFilter };
}

/**
 * Extract parsed `tbs` + `lr` values for a filter link (`href="#"` uses current page state).
 */
export function parseFilterLinkHref(
	href: string,
	origin: string,
	state: Pick<PageState, 'tbs' | 'lrRaw'>,
	isResetLink = false
): LinkFilterParams | null {
	if (!href || href === '#' || isResetLink) {
		return { tbs: state.tbs, lr: state.lrRaw };
	}
	try {
		const url = new URL(href, origin);
		if (url.pathname !== '/search') return null;
		return {
			tbs: parseTbs(url.searchParams.get('tbs') ?? ''),
			lr: url.searchParams.get('lr') ?? ''
		};
	} catch {
		return null;
	}
}

/**
 * Identify a filter group's deterministic sort order and type by inspecting
 * which `tbs` / `lr` keys vary across its links (immune to active-state param inheritance).
 */
export function classifyFilterLinks(
	linkParams: readonly LinkFilterParams[],
	state: Pick<PageState, 'isImages' | 'isNews'>
): GroupClassification {
	const valueSets = new Map<string, Set<string>>();
	const lrValues = new Set<string>();

	const addVal = (key: string, val: string): void => {
		let set = valueSets.get(key);
		if (!set) {
			set = new Set();
			valueSets.set(key, set);
		}
		set.add(val);
	};

	for (const parsed of linkParams) {
		for (const key of TRACKED_TBS_KEYS) {
			addVal(key, parsed.tbs.get(key) ?? '');
		}
		lrValues.add(parsed.lr.includes('lang_') ? parsed.lr : '');
	}

	const countNonEmpty = (key: string): number => {
		const set = valueSets.get(key);
		if (!set) return 0;
		let n = 0;
		for (const v of set) if (v) n += 1;
		return n;
	};
	const varies = (key: string): boolean => {
		const set = valueSets.get(key);
		return Boolean(set && set.size >= 2);
	};

	if (state.isImages) {
		if (countNonEmpty('isz') >= 2) return { kind: 'size', order: 1 };
		if (countNonEmpty('isc') >= 2 || countNonEmpty('ic') >= 2) return { kind: 'color', order: 2 };
		if (countNonEmpty('itp') >= 2) return { kind: 'type', order: 3 };
		if (countNonEmpty('qdr') >= 2) return { kind: 'time', order: 4 };
		if (varies('il') || varies('sur')) {
			return { kind: 'rights', order: 5 };
		}
		return { kind: 'other', order: 50 };
	}

	// Standard modes (All, Web, Videos, News, Books, Forums)
	if (countNonEmpty('qdr') >= 2) {
		// On News, Recent/Past.../Archives live in one combined Time group (order 1 or 2).
		return { kind: 'time', order: state.isNews && varies('ar') ? 1 : 2 };
	}
	if (varies('li') || varies('ar')) return { kind: 'matching', order: 1 };
	if (varies('sbd')) return { kind: 'sort', order: 3 };
	if (countNonEmpty('dur') >= 2) return { kind: 'duration', order: 4 };
	if (varies('hq')) return { kind: 'quality', order: 5 };
	if (varies('cc')) return { kind: 'captions', order: 6 };
	if (varies('srcf')) return { kind: 'source', order: 7 };
	if (lrValues.size >= 2) return { kind: 'language', order: 8 };
	return { kind: 'other', order: 50 };
}

/**
 * Return the Pre-AI custom range preset for the current search mode
 * (`<2022` on Images to avoid mid-2022 AI image generators; `<2023` elsewhere).
 */
export function getPreAiPreset(state: Pick<PageState, 'isImages'>): PreAiPreset {
	return state.isImages ? PRE_AI_PRESET.images : PRE_AI_PRESET.default;
}

/**
 * Check whether the active `tbs` filter matches the current mode's Pre-AI cutoff.
 */
export function isPreAiActive(state: Pick<PageState, 'isImages' | 'tbs'>): boolean {
	const preset = getPreAiPreset(state);
	return (
		state.tbs.get('cdr') === '1' &&
		!state.tbs.get('cd_min') &&
		state.tbs.get('cd_max') === preset.cdMax
	);
}

/**
 * Build a `/search?...` URL with time tokens (`qdr:...` or `cdr:1,cd_max:...`)
 * substituted into a template link's `tbs`. Pass `[]` to clear any active time filter.
 * Preserves all other active filter params (Verbatim, language, Images/Videos params, udm, etc.).
 */
export function buildTimeHref(
	templateHref: string,
	timeTokens: readonly string[],
	origin: string
): string {
	try {
		const url = new URL(templateHref, origin);
		const tbsRaw = url.searchParams.get('tbs') ?? '';
		const parts = tbsRaw
			.split(',')
			.map((p) => p.trim())
			.filter((p) => p && !p.startsWith('qdr:') && !p.startsWith('cdr:') && !p.startsWith('cd_'));
		parts.push(...timeTokens);
		url.searchParams.delete('tbs');
		url.searchParams.delete('ved');
		const baseSearch = url.searchParams.toString();
		if (parts.length === 0) {
			return baseSearch ? `${url.pathname}?${baseSearch}` : url.pathname;
		}
		const tbsEncoded = parts
			.map((p) => encodeURIComponent(p).replace(/%3A/gi, ':').replace(/%2F/gi, '/'))
			.join(',');
		return `${url.pathname}?${baseSearch ? baseSearch + '&' : ''}tbs=${tbsEncoded}`;
	} catch {
		return '';
	}
}

export function formatCustomRangeFallback(tbs: Map<string, string>): string {
	const cdMin = tbs.get('cd_min') ?? '';
	const cdMax = tbs.get('cd_max') ?? '';
	if (cdMin && cdMax) return `${cdMin} – ${cdMax}`;
	if (cdMin) return `From ${cdMin}`;
	if (cdMax) return `Until ${cdMax}`;
	return '';
}

/**
 * Format a `#result-stats` text node compactly for the narrow sidebar:
 * - Large result counts become human-friendly units (`1.2K`, `34.5M`, `1.2B`).
 * - Sub-second durations convert to milliseconds (`420ms`); >=1s stays in seconds (`1.25s`).
 */
export function formatResultStatsText(orig: string): string {
	if (!orig.trim()) return orig;

	// 1. Convert durations like "(0.42 seconds)" or "(0.20s)" to "(420ms)" / "(1.25s)".
	let next = orig.replace(
		/\((\d+(?:[.,]\d+)?)\s*(?:seconds?|secs?|s)\)/gi,
		(match, numStr: string) => {
			const sec = Number.parseFloat(numStr.replace(',', '.'));
			if (!Number.isFinite(sec)) return match;
			if (sec < 1) {
				const ms = Math.round(sec * 1000);
				return ms >= 1000 ? '(1s)' : `(${ms}ms)`;
			}
			return `(${Number(sec.toFixed(2))}s)`;
		}
	);

	// 2. Compact large result counts (thousands/millions/billions).
	next = next.replace(
		/(?<![\d.,\u00a0\u202f])(?:\d{1,3}(?:[,\u00a0\u202f]\d{3})+|\d{1,3}(?:\.\d{3})+|\d{4,})(?![\d.,\u00a0\u202fA-Za-z])/g,
		(match) => {
			const num = Number(match.replace(/[.,\u00a0\u202f]/g, ''));
			if (!Number.isFinite(num) || num < 1000) return match;
			return COMPACT_NUMBER_FORMAT.format(num);
		}
	);

	return next;
}
