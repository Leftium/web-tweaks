// ==UserScript==
// @name         Google Search Result Tweaks
// @namespace    Leftium.com
// @author       Leftium
// @version      0.1.0
// @description  Kagi-inspired Google Search result redesign: title above URL, simplified single-row URLs, unbadged 16px favicons, pinned Web tab after All, and inline three-dot menu.
// @license      MIT
// @include      /^https:\/\/(?:www\.)?google\.[^/]+\/search\?.*/
// @noframes
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
	'use strict';

	const STYLE_ID = 'gst-style';
	const ROOT_CLASS = 'gst-js';
	const HEADER_SELECTOR =
		':is(#search, #botstuff) div:not([data-gst-processed]):has(> span > a > h3):has(> span > a > div cite):not(#rhs *, #tads *, #tadsb *, [data-text-ad] *)';

	const CSS = `
html.${ROOT_CLASS} {
	--gst-text: var(--YLNNHc, var(--COEmY, currentColor));
	--gst-muted: var(--bbQxAb, var(--IXoxUe, color-mix(in srgb, var(--gst-text) 72%, transparent)));
	--gst-favicon-size: 16px;
	--gst-favicon-gap: 6px;
	--gst-url-row-height: 20px;
	--gst-url-font-size: 13px;
	--gst-menu-size: 22px;
	--gst-menu-gap: 8px;

	& [data-gst-hidden-more='1'] {
		display: none !important;
	}

	/* Frame-0 pre-process FOUC guard: keeps title above URL and locks URL row height
	 * while HTML is still streaming or before rAF processes infinite-scroll batches.
	 * Short-circuits immediately once JS stamps data-gst-processed='1'. */
	&
		:is(#search, #botstuff)
		div:not([data-gst-processed='1']):has(> span > a > h3):has(> span > a > div cite):not(
			#rhs *,
			#tads *,
			#tadsb *,
			[data-text-ad] *
		) {
		display: flex !important;
		flex-direction: column !important;
		align-items: stretch !important;
		margin-block-end: 4px !important;

		& > span:has(> a > h3) {
			position: static !important;
			display: block !important;
			transform: none !important;

			& > a:has(> h3) {
				display: flex !important;
				flex-direction: column !important;
				align-items: flex-start !important;
				width: 100% !important;
				max-width: 100% !important;
				pointer-events: none !important;

				& > h3 {
					order: 1 !important;
					position: static !important;
					transform: none !important;
					margin: 0 !important;
					padding: 0 0 2px !important;
					max-width: 100% !important;
					pointer-events: auto !important;
				}

				& > br {
					display: none !important;
				}

				& > div:has(cite) {
					order: 2 !important;
					position: static !important;
					transform: none !important;
					height: var(--gst-url-row-height) !important;
					min-height: var(--gst-url-row-height) !important;
					margin: 0 !important;
					padding: 0 !important;
					overflow: hidden !important;
					pointer-events: auto !important;

					& span[aria-hidden='true'] {
						width: var(--gst-favicon-size) !important;
						height: var(--gst-favicon-size) !important;
						background: transparent !important;
						border: 0 !important;
					}
				}
			}
		}

		/* Visually suppress the unmoved ghost menu row without changing visibility
		 * so findVisibleBadges() can still read computed visibility on inline badges. */
		& > div:has([role='button']) {
			height: 0 !important;
			max-height: 0 !important;
			margin: 0 !important;
			padding: 0 !important;
			overflow: hidden !important;
			opacity: 0 !important;
			pointer-events: none !important;
		}
	}

	/* Processed organic result headers (flat class/attribute selectors, zero :has()). */
	& div[data-gst-processed='1'] {
		display: flex !important;
		flex-direction: column !important;
		align-items: stretch !important;
		margin-block-end: 4px !important;

		& > [data-gst-ghost='1'] {
			display: none !important;
		}

		& > .gst-title-wrap {
			position: static !important;
			display: block !important;
			transform: none !important;

			& > a {
				display: flex !important;
				flex-direction: column !important;
				align-items: flex-start !important;
				width: 100% !important;
				max-width: 100% !important;
				pointer-events: none !important;

				& > h3 {
					position: static !important;
					transform: none !important;
					margin: 0 !important;
					padding: 0 0 2px !important;
					max-width: 100% !important;
					pointer-events: auto !important;
				}

				& > br {
					display: none !important;
				}
			}
		}

		& > span.gst-url-row {
			display: flex !important;
			flex-direction: row !important;
			align-items: center !important;
			gap: 4px !important;
			max-width: 100% !important;
			min-width: 0 !important;
			height: var(--gst-url-row-height) !important;
			min-height: var(--gst-url-row-height) !important;
			margin: 0 !important;
			padding: 0 !important;

			& > a.gst-url-link {
				display: flex !important;
				align-items: center !important;
				flex: 0 1 auto !important;
				min-width: 0 !important;
				max-width: 100% !important;
				height: var(--gst-url-row-height) !important;
				color: inherit !important;
				text-decoration: none !important;
				pointer-events: auto !important;
			}

			& .gst-url-box {
				position: static !important;
				transform: none !important;
				min-width: 0 !important;
				max-width: 100% !important;
				width: auto !important;
				height: var(--gst-url-row-height) !important;
				min-height: var(--gst-url-row-height) !important;
				margin: 0 !important;
				padding: 0 !important;
				line-height: var(--gst-url-row-height) !important;
				pointer-events: auto !important;
			}

			& .gst-url-inner {
				display: flex !important;
				flex-direction: row !important;
				align-items: center !important;
				height: var(--gst-url-row-height) !important;
				min-height: var(--gst-url-row-height) !important;
				min-width: 0 !important;
			}

			/* Unbadged 16x16 favicon (covers both 18px-in-circle and 26px-badged variants). */
			& .gst-favicon {
				display: inline-flex !important;
				align-items: center !important;
				justify-content: center !important;
				flex: 0 0 auto !important;
				width: var(--gst-favicon-size) !important;
				height: var(--gst-favicon-size) !important;
				margin: 0 !important;
				margin-inline-end: var(--gst-favicon-gap) !important;
				padding: 0 !important;
				background: transparent !important;
				border: 0 !important;
				border-radius: 0 !important;

				& > span,
				& > div,
				& > span > div,
				& img,
				& svg {
					display: block !important;
					width: var(--gst-favicon-size) !important;
					height: var(--gst-favicon-size) !important;
					min-width: var(--gst-favicon-size) !important;
					min-height: var(--gst-favicon-size) !important;
					max-width: var(--gst-favicon-size) !important;
					max-height: var(--gst-favicon-size) !important;
					margin: 0 !important;
					padding: 0 !important;
					background: transparent !important;
					border: 0 !important;
					border-radius: 2px !important;
					box-shadow: none !important;
					object-fit: contain !important;
				}
			}

			& .gst-text-col {
				display: flex !important;
				flex-direction: row !important;
				align-items: center !important;
				min-width: 0 !important;
				height: var(--gst-url-row-height) !important;
				line-height: var(--gst-url-row-height) !important;
				overflow: hidden !important;
			}

			& .gst-cite-wrap,
			& .gst-site-wrap {
				display: inline-flex !important;
				align-items: center !important;
				flex: 0 1 auto !important;
				min-width: 0 !important;
				height: var(--gst-url-row-height) !important;
				line-height: var(--gst-url-row-height) !important;
				margin: 0 !important;
				padding: 0 !important;
			}

			& .gst-cite-wrap > cite,
			& .gst-site-wrap > span {
				display: block !important;
				height: var(--gst-url-row-height) !important;
				margin: 0 !important;
				padding: 0 !important;
				font-size: var(--gst-url-font-size) !important;
				line-height: var(--gst-url-row-height) !important;
				white-space: nowrap !important;
				overflow: hidden !important;
				text-overflow: ellipsis !important;
			}

			& .gst-site-wrap > span {
				color: var(--gst-text) !important;
			}

			& .gst-has-sep::after {
				content: '·';
				flex: 0 0 auto;
				margin-inline: 5px;
				color: var(--gst-muted);
				font-size: var(--gst-url-font-size);
				line-height: var(--gst-url-row-height);
			}

			& > .gst-badge {
				display: inline-flex !important;
				align-items: center !important;
				flex: 0 0 auto !important;
				position: static !important;
				margin: 0 !important;
				visibility: visible !important;
				pointer-events: auto !important;
			}

			& > .gst-menu {
				position: relative !important;
				inset: auto !important;
				display: inline-flex !important;
				align-items: center !important;
				justify-content: center !important;
				flex: 0 0 auto !important;
				width: var(--gst-menu-size) !important;
				height: var(--gst-url-row-height) !important;
				margin: 0 !important;
				margin-inline-start: var(--gst-menu-gap) !important;
				padding: 0 !important;
				visibility: visible !important;
				pointer-events: auto !important;
				opacity: 0.45;

				@media (prefers-reduced-motion: no-preference) {
					transition: opacity 0.15s ease;
				}

				& .gst-menu-inner {
					display: inline-flex !important;
					align-items: center !important;
					justify-content: center !important;
					width: var(--gst-menu-size) !important;
					height: var(--gst-url-row-height) !important;
					line-height: 1 !important;
					margin: 0 !important;
					padding: 0 !important;
				}

				& [role='button'] {
					display: inline-flex !important;
					align-items: center !important;
					justify-content: center !important;
					width: var(--gst-menu-size) !important;
					height: var(--gst-menu-size) !important;
					margin: 0 !important;
					padding: 0 !important;

					& > span {
						position: static !important;
						inset: auto !important;
						display: inline-flex !important;
						align-items: center !important;
						justify-content: center !important;
						width: var(--gst-menu-size) !important;
						height: var(--gst-menu-size) !important;
					}
				}
			}
		}

		&:is(:hover, :focus-within) > span.gst-url-row > .gst-menu {
			opacity: 1;
		}

		/* URL cards (including bare root domains): hide redundant site name. */
		&[data-gst-kind='url'] > span.gst-url-row .gst-site-wrap {
			display: none !important;
		}

		/* Forum/social metadata cards: let surfaced URL truncate while keeping
		 * optional channel/context + engagement metadata visible on the same row. */
		&[data-gst-kind='meta'] > span.gst-url-row {
			& .gst-site-wrap .gst-url-path {
				color: var(--gst-muted) !important;
			}

			& .gst-site-extra {
				display: inline-flex !important;
				align-items: center !important;
				flex: 0 0 auto !important;
				height: var(--gst-url-row-height) !important;
				font-size: var(--gst-url-font-size) !important;
				line-height: var(--gst-url-row-height) !important;
				color: var(--gst-muted) !important;

				& > span {
					display: block !important;
					max-width: 180px !important;
					white-space: nowrap !important;
					overflow: hidden !important;
					text-overflow: ellipsis !important;
				}
			}

			& .gst-cite-wrap {
				flex: 0 0 auto !important;
			}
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
		const parent = document.head || document.documentElement;
		if (!parent) return;
		const style = document.createElement('style');
		style.id = STYLE_ID;
		style.textContent = CSS;
		parent.appendChild(style);
	}

	// --- 1. Top Nav: Pin "Web" (udm=web / udm=14) immediately after "All" ---

	let cachedNavList = null;

	function parseSearchParams(href) {
		if (!href) return null;
		try {
			const url = new URL(href, location.origin);
			if (url.pathname !== '/search') return null;
			return url.searchParams;
		} catch {
			return null;
		}
	}

	function isWebParams(params) {
		if (!params) return false;
		const udm = params.get('udm');
		return udm === '14' || udm === 'web';
	}

	function isAllParams(params) {
		if (!params) return false;
		return !params.get('udm') && !params.get('tbm');
	}

	function isMoreItem(item) {
		return Boolean(item.querySelector('[aria-controls], g-popup, g-menu'));
	}

	function isSelectedItem(item) {
		return Boolean(item.querySelector('[aria-current="page"], [selected]:not([selected="false"])'));
	}

	function getNavList() {
		if (cachedNavList && cachedNavList.isConnected) return cachedNavList;
		const lists = document.querySelectorAll('div[role="navigation"] div[role="list"]');
		for (const list of lists) {
			if (!list.closest('#hdtb') && !list.closest('[role="listitem"]')) {
				cachedNavList = list;
				return list;
			}
		}
		cachedNavList = null;
		return null;
	}

	function buildFallbackWebHref() {
		const url = new URL(location.href);
		url.searchParams.set('udm', '14');
		url.searchParams.delete('tbm');
		url.searchParams.delete('start');
		return url.pathname + url.search;
	}

	function findMoreMenuEntry(moreItem, link) {
		const legacy = link.closest('g-menu-item');
		if (legacy) return legacy;
		const dropdownList = moreItem.querySelector('[role="list"]');
		if (dropdownList) {
			let node = link;
			while (node && node.parentElement !== dropdownList) {
				node = node.parentElement;
			}
			if (node) return node;
		}
		return link.closest('[role="listitem"]') || link;
	}

	function findTemplateTab(items) {
		for (const item of items) {
			if (isMoreItem(item) || isSelectedItem(item)) continue;
			const a = item.querySelector(':scope > a[href]');
			if (!a) continue;
			const params = parseSearchParams(a.getAttribute('href'));
			if (params && params.get('udm') === '50') continue; // Skip AI Mode tab
			return item;
		}
		for (const item of items) {
			if (isMoreItem(item) || isSelectedItem(item)) continue;
			if (item.querySelector('a[href]')) return item;
		}
		return null;
	}

	function setTabLabel(a, label) {
		const walker = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
		const textNodes = [];
		let node;
		while ((node = walker.nextNode())) {
			if ((node.nodeValue || '').trim()) {
				textNodes.push(node);
			}
		}
		if (textNodes.length > 0) {
			textNodes[0].nodeValue = label;
			for (let i = 1; i < textNodes.length; i += 1) {
				textNodes[i].nodeValue = '';
			}
		} else {
			a.textContent = label;
		}
	}

	function createPinnedWebTab(templateItem, href, label) {
		const clone = templateItem.cloneNode(true);
		for (const el of [clone, ...clone.querySelectorAll('*')]) {
			for (const attr of [
				'id',
				'jsaction',
				'jsname',
				'jscontroller',
				'jsdata',
				'data-hveid',
				'data-ved'
			]) {
				if (el.hasAttribute(attr)) el.removeAttribute(attr);
			}
		}
		clone.dataset.gstWebTab = '1';

		for (const icon of clone.querySelectorAll('svg, img')) {
			icon.remove();
		}

		const a = clone.querySelector('a');
		if (!a) return null;

		a.setAttribute('href', href);
		a.removeAttribute('aria-disabled');
		a.removeAttribute('ping');

		for (const el of clone.querySelectorAll('[aria-current], [selected]')) {
			el.removeAttribute('aria-current');
			el.removeAttribute('selected');
		}

		setTabLabel(a, label);

		return clone;
	}

	function pinWebTab() {
		const list = getNavList();
		if (!list) return;

		const items = [...list.children];
		if (items.length === 0) return;

		const currentParams = new URLSearchParams(location.search);
		const onAllPage = isAllParams(currentParams);
		const onWebPage = isWebParams(currentParams);

		// Locale-agnostic "All" tab detection (resilient to AI Mode before All).
		let allTab = null;
		for (const item of items) {
			if (isMoreItem(item)) continue;
			if (onAllPage && isSelectedItem(item)) {
				allTab = item;
				break;
			}
			const a = item.querySelector('a[href]');
			if (a && isAllParams(parseSearchParams(a.getAttribute('href')))) {
				allTab = item;
				break;
			}
		}
		if (!allTab) {
			for (const item of items) {
				if (isMoreItem(item)) continue;
				const a = item.querySelector('a[href]');
				const params = a ? parseSearchParams(a.getAttribute('href')) : null;
				if (params && params.get('udm') === '50') continue;
				allTab = item;
				break;
			}
		}
		if (!allTab) return;

		const moreItem = items.find(isMoreItem) || null;
		let moreWebLink = null;
		if (moreItem) {
			for (const a of moreItem.querySelectorAll('a[href]')) {
				if (isWebParams(parseSearchParams(a.getAttribute('href')))) {
					moreWebLink = a;
					break;
				}
			}
		}

		// 1. Prefer an existing native top-level Web tab; otherwise reuse our cloned tab.
		const clonedWebTab = list.querySelector(':scope > [data-gst-web-tab="1"]');
		let nativeWebTab = null;
		for (const item of items) {
			if (item === allTab || item === clonedWebTab || isMoreItem(item)) continue;
			if (onWebPage && isSelectedItem(item)) {
				nativeWebTab = item;
				break;
			}
			const a = item.querySelector('a[href]');
			if (a && isWebParams(parseSearchParams(a.getAttribute('href')))) {
				nativeWebTab = item;
				break;
			}
		}

		let webTab = nativeWebTab || clonedWebTab;
		if (nativeWebTab && clonedWebTab) {
			clonedWebTab.remove();
		}

		if (webTab) {
			if (!webTab.dataset.gstWebTab) webTab.dataset.gstWebTab = 'native';
			if (webTab === clonedWebTab && moreWebLink && clonedWebTab.dataset.gstWebSource !== 'more') {
				const a = clonedWebTab.querySelector('a');
				const moreHref = moreWebLink.getAttribute('href');
				const moreLabel = (moreWebLink.textContent || '').trim();
				if (a && moreHref) a.setAttribute('href', moreHref);
				if (a && moreLabel) setTabLabel(a, moreLabel);
				clonedWebTab.dataset.gstWebSource = 'more';
			}
			if (allTab.nextElementSibling !== webTab) {
				allTab.after(webTab);
			}
		} else {
			// 2. Clone a sibling nav tab wired to More's Web link (or fallback udm=14 URL).
			const templateTab = findTemplateTab(items);
			if (!templateTab) return;

			const webHref = moreWebLink ? moreWebLink.getAttribute('href') : buildFallbackWebHref();
			const webLabel = (moreWebLink?.textContent || '').trim() || 'Web';
			const pinned = createPinnedWebTab(templateTab, webHref, webLabel);
			if (!pinned) return;

			pinned.dataset.gstWebSource = moreWebLink ? 'more' : 'fallback';
			allTab.after(pinned);
		}

		// Always hide any duplicate Web entry inside More once Web is in the main bar.
		if (moreItem && moreWebLink) {
			const entry = findMoreMenuEntry(moreItem, moreWebLink);
			if (entry && entry.dataset.gstHiddenMore !== '1') {
				entry.dataset.gstHiddenMore = '1';
			}
		}
	}

	// --- 2. Organic Result Headers: Simplify URLs, Format Forums, Align Badges + ⋮ ---

	function resolveTargetUrl(rawHref) {
		if (!rawHref) return null;
		try {
			let url = new URL(rawHref, location.origin);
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

	function stripWww(host) {
		return host.replace(/^www\.(?=[^/\s›]+\.[^/\s›]+)/i, '');
	}

	function isCiteUrl(cite, targetUrl) {
		const raw = (cite.textContent || '').trim();
		if (!raw) return false;
		if (/^https?:\/\//i.test(raw) || /^www\./i.test(raw)) return true;
		const firstSpan = cite.querySelector(':scope > span');
		if (firstSpan && (firstSpan.textContent || '').includes('›')) return true;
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

	function findFirstNonEmptyTextNode(root) {
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		let node;
		while ((node = walker.nextNode())) {
			if ((node.nodeValue || '').trim()) return node;
		}
		return null;
	}

	function simplifyUrlCite(cite) {
		const textNode = findFirstNonEmptyTextNode(cite);
		if (!textNode) return;
		const hasSpan = Boolean(cite.querySelector(':scope > span'));
		let val = textNode.nodeValue || '';
		val = val.replace(/^(\s*)(?:https?:\/\/)?(?:www\.(?=[^/\s›]+\.[^/\s›]+))?/i, '$1');
		if (!hasSpan) {
			val = val.replace(/\/+(\s*)$/, '$1');
		}
		textNode.nodeValue = val;
	}

	function formatHrefParts(targetUrl) {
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

	function extractUniqueSiteExtra(siteName, normalizedPath, host) {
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

	function enhanceForumMetaRow(cite, textCol, siteDiv, targetUrl) {
		if (!textCol || !siteDiv) return;
		const siteSpan = siteDiv.querySelector(':scope > span');
		if (!siteSpan) return;

		const hasCiteText = Boolean((cite.textContent || '').trim());
		let extraEl = textCol.querySelector(':scope > .gst-site-extra');

		if (targetUrl) {
			const originalSiteName = (siteSpan.textContent || '').trim();
			const { host, pathText, normalizedPath } = formatHrefParts(targetUrl);
			const extraContext = extractUniqueSiteExtra(originalSiteName, normalizedPath, host);

			siteSpan.textContent = '';
			siteSpan.appendChild(document.createTextNode(host));
			if (pathText) {
				const pathSpan = document.createElement('span');
				pathSpan.className = 'gst-url-path';
				pathSpan.textContent = pathText;
				siteSpan.appendChild(pathSpan);
			}

			if (extraContext && !extraEl) {
				extraEl = document.createElement('span');
				extraEl.className = 'gst-site-extra';
				const extraText = document.createElement('span');
				extraText.textContent = extraContext;
				extraEl.appendChild(extraText);
				siteDiv.after(extraEl);
			}
		}

		const hasSiteText = Boolean((siteSpan.textContent || '').trim());
		siteDiv.classList.toggle('gst-has-sep', hasSiteText && (Boolean(extraEl) || hasCiteText));
		if (extraEl) {
			extraEl.classList.toggle('gst-has-sep', hasCiteText);
		}
	}

	function findVisibleBadges(menuRow) {
		if (!menuRow) return [];
		const ghostCite = menuRow.querySelector('cite');
		const parent = ghostCite?.parentElement;
		if (!parent || parent.children.length < 2) return [];

		const badges = [];
		for (const child of parent.children) {
			if (child === ghostCite) continue;
			if (!child.textContent || !child.textContent.trim()) continue;
			if (getComputedStyle(child).visibility === 'visible') {
				badges.push(child);
			}
		}
		return badges;
	}

	function collectHeaderTask(hdr) {
		if (hdr.dataset.gstProcessed === '1') return null;

		const titleSpan = hdr.querySelector(':scope > span:has(> a > h3)');
		const mainLink = titleSpan?.querySelector(':scope > a:has(> h3)');
		const urlDiv = mainLink?.querySelector(':scope > div:has(cite)');
		const cite = urlDiv?.querySelector('cite');
		if (!titleSpan || !mainLink || !urlDiv || !cite) return null;

		const menuRow = hdr.querySelector(':scope > div:has([role="button"])');
		const menuWrap = menuRow?.querySelector(':scope > div:has([role="button"])') || null;
		const badges = findVisibleBadges(menuRow);

		return { hdr, titleSpan, mainLink, urlDiv, cite, menuRow, menuWrap, badges };
	}

	function applyHeaderTask(task) {
		const { hdr, titleSpan, mainLink, urlDiv, cite, menuRow, menuWrap, badges } = task;

		titleSpan.classList.add('gst-title-wrap');

		const urlRow = document.createElement('span');
		urlRow.className = 'gst-url-row';

		const urlLink = document.createElement('a');
		urlLink.className = 'gst-url-link';
		urlLink.tabIndex = -1;
		const rawHref = mainLink.getAttribute('href');
		if (rawHref) urlLink.setAttribute('href', rawHref);
		for (const attr of ['target', 'rel', 'ping']) {
			const val = mainLink.getAttribute(attr);
			if (val !== null) urlLink.setAttribute(attr, val);
		}

		// Detach urlDiv into urlRow before mutating cite/site text so edits happen off-DOM.
		urlDiv.classList.add('gst-url-box');
		urlLink.appendChild(urlDiv);
		urlRow.appendChild(urlLink);

		// Stamp flat semantic classes so processed cards need zero :has() CSS rules.
		const citeDiv =
			cite.parentElement && cite.parentElement !== urlDiv && urlDiv.contains(cite.parentElement)
				? cite.parentElement
				: null;
		const textCol =
			citeDiv?.parentElement &&
			citeDiv.parentElement !== urlDiv &&
			urlDiv.contains(citeDiv.parentElement)
				? citeDiv.parentElement
				: null;
		const innerRow =
			textCol?.parentElement && urlDiv.contains(textCol.parentElement)
				? textCol.parentElement
				: null;
		const faviconWrap = innerRow?.querySelector(':scope > span[aria-hidden="true"]') || null;
		const siteDiv = textCol
			? [...textCol.children].find((el) => el !== citeDiv && !el.querySelector('cite')) || null
			: null;

		if (innerRow) innerRow.classList.add('gst-url-inner');
		if (faviconWrap) faviconWrap.classList.add('gst-favicon');
		if (textCol) textCol.classList.add('gst-text-col');
		if (citeDiv) citeDiv.classList.add('gst-cite-wrap');
		if (siteDiv) siteDiv.classList.add('gst-site-wrap');

		const targetUrl = resolveTargetUrl(mainLink.href);
		if (isCiteUrl(cite, targetUrl)) {
			simplifyUrlCite(cite);
			hdr.dataset.gstKind = 'url';
		} else {
			enhanceForumMetaRow(cite, textCol, siteDiv, targetUrl);
			hdr.dataset.gstKind = 'meta';
		}

		for (const badge of badges) {
			badge.classList.add('gst-badge');
			urlRow.appendChild(badge);
		}

		if (menuWrap) {
			menuWrap.classList.add('gst-menu');
			const menuBtn = menuWrap.querySelector('[role="button"]');
			if (menuBtn) {
				let p = menuBtn.parentElement;
				while (p && p !== menuWrap) {
					p.classList.add('gst-menu-inner');
					p = p.parentElement;
				}
			}
			urlRow.appendChild(menuWrap);
		}

		titleSpan.after(urlRow);

		if (menuRow) {
			menuRow.dataset.gstGhost = '1';
		}

		hdr.dataset.gstProcessed = '1';
	}

	function processAllHeaders() {
		const headers = document.querySelectorAll(HEADER_SELECTOR);
		if (headers.length === 0) return;

		// Batch reads (including getComputedStyle for inline badges) before writes to avoid layout thrashing.
		const tasks = [];
		for (const hdr of headers) {
			const task = collectHeaderTask(hdr);
			if (task) tasks.push(task);
		}
		for (const task of tasks) {
			applyHeaderTask(task);
		}
	}

	const SYNC_NAV = 1;
	const SYNC_HEADERS = 2;
	const SYNC_ALL = SYNC_NAV | SYNC_HEADERS;

	function sync(mask = SYNC_ALL) {
		if (mask & SYNC_NAV) pinWebTab();
		if (mask & SYNC_HEADERS) processAllHeaders();
	}

	// --- 3. Boot, Zero-FOUC CSS Injection & Scoped MutationObserver ---

	let syncRaf = 0;
	let pendingMask = 0;
	function scheduleSync(mask) {
		pendingMask |= mask;
		if (syncRaf) return;
		syncRaf = requestAnimationFrame(() => {
			const maskToRun = pendingMask;
			pendingMask = 0;
			syncRaf = 0;
			sync(maskToRun);
		});
	}

	function classifyAddedElement(el) {
		if (
			!el.isConnected ||
			el.classList.contains('gst-url-row') ||
			el.classList.contains('gst-site-extra') ||
			el.classList.contains('gst-url-path') ||
			el.hasAttribute('data-gst-web-tab')
		) {
			return 0;
		}
		const tag = el.tagName;
		if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'LINK' || tag === 'SVG' || tag === 'IMG') {
			return 0;
		}
		if (el.closest('[data-gst-processed="1"]')) return 0;

		let mask = 0;
		if (tag === 'CITE' || tag === 'H3' || el.getElementsByTagName('cite').length > 0) {
			mask |= SYNC_HEADERS;
		}
		if (cachedNavList && cachedNavList.isConnected) {
			if (cachedNavList.contains(el)) mask |= SYNC_NAV;
		} else if (el.getAttribute('role') === 'list' || el.querySelector('[role="list"]')) {
			mask |= SYNC_NAV;
		}
		return mask;
	}

	function classifyMutations(mutations) {
		let mask = 0;
		for (const m of mutations) {
			for (const node of m.addedNodes) {
				if (node.nodeType !== Node.ELEMENT_NODE) continue;
				mask |= classifyAddedElement(/** @type {Element} */ (node));
				if (mask === SYNC_ALL) return SYNC_ALL;
			}
		}
		return mask;
	}

	let observer = null;
	function startObserver() {
		if (observer) return;
		const target = document.getElementById('cnt') || document.body;
		if (!target) return;

		observer = new MutationObserver((mutations) => {
			const mask = classifyMutations(mutations);
			if (mask) scheduleSync(mask);
		});
		observer.observe(target, { childList: true, subtree: true });
	}

	let bootObserver = null;
	function ensureHeadStyles() {
		if (document.documentElement) {
			document.documentElement.classList.add(ROOT_CLASS);
			injectStyles();
			return true;
		}
		if (!bootObserver) {
			bootObserver = new MutationObserver(() => {
				if (document.documentElement) {
					bootObserver.disconnect();
					bootObserver = null;
					document.documentElement.classList.add(ROOT_CLASS);
					injectStyles();
				}
			});
			bootObserver.observe(document, { childList: true });
		}
		return false;
	}

	function run() {
		ensureHeadStyles();
		sync(SYNC_ALL);
		startObserver();
	}

	// Idempotent re-entry hook (also keeps future bookmarklet re-runs safe).
	if (typeof window.__gstRun === 'function') {
		window.__gstRun();
		return;
	}
	window.__gstRun = run;

	// Inject CSS immediately at document-start for zero FOUC.
	ensureHeadStyles();

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', run, { once: true });
	} else {
		run();
	}
})();
