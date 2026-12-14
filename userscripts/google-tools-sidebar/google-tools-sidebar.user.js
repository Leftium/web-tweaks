// ==UserScript==
// @name         Google Search Sidebar
// @namespace    Leftium.com
// @author       Leftium
// @version      0.1.0
// @description  Moves Google Search Tools filters into a compact left sidebar on desktop with zero layout jump, Past 3/6 months presets, active custom range display, and click-to-reset filters.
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
	const COMPACT_NUMBER_FORMAT = new Intl.NumberFormat('en-US', {
		notation: 'compact',
		maximumFractionDigits: 1
	});
	const DESKTOP_MEDIA = window.matchMedia('(width >= 1100px)');

	// BEGIN:SYNCED_CSS
	const BASE_CSS = `
@media (width >= 1100px) {
	/* Activate on any search mode with Tools filters except incompatible
     * vertical layouts (Places, Products/Shopping, Lodging, Jobs,
     * Things to do, Lens, AI Mode, Maps, Flights, Finance, Patents). */
	body:not(
			:has(
				#tsf
					input[name='udm']:is(
						[value='1'],
						[value='3'],
						[value='5'],
						[value='8'],
						[value='15'],
						[value='28'],
						[value='44'],
						[value='48'],
						[value='50'],
						[value='places'],
						[value='products'],
						[value='jobs'],
						[value='shopping']
					),
				#tsf
					input[name='tbm']:is(
						[value='shop'],
						[value='lcl'],
						[value='map'],
						[value='flm'],
						[value='fin'],
						[value='pts']
					)
			)
		):has(#hdtb [role='list'] a[href*='tbs=']) {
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

		/* Collapse Google's empty 76px header spacer on the News tab so the nav
       * bar aligns with the sidebar top offset across all modes. */
		&:has(#tsf input[name='tbm'][value='nws'], #tsf input[name='udm'][value='12']) #sfcnt:empty {
			height: 0 !important;
			min-height: 0 !important;
		}

		/* Standard 20-column desktop SERP modes (everything except Images). */
		&:not(
			:has(
				#tsf input[name='udm']:is([value='2'], [value='images']),
				#tsf input[name='tbm'][value='isch']
			)
		) {
			--center-abs-margin: var(--gsb-content-left) !important;

			/* Shift Google's horizontal grid bands in lockstep without overflowing
         * narrower desktop viewports (1100px..1359px). */
			& :is(#searchform, #rcnt, #fbar, .YNk70c),
			& #cnt > div:has(#hdtb-tls) {
				grid-template-columns:
					minmax(var(--gsb-left-track), 1fr)
					repeat(12, 36px)
					repeat(8, minmax(0, 36px))
					minmax(0px, 1fr) !important;
			}

			/* When a Knowledge Panel / AI Overview side panel is open, preserve
         * both the full 652px center column and the full 372px right panel,
         * letting only the col-14 spacer track flex (40px..76px with gaps). */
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

		/* Hide the top "Tools" toggle button once filters live in the sidebar. */
		& #hdtb-tls {
			display: none !important;
		}

		/* Position #hdtb as a scrolling left sidebar aligned with the nav tabs. */
		& #hdtb {
			position: absolute !important;
			top: var(--gsb-sidebar-top) !important;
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
			opacity: 0.28;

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

			/* Reveal the outer Tools list and each filter group's nested list.
         * Scoped to containers of [role="list"] so Custom Range <g-dialog>
         * stays hidden until triggered. */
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

			/* Vertical rhythm, subtle group separators, and consistent group order. */
			& [role='list']:has([role='list']) {
				gap: 8px !important;

				& > div {
					display: flex !important;
					flex-direction: column !important;
					gap: 2px !important;
					width: 100% !important;
				}

				/* Default slot + hairline divider for filter groups so unknown or
           * regional groups stay cleanly ordered above Actions. */
				& > div:has([role='list']) {
					order: 50;
					padding-bottom: 8px !important;
					border-bottom: 1px solid var(--gsb-border) !important;
				}

				/* Multi-value groups keep at least two distinct values in their own
           * links whether active or inactive, preventing cross-group collisions. */
				/* 2. Time */
				&
					> div:has([role='list']):has(a[href*='qdr:d'], a[href*='qdr:w']):has(
						a[href*='qdr:m'],
						a[href*='qdr:y']
					) {
					order: 2;
				}

				/* 4. Video duration */
				&
					> div:has([role='list']):is(
						:has(a[href*='dur:s']):has(a[href*='dur:m']),
						:has(a[href*='dur:m']):has(a[href*='dur:l']),
						:has(a[href*='dur:s']):has(a[href*='dur:l'])
					) {
					order: 4;
				}

				/* 99. Actions (Advanced Search & Clear) and standalone Result stats. */
				& > div:not(:has([role='list'])) {
					order: 99;
					gap: 0 !important;
					margin-top: 0 !important;

					/* Hide Google's vertical toolbar divider in the sidebar. */
					& > div:not([role='listitem']):not(:has(a, [role='link'], #result-stats)) {
						display: none !important;
					}

					/* Separate result stats from Actions with a single divider (avoiding
             * a double border when no Actions exist above standalone stats). */
					&:has(a, [role='link']) > [role='listitem']:has(#result-stats:not(:empty)),
					&:has(a, [role='link'])
						~ div:not(:has([role='list']))
						[role='listitem']:has(#result-stats:not(:empty)) {
						padding-top: 8px !important;
						border-top: 1px solid var(--gsb-border) !important;
					}

					&:has(a, [role='link']) > [role='listitem']:has(#result-stats:not(:empty)) {
						margin-top: 8px !important;
					}

					/* 100. Pin standalone stats wrapper to the bottom (collapse if empty). */
					&:not(:has(a, [role='link'])):has(#result-stats) {
						order: 100;
					}

					&:not(:has(a, [role='link'])):has(#result-stats:empty) {
						display: none !important;
					}
				}
			}

			/* Hide redundant dropdown trigger headers ("Any time", "All results", etc.). */
			& [role='list'] [role='listitem'] > div:has(> [role='button'][aria-controls]),
			& [role='button'][aria-controls] {
				display: none !important;
			}

			/* Normalize each listitem wrapper and strip Google's menu chrome/checkmarks. */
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
					&:not([role='button'], [role='link']) {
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

			/* Result stats ("About X results (0.20s)") at the bottom of the sidebar. */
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

			/* Compact rows shared by filter links, "Custom range...", and Actions.
         * Excludes only the 12-swatch palette listitem so text color options
         * ("Black and white", "Transparent") stay styled even when their URLs
         * inherit an active isc: parameter. */
			& [role='list']:has([role='list']) > div:not(:has([role='list'])) :is([role='link'], a),
			&
				[role='list']
				[role='list']
				[role='listitem']:not(
					:has(a[href*='isc:red'], a[href*='isc:orange']):has(
						a[href*='isc:blue'],
						a[href*='isc:green']
					)
				)
				a,
			& [role='list'] [role='list'] [role='listitem'] > [role='button']:not([aria-controls]) {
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

				/* Active filter highlight. */
				&[aria-current='page'] {
					color: var(--gsb-text) !important;
					font-weight: 700 !important;
				}
			}

			/* Emphasize Advanced Search and Clear action rows above muted options. */
			& [role='list']:has([role='list']) > div:not(:has([role='list'])) :is([role='link'], a) {
				color: var(--gsb-text) !important;
				font-weight: 600 !important;
			}
		}

		/* Highlight "Custom range..." when a custom date range (cdr:1) is active,
       * since Google displays the active range only in the hidden trigger. */
		&:has(:is(#tsf, #hdtb) input[name='tbs'][value*='cdr:1'])
			#hdtb
			[role='list']
			[role='list']:has(a[href*='qdr:d'], a[href*='qdr:w'])
			[role='listitem']
			> [role='button']:not([aria-controls]) {
			color: var(--gsb-text) !important;
			font-weight: 700 !important;
		}

		/* Binary / single-param group ordering. When a param is inactive, only
       * its own group carries it; when active, all other groups inherit it on
       * real /search? links while its own group's reset link omits it. */
		/* 1. Matching (All/Web/Forums) or Recent/Archives (News) */
		&:where(:not(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='li:1'])))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='li:1']),
		&:where(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='li:1']))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='/search?']:not([href*='li:1'])),
		&:where(:not(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='ar:1'])))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='ar:1']),
		&:where(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='ar:1']))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='/search?']:not([href*='ar:1'])) {
			order: 1;
		}

		/* 3. Sort (News / Books) */
		&:where(:not(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='sbd:1'])))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='sbd:1']),
		&:where(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='sbd:1']))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='/search?']:not([href*='sbd:1'])) {
			order: 3;
		}

		/* 5. Video quality */
		&:where(:not(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='hq:'])))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='hq:']),
		&:where(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='hq:']))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='/search?']:not([href*='hq:'])) {
			order: 5;
		}

		/* 6. Video captions */
		&:where(:not(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='cc:1'])))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='cc:1']),
		&:where(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='cc:1']))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='/search?']:not([href*='cc:1'])) {
			order: 6;
		}

		/* 7. Video source */
		&:where(:not(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='srcf:'])))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='srcf:']),
		&:where(:has(:is(#tsf, #hdtb) input[name='tbs'][value*='srcf:']))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='/search?']:not([href*='srcf:'])) {
			order: 7;
		}

		/* 8. Language */
		&:where(:not(:has(:is(#tsf, #hdtb) input[name='lr'][value*='lang_'])))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='lr=lang_']),
		&:where(:has(:is(#tsf, #hdtb) input[name='lr'][value*='lang_']))
			#hdtb
			[role='list']:has([role='list'])
			> div:has([role='list'] a[href*='/search?']:not([href*='lr=lang_'])) {
			order: 8;
		}

		/* Images tab (udm=2 / udm=images / tbm=isch): pin sidebar to the far left
       * below the topic pills bar and let results fill the remaining width. */
		&:has(
			#tsf input[name='udm']:is([value='2'], [value='images']),
			#tsf input[name='tbm'][value='isch']
		) {
			--gsb-sidebar-width: 200px;
			--gsb-sidebar-gutter: 16px;
			--gsb-sidebar-gap: 16px;
			--gsb-sidebar-top: 220px;
			--gsb-sidebar-left: var(--gsb-sidebar-gutter);
			--gsb-images-offset: calc(
				var(--gsb-sidebar-gutter) + var(--gsb-sidebar-width) + var(--gsb-sidebar-gap)
			);

			& #hdtb {
				padding-right: 4px !important;
			}

			/* Apply the sidebar offset directly to #center_col (not #rcnt or
         * #botstuff) so initial and dynamically loaded image batches share
         * the exact same shrunk width and left alignment with no overflow. */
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

			/* Pad footer/top bars only when outside #center_col so #botstuff never
         * gets double-padded. */
			& :is(#appbar, #extabar, #fbar):not(:has(#hdtb)):not(#center_col *) {
				padding-left: var(--gsb-images-offset) !important;
				box-sizing: border-box !important;
			}

			/* Images group order: Size -> Color -> Type -> Time -> Usage rights -> Actions.
         * Multi-value checks keep the order stable regardless of which filter is active. */
			& #hdtb [role='list']:has([role='list']) {
				&
					> div:has([role='list']):is(
						:has(a[href*='isz:l']):has(a[href*='isz:m']),
						:has(a[href*='isz:m']):has(a[href*='isz:i']),
						:has(a[href*='isz:l']):has(a[href*='isz:i'])
					) {
					order: 1;
				}

				&
					> div:has([role='list']):has(a[href*='isc:red'], a[href*='isc:orange']):has(
						a[href*='isc:blue'],
						a[href*='isc:green']
					) {
					order: 2;
				}

				&
					> div:has([role='list']):is(
						:has(a[href*='itp:clipart']):has(a[href*='itp:lineart']),
						:has(a[href*='itp:lineart']):has(a[href*='itp:animated']),
						:has(a[href*='itp:clipart']):has(a[href*='itp:animated'])
					) {
					order: 3;
				}

				&
					> div:has([role='list']):has(a[href*='qdr:d'], a[href*='qdr:w']):has(
						a[href*='qdr:m'],
						a[href*='qdr:y']
					) {
					order: 4;
				}

				&
					> div:has([role='list']):is(
						:has(a[href*='il:cl']):has(a[href*='il:ol']),
						:has(a[href*='il:']):has(a[href*='/search?']:not([href*='il:'])),
						:has(a[href*='sur:cl']):has(a[href*='sur:ol']),
						:has(a[href*='sur:']):has(a[href*='/search?']:not([href*='sur:']))
					) {
					order: 5;
				}
			}

			/* Arrange the 12 color swatches into a neat 6-column grid (2 rows of 6)
         * and normalize hover/focus/active rings to remove conflicting outlines. */
			&
				#hdtb
				[role='list']
				[role='list']
				[role='listitem']
				:is(
					div:has(> a[href*='isc:red'], > a[href*='isc:orange']):has(
							> a[href*='isc:blue'],
							> a[href*='isc:green']
						),
					div:has(> * > a[href*='isc:red'], > * > a[href*='isc:orange']):has(
							> * > a[href*='isc:blue'],
							> * > a[href*='isc:green']
						)
				) {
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
				}

				/* Active swatch outline: selected wrapper carries a second state class
           * (currently "KXvaXe UwKrPc" vs "KXvaXe" on the other 11). Guarding with
           * :has(> :not(a):not([class*=" "])) prevents outlining all 12 if Google
           * ever adds a second shared utility class to every wrapper. */
				&:has(> :not(a):not([class*=' '])) > :not(a)[class*=' '] > a {
					outline: 2px solid var(--gsb-text) !important;
					outline-offset: 1px !important;
					box-shadow: none !important;
				}
			}
		}

		/* Raise resting opacity when any non-default filter is active
       * (wrapped in :where() so hover/focus-within always wins). */
		&:where(
				:has(
					:is(#tsf, #hdtb) input:is([name='tbs'], [name='lr'])[value]:not([value='']),
					#hdtb [role='list'] [role='list'] > :not(:first-child) a[aria-current='page'],
					#hdtb [role='button'][aria-controls] a:not([href])
				)
			)
			#hdtb {
			opacity: 0.78;
		}

		& #hdtb:is(:hover, :focus-within) {
			opacity: 1;
			z-index: 200 !important;
		}
	}
}
`;
	// END:SYNCED_CSS

	const ENHANCED_CSS = `
@media (width >= 1100px) {
	html.${ROOT_CLASS}.${ACTIVE_CLASS} {
		--gsb-sidebar-width: 156px;
		--gsb-sidebar-gap: 20px;
		--gsb-sidebar-gutter: 20px;
		--gsb-sidebar-top: 165px;

		@media (width < 1360px) {
			--gsb-sidebar-width: 136px;
			--gsb-sidebar-gap: 12px;
			--gsb-sidebar-gutter: 12px;
		}

		--gsb-left-track: calc(
			var(--gsb-sidebar-gutter) + var(--gsb-sidebar-width) + var(--gsb-sidebar-gap) - 20px
		);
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

		/* Frame-0 News header spacer collapse (prevents 76px vertical snap). */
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

		/* Frame-0 Images layout lock (eliminates grid snap on Images tab).
		 * Concise license labels let Images match the 156px desktop sidebar width
		 * (44px narrower than pure-CSS 200px), overriding BASE_CSS/Stylus on body. */
		&.${IMAGES_CLASS} {
			&,
			& body {
				--gsb-sidebar-width: 156px !important;
				--gsb-sidebar-gutter: 16px !important;
				--gsb-sidebar-gap: 16px !important;
				--gsb-sidebar-top: 220px !important;
				--gsb-sidebar-left: var(--gsb-sidebar-gutter) !important;
				--gsb-images-offset: calc(
					var(--gsb-sidebar-gutter) + var(--gsb-sidebar-width) + var(--gsb-sidebar-gap)
				) !important;
			}

			& #hdtb#hdtb#hdtb#hdtb#hdtb {
				padding-right: 0 !important;
			}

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

		/* Hide top "Tools" toggle immediately on Frame 0. */
		& #hdtb-tls {
			display: none !important;
		}

		/* Pull #hdtb out of normal flow immediately on Frame 0 so it never flashes
		 * inline above the results while streaming. */
		& #hdtb {
			position: absolute !important;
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

			/* Ensure ellipsis clipping works even when Google wraps filter link labels
			 * in inner block/flex elements (e.g. long license labels before JS rewrite). */
			&
				[role='list']
				[role='list']
				[role='listitem']:not(
					:has(a[href*='isc:red'], a[href*='isc:orange']):has(
						a[href*='isc:blue'],
						a[href*='isc:green']
					)
				)
				a
				:is(div, span) {
				max-width: 100% !important;
				min-width: 0 !important;
				white-space: nowrap !important;
				overflow: hidden !important;
				text-overflow: ellipsis !important;
			}
		}

		/* Keep #hdtb hidden until JS finishes ordering, injecting presets, and
		 * measuring vertical alignment — prevents any sidebar flash or reordering. */
		&:not(.${READY_CLASS}) #hdtb {
			opacity: 0 !important;
			transition: none !important;
			pointer-events: none !important;
		}

		/* Deterministic group ordering stamped from URL/DOM inspection (beats
		 * non-!important order rules in BASE_CSS / UserStyle). */
		& #hdtb [role='list']:has([role='list']) {
			& > div[data-gsb-order='1'] {
				order: 1 !important;
			}
			& > div[data-gsb-order='2'] {
				order: 2 !important;
			}
			& > div[data-gsb-order='3'] {
				order: 3 !important;
			}
			& > div[data-gsb-order='4'] {
				order: 4 !important;
			}
			& > div[data-gsb-order='5'] {
				order: 5 !important;
			}
			& > div[data-gsb-order='6'] {
				order: 6 !important;
			}
			& > div[data-gsb-order='7'] {
				order: 7 !important;
			}
			& > div[data-gsb-order='8'] {
				order: 8 !important;
			}
			& > div[data-gsb-order='50'] {
				order: 50 !important;
			}
			& > div[data-gsb-order='99'] {
				order: 99 !important;
			}
			& > div[data-gsb-order='100'] {
				order: 100 !important;
			}
		}

		/* URL-driven resting opacity for active filters (works even when Google
		 * omits #tsf hidden inputs, includes a hidden Custom Range dialog input,
		 * or renders a synthetic preset like qdr:m6). */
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

		/* High-specificity overrides scoped inside #hdtb (5-ID specificity beats
		 * BASE_CSS / Stylus 4-ID :has() rules without inline styles, so narrow
		 * viewports revert cleanly below 1100px). */
		& #hdtb#hdtb#hdtb#hdtb#hdtb {
			top: var(--gsb-js-top, var(--gsb-sidebar-top)) !important;

			/* Idle custom range button: counteracts BASE_CSS false-positive matching
			 * Google's hidden <g-dialog> form input (value="cdr:1,cd_min:x,cd_max:x"). */
			& [data-gsb-custom-idle='1'] {
				color: var(--gsb-muted) !important;
				font-weight: 400 !important;

				&:is(:hover, :focus-visible) {
					color: var(--gsb-text) !important;
				}
			}

			/* Active custom date range wraps cleanly across 1–2 lines to show both dates. */
			& [data-gsb-custom-active='1'] {
				white-space: normal !important;
				overflow: visible !important;
				text-overflow: clip !important;
				color: var(--gsb-text) !important;
				font-weight: 700 !important;
				line-height: 1.25 !important;
			}

			/* URL-verified active color swatch ring and pending click ring. */
			& a:is([data-gsb-swatch-active='1'], [data-gsb-swatch-pending='1']):not(
					[data-gsb-swatch-demoted='1']
				) {
				outline: 2px solid var(--gsb-text) !important;
				outline-offset: 1px !important;
				box-shadow: none !important;
			}

			& a[data-gsb-swatch-demoted='1'] {
				outline: none !important;
			}

			/* Instant click feedback before full-page navigation settles. */
			& a[data-gsb-demoted='1'] {
				color: var(--gsb-muted) !important;
				font-weight: 400 !important;
			}

			& a[data-gsb-pending='1'] {
				color: var(--gsb-text) !important;
				font-weight: 700 !important;
				background: var(--gsb-hover) !important;
			}
		}
	}
}
`;

	let cachedFullCss = null;
	function getFullCss() {
		if (cachedFullCss === null) {
			cachedFullCss = BASE_CSS + '\n' + ENHANCED_CSS;
		}
		return cachedFullCss;
	}

	function injectStyles() {
		const css = getFullCss();
		const existing = document.getElementById(STYLE_ID);
		if (existing) {
			if (existing.textContent !== css) existing.textContent = css;
			return;
		}
		const style = document.createElement('style');
		style.id = STYLE_ID;
		style.textContent = css;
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
			return { kind: 'actions', order: 99 };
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
			if (countNonEmpty('il') >= 2 || countNonEmpty('sur') >= 2 || varies('il') || varies('sur')) {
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
	 * Build a `/search?...` URL with `qdr:<code>` substituted into a template link's `tbs`.
	 * Preserves all other active filter params (Verbatim, language, Images/Videos params, udm, etc.).
	 * @param {string} templateHref
	 * @param {string} qdrCode
	 */
	function buildQdrHref(templateHref, qdrCode) {
		try {
			const url = new URL(templateHref, window.location.origin);
			const tbsRaw = url.searchParams.get('tbs') || '';
			const parts = tbsRaw
				.split(',')
				.map((p) => p.trim())
				.filter((p) => p && !p.startsWith('qdr:') && !p.startsWith('cdr:') && !p.startsWith('cd_'));
			parts.push('qdr:' + qdrCode);
			url.searchParams.delete('tbs');
			url.searchParams.delete('ved');
			const tbsEncoded = parts.map((p) => encodeURIComponent(p).replace(/%3A/gi, ':')).join(',');
			const baseSearch = url.searchParams.toString();
			return `${url.pathname}?${baseSearch ? baseSearch + '&' : ''}tbs=${tbsEncoded}`;
		} catch {
			return '';
		}
	}

	/**
	 * Update the visible text inside a cloned filter link without using `innerHTML`.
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
		const attrs = ['jsaction', 'jsname', 'jscontroller', 'jsdata', 'data-ved', 'id'];
		const stack = [root];
		while (stack.length > 0) {
			const el = stack.pop();
			for (const attr of attrs) {
				if (el.hasAttribute(attr)) el.removeAttribute(attr);
			}
			for (let i = 0; i < el.children.length; i += 1) {
				stack.push(el.children[i]);
			}
		}
	}

	/**
	 * Inject `Past 3 months` (`qdr:m3`) and `Past 6 months` (`qdr:m6`) in chronological
	 * order between `Past month` and `Past year`, avoiding duplicates when Google
	 * natively renders an active `qdr:m3` or `qdr:m6` item.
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

		// When `qdr:m` is active, Google's "Past month" item is `activeLi` (href="#").
		if (!pastMonthLi && activeQdr === 'm' && activeLi && activeLi !== items[0]) {
			pastMonthLi = activeLi;
		}
		if (!pastMonthLi && !pastYearLi) return;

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
				cursor = activeLi;
				continue;
			}
			const existingEl = existingByCode.get(preset.code);
			if (existingEl) {
				cursor = existingEl;
				continue;
			}

			const presetHref = buildQdrHref(templateHref, preset.code);
			if (!presetHref) continue;

			const clone = /** @type {HTMLElement} */ (templateLi.cloneNode(true));
			stripGoogleAttrs(clone);
			clone.setAttribute('data-gsb-preset', preset.code);

			const link = clone.querySelector('a');
			if (!link) continue;
			link.setAttribute('href', presetHref);
			link.removeAttribute('aria-current');
			link.removeAttribute('data-gsb-reset-href');
			link.removeAttribute('title');
			setLinkLabel(link, preset.label);

			if (cursor && cursor.parentElement === innerList) {
				cursor.after(clone);
				cursor = clone;
			} else if (pastYearLi && pastYearLi.parentElement === innerList) {
				innerList.insertBefore(clone, pastYearLi);
				cursor = clone;
			}
		}
	}

	/**
	 * Keep the "Custom range..." button accurately styled:
	 * - When `cdr:1` is active: display the actual range text and wrap cleanly.
	 * - When `cdr:1` is inactive: counteract BASE_CSS false-positive matching
	 *   Google's hidden `<g-dialog>` form input (`value="cdr:1,cd_min:x,cd_max:x"`).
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

		if (state.tbs.get('cdr') !== '1') {
			customBtn.removeAttribute('data-gsb-custom-active');
			customBtn.setAttribute('data-gsb-custom-idle', '1');
			return;
		}

		customBtn.removeAttribute('data-gsb-custom-idle');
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

		// Locate the label <span> outside <g-dialog> so we never disturb the modal.
		const labelSpan = Array.from(customBtn.querySelectorAll('span')).find(
			(span) => !span.closest('g-dialog') && span.textContent?.trim()
		);
		if (labelSpan) {
			if (!labelSpan.getAttribute('data-gsb-orig-label')) {
				labelSpan.setAttribute('data-gsb-orig-label', labelSpan.textContent?.trim() || '');
			}
			if (labelSpan.textContent !== rangeText) {
				labelSpan.textContent = rangeText;
			}
		}

		customBtn.setAttribute('data-gsb-custom-active', '1');
		customBtn.setAttribute('title', `Custom range: ${rangeText} (click to edit)`);
	}

	/**
	 * Shorten verbose Images Usage Rights labels ("Creative Commons licenses",
	 * "Commercial & other licenses", "All") so they fit comfortably in the sidebar.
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
	 * Wire click-to-toggle-off on active non-default filters and URL-verified
	 * highlighting on active Images color swatches.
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

		// Images Color swatches: highlight directly from `tbs=isc:<color>` and allow click-to-clear.
		if (kind === 'color') {
			const activeIsc = state.tbs.get('isc') || '';
			for (let i = 1; i < items.length; i += 1) {
				const swatchLinks = Array.from(items[i].querySelectorAll('a[href]'));
				if (swatchLinks.length < 6) continue;
				for (const swatch of swatchLinks) {
					let swatchIsc = swatch.getAttribute('data-gsb-isc') || '';
					if (!swatchIsc) {
						const parsed = getLinkFilterParams(swatch, state);
						swatchIsc = parsed ? parsed.tbs.get('isc') || '' : '';
						if (swatchIsc) swatch.setAttribute('data-gsb-isc', swatchIsc);
					}
					const isSelected = Boolean(activeIsc && swatchIsc === activeIsc);
					if (isSelected) {
						swatch.setAttribute('data-gsb-swatch-active', '1');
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
				const isInnerFilterList = Boolean(groupList && !groupList.querySelector('[role="list"]'));
				const isSwatch = link.hasAttribute('data-gsb-isc');
				if (isInnerFilterList && groupList) {
					const prevActive = groupList.querySelector('a[aria-current="page"]');
					if (prevActive instanceof HTMLElement && prevActive !== link) {
						prevActive.setAttribute('data-gsb-demoted', '1');
					}
					const prevSwatch = groupList.querySelector('a[data-gsb-swatch-active="1"]');
					if (prevSwatch instanceof HTMLElement && prevSwatch !== link) {
						prevSwatch.setAttribute('data-gsb-swatch-demoted', '1');
					}
				}
				if (isSwatch) {
					if (link.hasAttribute('data-gsb-swatch-active')) {
						link.setAttribute('data-gsb-swatch-demoted', '1');
					} else {
						link.setAttribute('data-gsb-swatch-pending', '1');
					}
				} else {
					link.setAttribute('data-gsb-pending', '1');
				}

				// For active-filter toggle-off links, navigate directly so Google's legacy
				// `href="#"` jsaction cannot swallow the click.
				const resetHref = link.getAttribute('data-gsb-reset-href');
				if (resetHref) {
					event.preventDefault();
					event.stopPropagation();
					window.location.assign(resetHref);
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

		const outerList = hdtb.querySelector('[role="list"]:has([role="list"])');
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
			const groups = Array.from(outerList.children);
			for (const groupEl of groups) {
				const { kind, order } = classifyGroup(groupEl, state);
				if (groupEl.getAttribute('data-gsb-order') !== String(order)) {
					groupEl.setAttribute('data-gsb-order', String(order));
				}
				if (kind === 'time') {
					injectExtraTimePresets(groupEl, state);
					enhanceCustomRangeLabel(groupEl, state);
				} else if (kind === 'rights') {
					enhanceLicenseLabels(groupEl, state);
				}
				if (kind !== 'actions' && kind !== 'stats') {
					enhanceGroupActiveStates(groupEl, kind, state);
				}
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

	window.__gsbRun = run;
	run();
})();
