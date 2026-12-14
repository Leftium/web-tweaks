// ==UserScript==
// @name         Google Search Tools Sidebar
// @namespace    Leftium.com
// @author       Leftium
// @version      0.1.0
// @description  Moves Google Search Tools filters into a compact left sidebar on desktop with zero layout jump, Past 3/6 months and Pre-AI presets, concise labels, active custom range display, and click-to-reset filters.
// @license      MIT
// @include      /^https:\/\/(?:www\.)?google\.[^/]+\/search\?.*/
// @noframes
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
	'use strict';

	const STYLE_ID = 'gsb-style';
	const ROOT_CLASS = 'gsb-js';
	const ACTIVE_CLASS = 'gsb-active';
	const READY_CLASS = 'gsb-ready';
	const IMAGES_CLASS = 'gsb-images';
	const NEWS_CLASS = 'gsb-news';
	const FILTERED_CLASS = 'gsb-filtered';
	const NAVIGATING_CLASS = 'gsb-navigating';

	const INCOMPATIBLE_UDM = new Set([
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
	const INCOMPATIBLE_TBM = new Set(['shop', 'lcl', 'map', 'flm', 'fin', 'pts']);
	const EXTRA_TIME_PRESETS = [
		{ code: 'm3', label: 'Past 3 months' },
		{ code: 'm6', label: 'Past 6 months' }
	];
	const PRE_AI_PRESET = {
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
	const LICENSE_LABELS = {
		default: 'Any license',
		cl: 'Creative Commons',
		ol: 'Commercial & other'
	};
	const TRACKED_TBS_KEYS = [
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
	];
	const STRIP_GOOGLE_ATTRS = ['jsaction', 'jsname', 'jscontroller', 'jsdata', 'data-ved', 'id'];
	const COMPACT_NUMBER_FORMAT = new Intl.NumberFormat('en-US', {
		notation: 'compact',
		maximumFractionDigits: 1
	});
	const DESKTOP_MEDIA = window.matchMedia('(width >= 1100px)');

	const CSS = `
@media (width >= 1100px) {
	html.${ROOT_CLASS}.${ACTIVE_CLASS} {
		--gsb-sidebar-width: 156px;
		--gsb-sidebar-gap: 20px;
		--gsb-sidebar-gutter: 20px;
		--gsb-sidebar-top: 165px;

		/* Compact sidebar below 1360px so a full 652px center column + 372px
		 * side panel + clean spacer fit comfortably without shrinking content. */
		@media (width < 1360px) {
			--gsb-sidebar-width: 136px;
			--gsb-sidebar-gap: 12px;
			--gsb-sidebar-gutter: 12px;
		}

		/* Google's desktop grid has a 20px column gap after column 1. */
		--gsb-left-track: calc(
			var(--gsb-sidebar-gutter) + var(--gsb-sidebar-width) + var(--gsb-sidebar-gap) - 20px
		);
		/* Match Google's centered 20-column track (1100px content) on wide viewports. */
		--gsb-content-left: max(calc(var(--gsb-left-track) + 20px), calc((100% - 1100px) / 2));
		--gsb-sidebar-left: calc(
			var(--gsb-content-left) - var(--gsb-sidebar-width) - var(--gsb-sidebar-gap)
		);
		--gsb-radius: 6px;
		--gsb-text: var(--YLNNHc, var(--COEmY, currentColor));
		--gsb-muted: var(
			--bbQxAb,
			var(--IXoxUe, color-mix(in srgb, var(--gsb-text) 72%, transparent))
		);
		--gsb-border: color-mix(in srgb, var(--gsb-text) 16%, transparent);
		--gsb-hover: var(--XKMDxc, color-mix(in srgb, var(--gsb-text) 8%, transparent));

		/* Collapse Google's empty 76px header spacer on News (prevents vertical snap). */
		&.${NEWS_CLASS} #sfcnt:empty {
			height: 0 !important;
			min-height: 0 !important;
		}

		/* Frame-0 standard 20-column desktop grid lock (eliminates horizontal snap
		 * while #hdtb filter links are still streaming/hydrating). */
		&:not(.${IMAGES_CLASS}) {
			& body {
				--center-abs-margin: var(--gsb-content-left) !important;
			}

			& :is(#searchform, #rcnt, #fbar, .YNk70c),
			& #cnt > div:has(#hdtb-tls) {
				grid-template-columns:
					minmax(var(--gsb-left-track), 1fr)
					repeat(12, 36px)
					repeat(8, minmax(0, 36px))
					minmax(0px, 1fr) !important;
			}

			/* Preserve both the full 652px center column and 372px right panel when
			 * a Knowledge Panel / AI Overview side panel is open. */
			&
				:is(#rcnt, .YNk70c):has(
					:is(#rhs, [data-container-id='rhs-col']):not(
						:empty,
						[hidden],
						[style*='display: none' i],
						[style*='display:none' i]
					)
				) {
				grid-template-columns:
					minmax(var(--gsb-left-track), 1fr)
					repeat(12, 36px)
					minmax(0px, 36px)
					repeat(7, 36px)
					minmax(0px, 1fr) !important;
			}
		}

		/* Frame-0 Images layout lock: pin 156px sidebar to far left below topic pills
		 * and let the image grid fill the remaining width cleanly. */
		&.${IMAGES_CLASS} {
			--gsb-sidebar-width: 156px;
			--gsb-sidebar-gutter: 16px;
			--gsb-sidebar-gap: 16px;
			--gsb-sidebar-top: 220px;
			--gsb-sidebar-left: var(--gsb-sidebar-gutter);
			--gsb-images-offset: calc(
				var(--gsb-sidebar-gutter) + var(--gsb-sidebar-width) + var(--gsb-sidebar-gap)
			);

			& #hdtb {
				padding-right: 0 !important;
			}

			/* Offset #center_col directly so initial and dynamically loaded batches
			 * share the exact same width and left alignment with no overflow. */
			& #center_col {
				flex: 1 1 0% !important;
				width: auto !important;
				max-width: 100% !important;
				min-width: 0 !important;
				margin-left: 0 !important;
				padding-left: var(--gsb-images-offset) !important;
				box-sizing: border-box !important;

				& div:has(.srKDX.cvP2Ce),
				& .srKDX.cvP2Ce,
				& .srKDX.cvP2Ce > .kb0PBd {
					width: auto !important;
					max-width: 100% !important;
					min-width: 0 !important;
					box-sizing: border-box !important;
				}
			}

			& :is(#appbar, #extabar, #fbar):not(:has(#hdtb)):not(#center_col *) {
				padding-left: var(--gsb-images-offset) !important;
				box-sizing: border-box !important;
			}
		}

		/* Hide the top "Tools" toggle button immediately on Frame 0. */
		& #hdtb-tls {
			display: none !important;
		}

		/* Pull #hdtb out of normal flow immediately on Frame 0 so it never flashes
		 * inline above results, aligned dynamically once measured. */
		& #hdtb {
			position: absolute !important;
			top: var(--gsb-js-top, var(--gsb-sidebar-top)) !important;
			left: var(--gsb-sidebar-left) !important;
			z-index: 45 !important;
			width: var(--gsb-sidebar-width) !important;
			height: auto !important;
			min-height: 0 !important;
			margin: 0 !important;
			padding: 0 8px 16px 0 !important;
			box-sizing: border-box !important;
			background: transparent !important;
			overflow: visible !important;

			@media (prefers-reduced-motion: no-preference) {
				transition: opacity 0.25s ease;
			}

			/* Uncollapse #hdtb's zero-height wrapper shells. */
			& > div,
			& > div > div {
				position: static !important;
				height: auto !important;
				min-height: 0 !important;
				overflow: visible !important;
			}

			/* Reveal outer Tools list and each filter group's nested list while
			 * leaving Custom Range <g-dialog> hidden until triggered. */
			& div:has(> [role='list']) {
				display: block !important;
				position: static !important;
				width: 100% !important;
				height: auto !important;
				opacity: 1 !important;
				visibility: visible !important;
				overflow: visible !important;
			}

			& [role='list'] {
				position: static !important;
				display: flex !important;
				flex-direction: column !important;
				width: 100% !important;
				min-width: 0 !important;
				max-width: 100% !important;
				height: auto !important;
				max-height: none !important;
				margin: 0 !important;
				padding: 0 !important;
				border: 0 !important;
				border-radius: 0 !important;
				background: transparent !important;
				box-shadow: none !important;
				opacity: 1 !important;
				visibility: visible !important;
				overflow: visible !important;
				pointer-events: auto !important;
			}

			/* Vertical rhythm, subtle group separators, and JS-stamped group order. */
			& [data-gsb-outer-list='1'] {
				gap: 8px !important;

				& > div {
					display: flex !important;
					flex-direction: column !important;
					gap: 2px !important;
					width: 100% !important;
					order: var(--gsb-order, 50) !important;
				}

				& > div[data-gsb-group='filter'] {
					padding-bottom: 8px !important;
					border-bottom: 1px solid var(--gsb-border) !important;
				}

				& > div[data-gsb-kind='actions'],
				& > div[data-gsb-kind='stats'] {
					gap: 0 !important;
					margin-top: 0 !important;
				}

				/* Hide Google's vertical toolbar divider inside Actions. */
				&
					> div[data-gsb-kind='actions']
					> div:not([role='listitem']):not(:has(a, [role='link'], #result-stats)) {
					display: none !important;
				}

				/* Separate result stats from Actions with a single divider. */
				&[data-gsb-has-actions='1'] [role='listitem']:has(#result-stats:not(:empty)) {
					padding-top: 8px !important;
					border-top: 1px solid var(--gsb-border) !important;
				}

				& > div[data-gsb-kind='actions'] > [role='listitem']:has(#result-stats:not(:empty)) {
					margin-top: 8px !important;
				}

				& > div[data-gsb-kind='empty'],
				& > div[data-gsb-kind='stats']:has(#result-stats:empty) {
					display: none !important;
				}
			}

			/* Hide redundant dropdown trigger headers ("Any time", "All results", etc.). */
			& [role='list'] [role='listitem'] > div:has(> [role='button'][aria-controls]),
			& [role='button'][aria-controls] {
				display: none !important;
			}

			/* Normalize listitem wrappers and strip Google's menu chrome/checkmarks. */
			& [role='list'] [role='listitem'] {
				display: block !important;
				width: 100% !important;
				height: auto !important;
				min-height: 0 !important;
				margin: 0 !important;
				padding: 0 !important;
				background: transparent !important;
				box-sizing: border-box !important;

				& > div:where(:not(:has(> [role='list'], > [role='button'][aria-controls]))) {
					&:not([role='button'], [role='link'], [data-gsb-swatch-grid='1']) {
						position: static !important;
						display: block !important;
						width: 100% !important;
						min-height: 0 !important;
						margin: 0 !important;
						padding: 0 !important;
						border: 0 !important;
						border-radius: var(--gsb-radius) !important;
						background: transparent !important;
						box-shadow: none !important;
					}

					&::before,
					&::after {
						display: none !important;
						content: none !important;
					}
				}
			}

			/* Result stats ("About 1.2M results (240ms)") at the bottom of the sidebar. */
			& [role='listitem']:has(#result-stats:empty) {
				display: none !important;
			}

			& [role='listitem']:has(#result-stats:not(:empty)) {
				order: 100;
				opacity: 1 !important;
				visibility: visible !important;

				& div:not(#result-stats) {
					position: static !important;
					height: auto !important;
					overflow: visible !important;
					opacity: 1 !important;
					visibility: visible !important;
				}
			}

			& #result-stats {
				position: static !important;
				display: block !important;
				width: 100% !important;
				height: auto !important;
				min-height: 0 !important;
				margin: 0 !important;
				padding: 0 8px !important;
				box-sizing: border-box !important;
				color: var(--gsb-muted) !important;
				font-size: 11.5px !important;
				font-weight: 400 !important;
				line-height: 1.35 !important;
				text-align: left !important;
				white-space: normal !important;
				overflow-wrap: break-word !important;
				overflow: visible !important;
				opacity: 1 !important;
				visibility: visible !important;
			}

			/* Compact rows shared by filter links, "Custom range...", and Actions. */
			& [data-gsb-kind='actions'] :is([role='link'], a),
			&
				[data-gsb-group='filter']
				[role='list']
				[role='listitem']:not([data-gsb-swatch-item='1'])
				a,
			&
				[data-gsb-group='filter']
				[role='list']
				[role='listitem']
				> [role='button']:not([aria-controls]) {
				position: static !important;
				display: block !important;
				width: 100% !important;
				height: auto !important;
				min-height: 24px !important;
				margin: 0 !important;
				padding: 4px 8px !important;
				box-sizing: border-box !important;
				border: 0 !important;
				border-radius: var(--gsb-radius) !important;
				background: transparent !important;
				box-shadow: none !important;
				color: var(--gsb-muted) !important;
				font-size: 13px !important;
				font-weight: 400 !important;
				line-height: 1.25 !important;
				text-align: left !important;
				text-decoration: none !important;
				white-space: nowrap !important;
				overflow: hidden !important;
				text-overflow: ellipsis !important;
				cursor: pointer !important;

				&[role='button']::before,
				&[role='button']::after {
					display: none !important;
					content: none !important;
				}

				&:is(:hover, :focus-visible) {
					background: var(--gsb-hover) !important;
					color: var(--gsb-text) !important;
					text-decoration: none !important;
				}

				&[aria-current='page'] {
					color: var(--gsb-text) !important;
					font-weight: 700 !important;
				}

				/* Active custom date range wraps cleanly across 1–2 lines. */
				&[data-gsb-custom-active='1'] {
					white-space: normal !important;
					overflow: visible !important;
					text-overflow: clip !important;
					color: var(--gsb-text) !important;
					font-weight: 700 !important;
					line-height: 1.25 !important;
				}

				/* Instant click feedback before full-page navigation settles. */
				&[data-gsb-demoted='1'] {
					color: var(--gsb-muted) !important;
					font-weight: 400 !important;
				}

				&[data-gsb-pending='1'] {
					color: var(--gsb-text) !important;
					font-weight: 700 !important;
					background: var(--gsb-hover) !important;
				}
			}

			/* Keep Actions emphasized while still allowing hover/pending above to win. */
			& [data-gsb-kind='actions'] :is([role='link'], a):not([data-gsb-pending='1']) {
				color: var(--gsb-text) !important;
				font-weight: 600 !important;
			}

			/* Clip long inner-wrapped labels (e.g. non-English locales) with ellipsis. */
			&
				[data-gsb-group='filter']
				[role='list']
				[role='listitem']:not([data-gsb-swatch-item='1'])
				a
				:is(div, span) {
				max-width: 100% !important;
				min-width: 0 !important;
				white-space: nowrap !important;
				overflow: hidden !important;
				text-overflow: ellipsis !important;
			}

			/* Images 12-color palette arranged as a compact 6-column grid (2 rows of 6). */
			& [data-gsb-swatch-item='1'] [data-gsb-swatch-grid='1'],
			& [data-gsb-swatch-item='1'][data-gsb-swatch-grid='1'] {
				display: grid !important;
				grid-template-columns: repeat(6, 18px) !important;
				gap: 6px !important;
				align-items: center !important;
				justify-items: center !important;
				justify-content: start !important;
				width: 100% !important;
				height: auto !important;
				padding: 4px 8px !important;
				box-sizing: border-box !important;

				& > :not(a) {
					display: flex !important;
					align-items: center !important;
					justify-content: center !important;
					width: auto !important;
					min-width: 0 !important;
					margin: 0 !important;
					padding: 0 !important;
					border-color: transparent !important;
					outline: none !important;
					box-shadow: none !important;
				}

				& a {
					display: block !important;
					margin: 0 !important;
					border-radius: 3px !important;
					border-color: var(--gsb-border) !important;
					outline: none !important;
					box-shadow: none !important;

					& :is(span, div) {
						border-color: var(--gsb-border) !important;
						outline: none !important;
						box-shadow: none !important;
					}

					&:is(:hover, :focus-visible) {
						outline: 2px solid var(--gsb-muted) !important;
						outline-offset: 1px !important;
						box-shadow: none !important;
					}

					&:is([data-gsb-swatch-active='1'], [data-gsb-swatch-pending='1']):not(
							[data-gsb-swatch-demoted='1']
						) {
						outline: 2px solid var(--gsb-text) !important;
						outline-offset: 1px !important;
						box-shadow: none !important;
					}

					&[data-gsb-swatch-demoted='1'] {
						outline: none !important;
					}
				}
			}
		}

		/* Keep #hdtb hidden until JS finishes ordering, injecting presets, and
		 * measuring vertical alignment — prevents any sidebar flash or reordering. */
		&:not(.${READY_CLASS}) #hdtb {
			opacity: 0 !important;
			transition: none !important;
			pointer-events: none !important;
		}

		/* URL-driven resting opacity for active filters. */
		&.${READY_CLASS}:not(.${FILTERED_CLASS}) #hdtb {
			opacity: 0.28 !important;
		}

		&.${READY_CLASS}.${FILTERED_CLASS} #hdtb {
			opacity: 0.78 !important;
		}

		&.${READY_CLASS} #hdtb:is(:hover, :focus-within),
		&.${READY_CLASS}.${NAVIGATING_CLASS} #hdtb {
			opacity: 1 !important;
			z-index: 200 !important;
		}
	}
}
`;

	function injectStyles() {
		const existing = document.getElementById(STYLE_ID);
		if (existing) {
			if (existing.textContent !== CSS) existing.textContent = CSS;
			return;
		}
		const style = document.createElement('style');
		style.id = STYLE_ID;
		style.textContent = CSS;
		const mount = document.head || document.documentElement;
		if (mount) mount.appendChild(style);
	}

	/**
	 * Parse a Google `tbs` query parameter string (comma-separated `key:value` tokens).
	 * @param {string} tbsRaw
	 */
	function parseTbs(tbsRaw) {
		const map = new Map();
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
	 * Read mode and active-filter state directly from `window.location.search`.
	 */
	function getPageState() {
		const params = new URLSearchParams(window.location.search);
		const udm = (params.get('udm') || '').toLowerCase();
		const tbm = (params.get('tbm') || '').toLowerCase();
		const tbsRaw = params.get('tbs') || '';
		const lrRaw = params.get('lr') || '';
		const tbs = parseTbs(tbsRaw);

		const isEligible = !INCOMPATIBLE_UDM.has(udm) && !INCOMPATIBLE_TBM.has(tbm);
		const isImages = udm === '2' || udm === 'images' || tbm === 'isch';
		const isNews = udm === '12' || tbm === 'nws';
		const hasActiveFilter = Boolean(tbsRaw || (lrRaw && lrRaw.includes('lang_')));

		return { udm, tbm, tbsRaw, lrRaw, tbs, isEligible, isImages, isNews, hasActiveFilter };
	}

	/**
	 * Apply Frame-0 classes on `<html>` before first paint so Google's grid and
	 * `#center_col` lock into their sidebar-shifted positions immediately.
	 */
	function applyRootState(state) {
		const root = document.documentElement;
		if (!root) return;
		root.classList.add(ROOT_CLASS);
		root.classList.toggle(ACTIVE_CLASS, state.isEligible);
		root.classList.toggle(IMAGES_CLASS, state.isEligible && state.isImages);
		root.classList.toggle(NEWS_CLASS, state.isEligible && state.isNews);
		root.classList.toggle(FILTERED_CLASS, state.isEligible && state.hasActiveFilter);
	}

	/**
	 * Extract parsed `tbs` + `lr` values for a filter link (`href="#"` uses current page state).
	 * @param {HTMLAnchorElement} link
	 * @param {{ tbs: Map<string, string>, lrRaw: string }} state
	 */
	function getLinkFilterParams(link, state) {
		const href = link.getAttribute('href') || '';
		if (!href || href === '#' || link.hasAttribute('data-gsb-reset-href')) {
			return { tbs: state.tbs, lr: state.lrRaw };
		}
		try {
			const url = new URL(href, window.location.origin);
			if (url.pathname !== '/search') return null;
			return {
				tbs: parseTbs(url.searchParams.get('tbs') || ''),
				lr: url.searchParams.get('lr') || ''
			};
		} catch {
			return null;
		}
	}

	/**
	 * Identify a sidebar group's deterministic sort order and type by inspecting
	 * which `tbs` / `lr` keys vary across its links (immune to active-state param inheritance).
	 * @param {Element} groupEl
	 * @param {ReturnType<typeof getPageState>} state
	 */
	function classifyGroup(groupEl, state) {
		const innerList = groupEl.querySelector('[role="list"]');
		if (!innerList) {
			const hasAction = Boolean(groupEl.querySelector('a, [role="link"]'));
			const hasStats = Boolean(groupEl.querySelector('#result-stats'));
			if (!hasAction && hasStats) return { kind: 'stats', order: 100 };
			if (hasAction) return { kind: 'actions', order: 99 };
			return { kind: 'empty', order: 99 };
		}

		const links = Array.from(innerList.querySelectorAll('a[href]'));
		/** @type {Map<string, Set<string>>} */
		const valueSets = new Map();
		const lrValues = new Set();

		const addVal = (key, val) => {
			let set = valueSets.get(key);
			if (!set) {
				set = new Set();
				valueSets.set(key, set);
			}
			set.add(val);
		};

		for (const link of links) {
			const parsed = getLinkFilterParams(link, state);
			if (!parsed) continue;
			for (const key of TRACKED_TBS_KEYS) {
				addVal(key, parsed.tbs.get(key) || '');
			}
			lrValues.add(parsed.lr.includes('lang_') ? parsed.lr : '');
		}

		const countNonEmpty = (key) => {
			const set = valueSets.get(key);
			if (!set) return 0;
			let n = 0;
			for (const v of set) if (v) n += 1;
			return n;
		};
		const varies = (key) => {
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
	 * @param {ReturnType<typeof getPageState>} state
	 */
	function getPreAiPreset(state) {
		return state.isImages ? PRE_AI_PRESET.images : PRE_AI_PRESET.default;
	}

	/**
	 * Check whether the active `tbs` filter matches the current mode's Pre-AI cutoff.
	 * @param {ReturnType<typeof getPageState>} state
	 */
	function isPreAiActive(state) {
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
	 * @param {string} templateHref
	 * @param {string[]} timeTokens
	 */
	function buildTimeHref(templateHref, timeTokens) {
		try {
			const url = new URL(templateHref, window.location.origin);
			const tbsRaw = url.searchParams.get('tbs') || '';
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

	/**
	 * Update the visible text inside a filter link without using `innerHTML`.
	 * @param {HTMLAnchorElement} link
	 * @param {string} label
	 */
	function setLinkLabel(link, label) {
		const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
		/** @type {Text[]} */
		const textNodes = [];
		let node;
		while ((node = walker.nextNode())) {
			if (node.nodeValue && node.nodeValue.trim()) {
				textNodes.push(/** @type {Text} */ (node));
			}
		}
		if (textNodes.length > 0) {
			textNodes[0].nodeValue = label;
			for (let i = 1; i < textNodes.length; i += 1) {
				textNodes[i].nodeValue = '';
			}
		} else {
			link.textContent = label;
		}
	}

	/**
	 * Strip Google click/controller attributes from a cloned listitem so synthetic
	 * preset links navigate cleanly without stale `jsaction` handlers.
	 * @param {Element} root
	 */
	function stripGoogleAttrs(root) {
		const stack = [root];
		while (stack.length > 0) {
			const el = stack.pop();
			for (const attr of STRIP_GOOGLE_ATTRS) {
				if (el.hasAttribute(attr)) el.removeAttribute(attr);
			}
			for (let i = 0; i < el.children.length; i += 1) {
				stack.push(el.children[i]);
			}
		}
	}

	/**
	 * Inject `Past 3 months` (`qdr:m3`), `Past 6 months` (`qdr:m6`), and the mode-aware
	 * `Pre-AI` cutoff (`cdr:1,cd_max:...`) in chronological order, avoiding duplicates
	 * when Google natively renders an active `qdr:m3` or `qdr:m6` item.
	 * @param {Element} timeGroup
	 * @param {ReturnType<typeof getPageState>} state
	 */
	function injectExtraTimePresets(timeGroup, state) {
		const innerList = timeGroup.querySelector('[role="list"]');
		if (!innerList) return;

		const items = Array.from(innerList.children).filter(
			(el) => el.getAttribute('role') === 'listitem'
		);
		if (items.length < 3) return;

		const activeQdr = state.tbs.get('qdr') || '';
		let pastMonthLi = null;
		let pastYearLi = null;
		let customRangeLi = null;
		let activeLi = null;
		let templateLi = null;
		let templateHref = '';
		/** @type {Map<string, Element>} */
		const existingByCode = new Map();

		for (const li of items) {
			const injected = li.getAttribute('data-gsb-preset');
			if (injected) {
				existingByCode.set(injected, li);
				continue;
			}
			if (!customRangeLi && li.querySelector(':scope > [role="button"]:not([aria-controls])')) {
				customRangeLi = li;
				continue;
			}
			const a = li.querySelector('a[href]');
			if (!a) continue;
			if (a.getAttribute('aria-current') === 'page') {
				activeLi = li;
				if (activeQdr && li !== items[0]) existingByCode.set(activeQdr, li);
				continue;
			}
			const href = a.getAttribute('href') || '';
			const parsed = getLinkFilterParams(a, state);
			const qdr = parsed ? parsed.tbs.get('qdr') || '' : '';
			if (!qdr) continue;
			existingByCode.set(qdr, li);
			if (!templateLi && href && href !== '#' && !a.hasAttribute('data-gsb-reset-href')) {
				templateLi = li;
				templateHref = href;
			}
			if (qdr === 'm') pastMonthLi = li;
			else if (qdr === 'y') pastYearLi = li;
		}

		if (!templateLi || !templateHref) return;

		// When `qdr:m` or `qdr:y` is active, Google renders that item as `activeLi` (`href="#"`).
		if (!pastMonthLi && activeQdr === 'm' && activeLi && activeLi !== items[0]) {
			pastMonthLi = activeLi;
		}
		if (!pastYearLi && activeQdr === 'y' && activeLi && activeLi !== items[0]) {
			pastYearLi = activeLi;
		}
		if (!pastMonthLi && !pastYearLi) return;

		/**
		 * Clone `templateLi` into a clean synthetic preset link.
		 * @param {{ code: string, label: string, href: string, isActive: boolean, title?: string }} opts
		 */
		const createPresetItem = ({ code, label, href, isActive, title }) => {
			const clone = /** @type {HTMLElement} */ (templateLi.cloneNode(true));
			stripGoogleAttrs(clone);
			clone.setAttribute('data-gsb-preset', code);

			const link = clone.querySelector('a');
			if (!link) return null;
			link.setAttribute('href', href);
			if (isActive) {
				link.setAttribute('aria-current', 'page');
			} else {
				link.removeAttribute('aria-current');
			}
			link.removeAttribute('data-gsb-reset-href');
			link.removeAttribute('data-gsb-direct-nav');
			link.removeAttribute('data-gsb-pending');
			link.removeAttribute('data-gsb-demoted');
			if (title) {
				link.setAttribute('title', title);
			} else {
				link.removeAttribute('title');
			}
			setLinkLabel(link, label);
			return clone;
		};

		let cursor = pastMonthLi;
		for (const preset of EXTRA_TIME_PRESETS) {
			// If Google natively rendered this preset as a non-default active item, advance cursor past it.
			const isNativeActivePreset = Boolean(
				activeLi &&
				activeLi !== items[0] &&
				activeLi !== pastMonthLi &&
				activeLi !== pastYearLi &&
				activeQdr === preset.code
			);
			if (isNativeActivePreset) {
				if (pastMonthLi && activeLi === pastMonthLi.nextElementSibling) {
					cursor = activeLi;
				}
				continue;
			}
			const existingEl = existingByCode.get(preset.code);
			if (existingEl) {
				cursor = existingEl;
				continue;
			}

			const presetHref = buildTimeHref(templateHref, ['qdr:' + preset.code]);
			if (!presetHref) continue;

			const clone = createPresetItem({
				code: preset.code,
				label: preset.label,
				href: presetHref,
				isActive: activeQdr === preset.code
			});
			if (!clone) continue;

			if (cursor && cursor.parentElement === innerList) {
				cursor.after(clone);
				cursor = clone;
			} else if (pastYearLi && pastYearLi.parentElement === innerList) {
				innerList.insertBefore(clone, pastYearLi);
				cursor = clone;
			}
		}

		// Inject the mode-aware Pre-AI custom range cutoff after `Past year`.
		const preAi = getPreAiPreset(state);
		const preAiActive = isPreAiActive(state);
		if (!existingByCode.get(preAi.code)) {
			const preAiHref = buildTimeHref(templateHref, ['cdr:1', 'cd_max:' + preAi.cdMax]);
			if (preAiHref) {
				const clone = createPresetItem({
					code: preAi.code,
					label: preAi.label,
					href: preAiHref,
					isActive: preAiActive,
					title: preAi.title
				});
				if (clone) {
					if (pastYearLi && pastYearLi.parentElement === innerList) {
						pastYearLi.after(clone);
					} else if (customRangeLi && customRangeLi.parentElement === innerList) {
						innerList.insertBefore(clone, customRangeLi);
					} else if (cursor && cursor.parentElement === innerList) {
						cursor.after(clone);
					} else {
						innerList.append(clone);
					}
				}
			}
		}

		// On modes without a native Custom Range or synthetic `qdr` option (e.g. Images),
		// Google can leave `Any time` marked active (`href="#"`) even when a time filter
		// is active; restore its reset URL so `Any time` and toggle-off work reliably.
		if (state.tbs.get('cdr') === '1' || activeQdr) {
			const defaultLink = items[0].querySelector('a');
			const rawDefaultHref = defaultLink ? defaultLink.getAttribute('href') || '' : '';
			if (
				defaultLink &&
				(defaultLink.getAttribute('aria-current') === 'page' ||
					!rawDefaultHref ||
					rawDefaultHref === '#')
			) {
				const clearTimeHref = buildTimeHref(templateHref, []);
				if (clearTimeHref) {
					defaultLink.removeAttribute('aria-current');
					defaultLink.setAttribute('href', clearTimeHref);
					defaultLink.setAttribute('data-gsb-direct-nav', '1');
				}
			}
		}
	}

	/**
	 * Display the active custom date range (`cdr:1`) directly on the "Custom range..."
	 * button while keeping `<g-dialog>` clickable to edit.
	 * @param {Element} timeGroup
	 * @param {ReturnType<typeof getPageState>} state
	 */
	function enhanceCustomRangeLabel(timeGroup, state) {
		const innerList = timeGroup.querySelector('[role="list"]');
		if (!innerList) return;
		const customBtn = /** @type {HTMLElement | null} */ (
			innerList.querySelector('[role="listitem"] > [role="button"]:not([aria-controls])')
		);
		if (!customBtn) return;

		const isCustomActive = state.tbs.get('cdr') === '1' && !isPreAiActive(state);
		if (!isCustomActive && !customBtn.hasAttribute('data-gsb-custom-active')) {
			return;
		}

		// Locate the label <span> outside <g-dialog> so we never disturb the modal.
		const labelSpans = Array.from(customBtn.querySelectorAll('span')).filter(
			(span) => !span.closest('g-dialog') && span.textContent?.trim()
		);
		const labelSpan =
			labelSpans.find((span) => span.children.length === 0) || labelSpans[0] || null;

		if (!isCustomActive) {
			customBtn.removeAttribute('data-gsb-custom-active');
			const origLabel = labelSpan?.getAttribute('data-gsb-orig-label');
			if (labelSpan && origLabel && labelSpan.textContent !== origLabel) {
				labelSpan.textContent = origLabel;
			}
			if (origLabel) customBtn.removeAttribute('title');
			return;
		}

		const trigger = timeGroup.querySelector('[role="button"][aria-controls]');
		let rangeText = trigger ? trigger.textContent?.trim() || '' : '';
		if (!rangeText) {
			const cdMin = state.tbs.get('cd_min') || '';
			const cdMax = state.tbs.get('cd_max') || '';
			if (cdMin && cdMax) rangeText = `${cdMin} – ${cdMax}`;
			else if (cdMin) rangeText = `From ${cdMin}`;
			else if (cdMax) rangeText = `Until ${cdMax}`;
		}
		if (!rangeText) return;

		if (labelSpan) {
			if (!labelSpan.getAttribute('data-gsb-orig-label')) {
				labelSpan.setAttribute('data-gsb-orig-label', labelSpan.textContent?.trim() || '');
			}
			if (labelSpan.textContent !== rangeText) {
				labelSpan.textContent = rangeText;
			}
		}

		if (customBtn.getAttribute('data-gsb-custom-active') !== '1') {
			customBtn.setAttribute('data-gsb-custom-active', '1');
		}
		const customTitle = `Custom range: ${rangeText} (click to edit)`;
		if (customBtn.getAttribute('title') !== customTitle) {
			customBtn.setAttribute('title', customTitle);
		}
	}

	/**
	 * Shorten verbose Images Usage Rights labels ("Creative Commons licenses",
	 * "Commercial & other licenses", "All") so they fit cleanly in the 156px sidebar.
	 * @param {Element} rightsGroup
	 * @param {ReturnType<typeof getPageState>} state
	 */
	function enhanceLicenseLabels(rightsGroup, state) {
		const innerList = rightsGroup.querySelector('[role="list"]');
		if (!innerList) return;

		const items = Array.from(innerList.children).filter(
			(el) => el.getAttribute('role') === 'listitem'
		);
		for (let i = 0; i < items.length; i += 1) {
			const link = items[i].querySelector('a[href]');
			if (!(link instanceof HTMLAnchorElement)) continue;

			const parsed = getLinkFilterParams(link, state);
			if (!parsed) continue;
			const code = parsed.tbs.get('il') || parsed.tbs.get('sur') || '';
			let label = '';
			if (!code && i === 0) label = LICENSE_LABELS.default;
			else if (code === 'cl') label = LICENSE_LABELS.cl;
			else if (code === 'ol') label = LICENSE_LABELS.ol;
			if (!label) continue;

			if (link.textContent?.trim() !== label) {
				setLinkLabel(link, label);
			}
		}
	}

	/**
	 * Format `#result-stats` compactly for the narrow sidebar:
	 * - Large result counts become human-friendly units (`1.2K`, `34.5M`, `1.2B`).
	 * - Sub-second durations convert to milliseconds (`420ms`); >=1s stays in seconds (`1.25s`).
	 * Preserves the exact raw Google text in `title` for hover inspection.
	 * @param {HTMLElement} hdtb
	 */
	function enhanceResultStats(hdtb) {
		const statsEl = hdtb.querySelector('#result-stats');
		if (!(statsEl instanceof HTMLElement)) return;

		const rawText = statsEl.textContent || '';
		if (!rawText.trim()) return;
		if (statsEl.getAttribute('data-gsb-formatted-stats') === rawText) return;

		const normalizedRaw = rawText.replace(/\s+/g, ' ').trim();
		const walker = document.createTreeWalker(statsEl, NodeFilter.SHOW_TEXT);
		/** @type {Text[]} */
		const textNodes = [];
		let node;
		while ((node = walker.nextNode())) {
			textNodes.push(/** @type {Text} */ (node));
		}

		let changed = false;
		for (const textNode of textNodes) {
			const orig = textNode.nodeValue || '';
			if (!orig.trim()) continue;

			// 1. Convert durations like "(0.42 seconds)" or "(0.20s)" to "(420ms)" / "(1.25s)".
			let next = orig.replace(/\((\d+(?:[.,]\d+)?)\s*(?:seconds?|secs?|s)\)/gi, (match, numStr) => {
				const sec = Number.parseFloat(numStr.replace(',', '.'));
				if (!Number.isFinite(sec)) return match;
				if (sec < 1) {
					const ms = Math.round(sec * 1000);
					return ms >= 1000 ? '(1s)' : `(${ms}ms)`;
				}
				return `(${Number(sec.toFixed(2))}s)`;
			});

			// 2. Compact large result counts (thousands/millions/billions).
			next = next.replace(
				/(?<![\d.,\u00a0\u202f])(?:\d{1,3}(?:[,\u00a0\u202f]\d{3})+|\d{1,3}(?:\.\d{3})+|\d{4,})(?![\d.,\u00a0\u202fA-Za-z])/g,
				(match) => {
					const num = Number(match.replace(/[.,\u00a0\u202f]/g, ''));
					if (!Number.isFinite(num) || num < 1000) return match;
					return COMPACT_NUMBER_FORMAT.format(num);
				}
			);

			if (next !== orig) {
				textNode.nodeValue = next;
				changed = true;
			}
		}

		if (changed) {
			statsEl.setAttribute('title', normalizedRaw);
		}
		statsEl.setAttribute('data-gsb-formatted-stats', statsEl.textContent || '');
	}

	/**
	 * Wire click-to-toggle-off on active non-default filters, stamp swatch grid hooks,
	 * and apply URL-verified highlighting on active Images color swatches.
	 * @param {Element} groupEl
	 * @param {string} kind
	 * @param {ReturnType<typeof getPageState>} state
	 */
	function enhanceGroupActiveStates(groupEl, kind, state) {
		const innerList = groupEl.querySelector('[role="list"]');
		if (!innerList) return;

		const items = Array.from(innerList.children).filter(
			(el) => el.getAttribute('role') === 'listitem'
		);
		if (items.length < 2) return;

		const defaultLink = items[0].querySelector('a[href]');
		const rawDefaultHref = defaultLink ? defaultLink.getAttribute('href') || '' : '';
		const hasResetHref = Boolean(
			rawDefaultHref &&
			rawDefaultHref !== '#' &&
			(rawDefaultHref.startsWith('/search?') || rawDefaultHref.startsWith('https://'))
		);
		const defaultLabel = defaultLink?.textContent?.trim() || 'default';

		// Standard text active link (`aria-current="page"` on a non-default item).
		if (hasResetHref) {
			for (let i = 1; i < items.length; i += 1) {
				const activeLink = items[i].querySelector('a[aria-current="page"]');
				if (!activeLink) continue;
				if (activeLink.getAttribute('data-gsb-reset-href') !== rawDefaultHref) {
					activeLink.setAttribute('href', rawDefaultHref);
					activeLink.setAttribute('data-gsb-reset-href', rawDefaultHref);
					activeLink.setAttribute('title', `Click to reset to ${defaultLabel}`);
				}
			}
		}

		// Images Color swatches: stamp 6-col grid container, highlight from `tbs=isc:<color>`, allow click-to-clear.
		if (kind === 'color') {
			const activeIsc = state.tbs.get('isc') || '';
			for (let i = 1; i < items.length; i += 1) {
				const swatchLinks = Array.from(items[i].querySelectorAll('a[href]'));
				if (swatchLinks.length < 6) continue;

				if (items[i].getAttribute('data-gsb-swatch-item') !== '1') {
					items[i].setAttribute('data-gsb-swatch-item', '1');
				}
				let grid = swatchLinks[0].parentElement;
				const lastSwatch = swatchLinks[swatchLinks.length - 1];
				while (grid && grid !== items[i] && !grid.contains(lastSwatch)) {
					grid = grid.parentElement;
				}
				if (grid && grid.getAttribute('data-gsb-swatch-grid') !== '1') {
					grid.setAttribute('data-gsb-swatch-grid', '1');
				}

				for (const swatch of swatchLinks) {
					let swatchIsc = swatch.getAttribute('data-gsb-isc') || '';
					if (!swatchIsc) {
						const parsed = getLinkFilterParams(swatch, state);
						swatchIsc = parsed ? parsed.tbs.get('isc') || '' : '';
						if (swatchIsc) swatch.setAttribute('data-gsb-isc', swatchIsc);
					}
					const isSelected = Boolean(activeIsc && swatchIsc === activeIsc);
					if (isSelected) {
						if (swatch.getAttribute('data-gsb-swatch-active') !== '1') {
							swatch.setAttribute('data-gsb-swatch-active', '1');
						}
						if (hasResetHref && swatch.getAttribute('data-gsb-reset-href') !== rawDefaultHref) {
							swatch.setAttribute('href', rawDefaultHref);
							swatch.setAttribute('data-gsb-reset-href', rawDefaultHref);
							const colorName =
								swatch.getAttribute('aria-label') || swatch.getAttribute('title') || activeIsc;
							swatch.setAttribute('title', `${colorName} (click to reset to ${defaultLabel})`);
						}
					} else if (swatch.hasAttribute('data-gsb-swatch-active')) {
						swatch.removeAttribute('data-gsb-swatch-active');
					}
				}
			}
		}
	}

	/**
	 * Measure the actual vertical start of `#center_col` / `#rcnt` so `--gsb-js-top`
	 * aligns cleanly across banners, News headers, and Images topic-pill bars without
	 * jumping once `#hdtb` reveals.
	 * @param {HTMLElement} hdtb
	 * @param {ReturnType<typeof getPageState>} state
	 */
	function syncSidebarTop(hdtb, state) {
		if (!DESKTOP_MEDIA.matches) return;
		const anchor = document.getElementById('center_col') || document.getElementById('rcnt');
		if (!anchor) return;
		const anchorRect = anchor.getBoundingClientRect();
		if (anchorRect.height <= 0 && anchorRect.top <= 0) return;

		let measuredTop = Math.round(anchorRect.top + window.scrollY + (state.isImages ? 0 : 3));

		// Never overlap the top navigation bar.
		const navBar = document.querySelector('div[role="navigation"]');
		if (navBar) {
			const navRect = navBar.getBoundingClientRect();
			if (navRect.height > 0) {
				const minTop = Math.round(navRect.bottom + window.scrollY + 8);
				if (measuredTop < minTop) measuredTop = minTop;
			}
		}

		// Sanity guard against collapsed / unlaid-out rects.
		if (measuredTop < 100 || measuredTop > 600) return;

		const prev = Number(hdtb.getAttribute('data-gsb-top') || '0');
		if (prev && Math.abs(measuredTop - prev) <= 3) return;

		hdtb.setAttribute('data-gsb-top', String(measuredTop));
		document.documentElement.style.setProperty('--gsb-js-top', `${measuredTop}px`);
	}

	/**
	 * Clear any pending click feedback (needed when restoring from bfcache via Back button).
	 */
	function clearPendingState() {
		document.documentElement.classList.remove(NAVIGATING_CLASS);
		const pending = document.querySelectorAll(
			'#hdtb [data-gsb-pending], #hdtb [data-gsb-demoted], #hdtb [data-gsb-swatch-pending], #hdtb [data-gsb-swatch-demoted]'
		);
		for (const el of pending) {
			el.removeAttribute('data-gsb-pending');
			el.removeAttribute('data-gsb-demoted');
			el.removeAttribute('data-gsb-swatch-pending');
			el.removeAttribute('data-gsb-swatch-demoted');
		}
	}

	/**
	 * Attach a single delegated click handler on `#hdtb` for:
	 * 1. Reliable navigation on toggle-off active filters (`data-gsb-reset-href`),
	 * 2. Instant visual feedback (prevents perceived click-time flicker).
	 * @param {HTMLElement} hdtb
	 */
	function attachClickHandler(hdtb) {
		if (hdtb.getAttribute('data-gsb-clicks') === '1') return;
		hdtb.setAttribute('data-gsb-clicks', '1');

		hdtb.addEventListener(
			'click',
			(event) => {
				if (
					event.defaultPrevented ||
					event.button !== 0 ||
					event.metaKey ||
					event.ctrlKey ||
					event.shiftKey ||
					event.altKey
				) {
					return;
				}
				const target = event.target;
				if (!(target instanceof Element)) return;
				const link = target.closest('a[href]');
				if (!(link instanceof HTMLAnchorElement) || !hdtb.contains(link)) return;

				const href = link.getAttribute('href') || '';
				if (!href || href === '#') return;

				// Immediate pending feedback so filter selection feels crisp with zero flicker.
				document.documentElement.classList.add(NAVIGATING_CLASS);
				const groupList = link.closest('[role="list"]');
				const isInnerFilterList = Boolean(
					groupList && groupList.getAttribute('data-gsb-outer-list') !== '1'
				);
				const isSwatch = link.hasAttribute('data-gsb-isc');
				const resetHref = link.getAttribute('data-gsb-reset-href');
				if (isInnerFilterList && groupList) {
					for (const el of groupList.querySelectorAll(
						'[data-gsb-pending], [data-gsb-swatch-pending]'
					)) {
						if (el !== link) {
							el.removeAttribute('data-gsb-pending');
							el.removeAttribute('data-gsb-swatch-pending');
						}
					}
					const prevActive = groupList.querySelector(
						'a[aria-current="page"], [data-gsb-custom-active="1"]'
					);
					if (prevActive instanceof HTMLElement && prevActive !== link) {
						prevActive.setAttribute('data-gsb-demoted', '1');
					}
					const prevSwatch = groupList.querySelector('a[data-gsb-swatch-active="1"]');
					if (prevSwatch instanceof HTMLElement && prevSwatch !== link) {
						prevSwatch.setAttribute('data-gsb-swatch-demoted', '1');
					}
				}
				const promoteDefault = () => {
					if (!isInnerFilterList || !groupList) return;
					const defaultLink = groupList.querySelector('[role="listitem"] a[href]');
					if (defaultLink instanceof HTMLElement && defaultLink !== link) {
						defaultLink.removeAttribute('data-gsb-demoted');
						defaultLink.setAttribute('data-gsb-pending', '1');
					}
				};
				if (isSwatch) {
					if (link.hasAttribute('data-gsb-swatch-active')) {
						link.removeAttribute('data-gsb-swatch-pending');
						link.setAttribute('data-gsb-swatch-demoted', '1');
						if (resetHref) promoteDefault();
					} else {
						link.removeAttribute('data-gsb-swatch-demoted');
						link.setAttribute('data-gsb-swatch-pending', '1');
					}
				} else if (resetHref) {
					link.removeAttribute('data-gsb-pending');
					link.setAttribute('data-gsb-demoted', '1');
					promoteDefault();
				} else {
					link.removeAttribute('data-gsb-demoted');
					link.setAttribute('data-gsb-pending', '1');
				}

				// For active-filter toggle-off or restored default links, navigate directly
				// so Google's legacy `href="#"` jsaction cannot swallow the click.
				const directHref = resetHref || (link.hasAttribute('data-gsb-direct-nav') ? href : '');
				if (directHref) {
					event.preventDefault();
					event.stopPropagation();
					window.location.assign(directHref);
				}
			},
			true
		);
	}

	let hdtbObserver = null;
	let docObserver = null;
	let observedHdtb = null;
	let rafPending = false;
	let fallbackTimer = 0;

	/**
	 * Enhance `#hdtb` once its filter lists exist and reveal it cleanly in one pass.
	 * Returns `true` when `#hdtb` filters are present and ready.
	 */
	function enhanceSidebar() {
		const state = getPageState();
		applyRootState(state);
		if (!state.isEligible) {
			document.documentElement.classList.add(READY_CLASS);
			return true;
		}

		const hdtb = document.getElementById('hdtb');
		if (!hdtb) return false;

		const outerList =
			hdtb.querySelector('[data-gsb-outer-list="1"]') ||
			hdtb.querySelector('[role="list"]:has([role="list"])');
		const hasFilterLinks = Boolean(
			outerList &&
			outerList.querySelector('[role="list"] a[href*="tbs="], [role="list"] a[href*="lr="]')
		);
		if (!outerList || !hasFilterLinks) return false;

		if (fallbackTimer) {
			window.clearTimeout(fallbackTimer);
			fallbackTimer = 0;
		}

		// Pause observer while mutating #hdtb so our own injections don't re-trigger it.
		if (hdtbObserver) hdtbObserver.disconnect();

		try {
			if (outerList.getAttribute('data-gsb-outer-list') !== '1') {
				outerList.setAttribute('data-gsb-outer-list', '1');
			}

			let hasActions = false;
			const groups = Array.from(outerList.children);
			for (const groupEl of groups) {
				const { kind, order } = classifyGroup(groupEl, state);
				const isFilterGroup = kind !== 'actions' && kind !== 'stats' && kind !== 'empty';
				if (kind === 'actions') hasActions = true;

				if (groupEl.getAttribute('data-gsb-kind') !== kind) {
					groupEl.setAttribute('data-gsb-kind', kind);
				}
				const groupType = isFilterGroup ? 'filter' : kind;
				if (groupEl.getAttribute('data-gsb-group') !== groupType) {
					groupEl.setAttribute('data-gsb-group', groupType);
				}
				const orderStr = String(order);
				if (
					groupEl instanceof HTMLElement &&
					groupEl.style.getPropertyValue('--gsb-order') !== orderStr
				) {
					groupEl.style.setProperty('--gsb-order', orderStr);
				}

				if (kind === 'time') {
					injectExtraTimePresets(groupEl, state);
					enhanceCustomRangeLabel(groupEl, state);
				} else if (kind === 'rights') {
					enhanceLicenseLabels(groupEl, state);
				}
				if (isFilterGroup) {
					enhanceGroupActiveStates(groupEl, kind, state);
				}
			}

			if (hasActions) {
				if (outerList.getAttribute('data-gsb-has-actions') !== '1') {
					outerList.setAttribute('data-gsb-has-actions', '1');
				}
			} else if (outerList.hasAttribute('data-gsb-has-actions')) {
				outerList.removeAttribute('data-gsb-has-actions');
			}

			enhanceResultStats(hdtb);
			attachClickHandler(hdtb);
			syncSidebarTop(hdtb, state);
			document.documentElement.classList.add(READY_CLASS);
		} finally {
			watchHdtb(hdtb);
		}

		return true;
	}

	function scheduleEnhance() {
		if (rafPending) return;
		rafPending = true;
		requestAnimationFrame(() => {
			rafPending = false;
			enhanceSidebar();
		});
	}

	/**
	 * Narrow observation to `#hdtb` once found so we catch late re-hydration
	 * without watching the entire SERP.
	 * @param {HTMLElement} hdtb
	 */
	function watchHdtb(hdtb) {
		if (docObserver) {
			docObserver.disconnect();
			docObserver = null;
		}
		if (!hdtbObserver) {
			hdtbObserver = new MutationObserver((mutations) => {
				for (const m of mutations) {
					if (m.type === 'childList' && (m.addedNodes.length > 0 || m.removedNodes.length > 0)) {
						scheduleEnhance();
						return;
					}
				}
			});
		}
		observedHdtb = hdtb;
		hdtbObserver.observe(hdtb, { childList: true, subtree: true });
	}

	/**
	 * Wait for `#hdtb` filter links to arrive during initial HTML streaming,
	 * running `enhanceSidebar()` synchronously on the very mutation that adds them.
	 */
	function startDocumentObserver() {
		if (docObserver) return;
		const root = document.documentElement;
		if (!root) return;
		docObserver = new MutationObserver(() => {
			// Fast path during HTML streaming: skip URL parsing and classList work
			// until `#hdtb` actually contains filter links.
			const hdtb = document.getElementById('hdtb');
			if (!hdtb || !hdtb.querySelector('a[href*="tbs="], a[href*="lr="]')) return;
			if (enhanceSidebar() && docObserver) {
				docObserver.disconnect();
				docObserver = null;
			}
		});
		docObserver.observe(root, { childList: true, subtree: true });
	}

	/**
	 * Safety fallback: if a search page turned out to have no Tools filters at all
	 * after load, deactivate cleanly so no empty left gutter or hidden `#hdtb` remains.
	 */
	function scheduleFallbackCheck() {
		if (document.documentElement.classList.contains(READY_CLASS)) return;
		if (fallbackTimer) window.clearTimeout(fallbackTimer);
		fallbackTimer = window.setTimeout(() => {
			fallbackTimer = 0;
			if (enhanceSidebar()) return;
			const root = document.documentElement;
			root.classList.remove(ACTIVE_CLASS, IMAGES_CLASS, NEWS_CLASS, FILTERED_CLASS);
			root.classList.add(READY_CLASS);
			if (docObserver) {
				docObserver.disconnect();
				docObserver = null;
			}
		}, 1500);
	}

	let listenersAttached = false;
	/**
	 * Attach lifecycle listeners once.
	 * @param {boolean} alreadyReady
	 */
	function attachLifecycleListeners(alreadyReady) {
		if (listenersAttached) return;
		listenersAttached = true;

		window.addEventListener('pageshow', (event) => {
			if (!event.persisted) return;
			clearPendingState();
			enhanceSidebar();
		});

		DESKTOP_MEDIA.addEventListener('change', () => {
			if (DESKTOP_MEDIA.matches && observedHdtb && observedHdtb.isConnected) {
				syncSidebarTop(observedHdtb, getPageState());
			}
		});

		if (document.readyState === 'loading') {
			document.addEventListener(
				'DOMContentLoaded',
				() => {
					enhanceSidebar();
				},
				{ once: true }
			);
		}

		const onWindowLoad = () => {
			if (!enhanceSidebar()) {
				scheduleFallbackCheck();
			}
		};

		if (document.readyState === 'complete') {
			if (!alreadyReady) scheduleFallbackCheck();
		} else {
			window.addEventListener('load', onWindowLoad, { once: true });
		}
	}

	let bootObserver = null;
	function run() {
		if (!document.documentElement) {
			if (!bootObserver) {
				bootObserver = new MutationObserver(() => {
					if (document.documentElement) {
						bootObserver.disconnect();
						bootObserver = null;
						run();
					}
				});
				bootObserver.observe(document, { childList: true });
			}
			return;
		}
		const state = getPageState();
		applyRootState(state);
		if (!state.isEligible) {
			document.documentElement.classList.add(READY_CLASS);
			return;
		}
		injectStyles();
		const ready = enhanceSidebar();
		if (!ready) {
			startDocumentObserver();
		}
		attachLifecycleListeners(ready);
	}

	// Idempotent re-entry hook (also keeps future bookmarklet re-runs safe).
	if (typeof window.__gsbRun === 'function') {
		window.__gsbRun();
		return;
	}
	window.__gsbRun = run;
	run();
})();
