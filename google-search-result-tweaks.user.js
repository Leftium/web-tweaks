// ==UserScript==
// @name         Google Search Result Tweaks
// @namespace    Leftium.com
// @author       Leftium
// @version      0.1.1
// @description  Kagi-inspired Google Search result redesign: title above URL, simplified single-row URLs, unbadged 16px favicons, pinned Web tab after All, and inline three-dot menu.
// @license      MIT
// @homepageURL  https://web-tweaks.leftium.com/
// @supportURL   https://github.com/Leftium/web-tweaks/issues
// @include      https://www.google.*/search?*
// @include      https://google.*/search?*
// @noframes
// @run-at       document-start
// @grant        none
// ==/UserScript==
(function() {
	"use strict";
	// userscripts/shared/dom.ts
	/**
	* Inject or update a `<style>` element with a deterministic ID.
	* Safe at `document-start` when `document.head` may not exist yet.
	*/
	function injectStyle(id, css) {
		const existing = document.getElementById(id);
		if (existing) {
			if (existing.textContent !== css) existing.textContent = css;
			return true;
		}
		const mount = document.head || document.documentElement;
		if (!mount) return false;
		const style = document.createElement("style");
		style.id = id;
		style.textContent = css;
		mount.appendChild(style);
		return true;
	}
	/**
	* Update the visible label text inside an element without using `innerHTML`,
	* preserving inner wrapper markup when non-empty text nodes already exist.
	*/
	function setElementTextLabel(root, label) {
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		const textNodes = [];
		let node;
		while (node = walker.nextNode()) if ((node.nodeValue ?? "").trim()) textNodes.push(node);
		if (textNodes.length > 0) {
			textNodes[0].nodeValue = label;
			for (let i = 1; i < textNodes.length; i += 1) textNodes[i].nodeValue = "";
		} else root.textContent = label;
	}
	/**
	* Strip a list of attributes from an element and all of its descendants.
	*/
	function stripAttributes(root, attrs) {
		const stack = [root];
		while (stack.length > 0) {
			const el = stack.pop();
			if (!el) continue;
			for (const attr of attrs) if (el.hasAttribute(attr)) el.removeAttribute(attr);
			for (let i = 0; i < el.children.length; i += 1) stack.push(el.children[i]);
		}
	}
	/**
	* Run a callback as soon as `document.documentElement` exists (immediately if already present).
	*/
	function onDocumentElementReady(callback) {
		if (document.documentElement) {
			callback();
			return;
		}
		const observer = new MutationObserver(() => {
			if (document.documentElement) {
				observer.disconnect();
				callback();
			}
		});
		observer.observe(document, { childList: true });
	}
	// userscripts/google-search-result-tweaks/src/url-format.ts
	function parseSearchParams(href, origin) {
		if (!href) return null;
		try {
			const url = new URL(href, origin);
			if (url.pathname !== "/search") return null;
			return url.searchParams;
		} catch {
			return null;
		}
	}
	function isWebParams(params) {
		if (!params) return false;
		const udm = params.get("udm");
		return udm === "14" || udm === "web";
	}
	function isAllParams(params) {
		if (!params) return false;
		return !params.get("udm") && !params.get("tbm");
	}
	function buildFallbackWebHref(currentHref) {
		const url = new URL(currentHref);
		url.searchParams.set("udm", "14");
		url.searchParams.delete("tbm");
		url.searchParams.delete("start");
		return url.pathname + url.search;
	}
	function resolveTargetUrl(rawHref, origin) {
		if (!rawHref) return null;
		try {
			let url = new URL(rawHref, origin);
			if (/(?:^|\.)google\.[^/]+$/i.test(url.hostname) && url.pathname === "/url") {
				const nested = url.searchParams.get("url") || url.searchParams.get("q");
				if (nested) url = new URL(nested);
			}
			if (url.protocol !== "http:" && url.protocol !== "https:") return null;
			return url;
		} catch {
			return null;
		}
	}
	function stripWww(host) {
		return host.replace(/^www\.(?=[^/\s›]+\.[^/\s›]+)/i, "");
	}
	function isCiteTextUrl(rawCiteText, hasBreadcrumbSpan, targetUrl) {
		const raw = rawCiteText.trim();
		if (!raw) return false;
		if (/^https?:\/\//i.test(raw) || /^www\./i.test(raw)) return true;
		if (typeof hasBreadcrumbSpan === "function" ? hasBreadcrumbSpan() : hasBreadcrumbSpan) return true;
		if (targetUrl) {
			const bareHost = stripWww(targetUrl.hostname).toLowerCase();
			const lower = raw.toLowerCase();
			if (lower === bareHost || lower.startsWith(`${bareHost}/`) || lower.startsWith(`${bareHost} `) || lower.startsWith(`${bareHost}›`)) return true;
		}
		return false;
	}
	function simplifyUrlText(text, hasSpan) {
		let val = text.replace(/^(\s*)(?:https?:\/\/)?(?:www\.(?=[^/\s›]+\.[^/\s›]+))?/i, "$1");
		if (!hasSpan) val = val.replace(/\/+(\s*)$/, "$1");
		return val;
	}
	function formatHrefParts(targetUrl) {
		const host = stripWww(targetUrl.hostname);
		const segments = targetUrl.pathname.split("/").filter(Boolean).slice(0, 6).map((seg) => {
			try {
				return decodeURIComponent(seg);
			} catch {
				return seg;
			}
		});
		return {
			host,
			pathText: segments.length > 0 ? ` › ${segments.join(" › ")}` : "",
			normalizedPath: segments.join("/").toLowerCase()
		};
	}
	function extractUniqueSiteExtra(siteName, normalizedPath, host) {
		if (!siteName) return "";
		const parts = siteName.split(/\s*·\s*/).map((p) => p.trim()).filter(Boolean);
		if (parts.length < 2) return "";
		const extra = parts.slice(1).join(" · ");
		const extraNorm = extra.toLowerCase().replace(/^\/+/, "");
		if (!extraNorm) return "";
		if (normalizedPath.includes(extraNorm) || host.toLowerCase().includes(extraNorm)) return "";
		return extra;
	}
	// userscripts/google-search-result-tweaks/src/headers.ts
	var HEADER_SELECTOR = ":is(#search, #botstuff) div:not([data-gst-processed]):has(> span > a > h3):has(> span > a > div cite):not(#rhs *, #tads *, #tadsb *, [data-text-ad] *)";
	function isCiteUrl(cite, targetUrl) {
		return isCiteTextUrl(cite.textContent ?? "", () => {
			const firstSpan = cite.querySelector(":scope > span");
			return Boolean(firstSpan && (firstSpan.textContent ?? "").includes("›"));
		}, targetUrl);
	}
	function findFirstNonEmptyTextNode(root) {
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		let node;
		while (node = walker.nextNode()) if ((node.nodeValue ?? "").trim()) return node;
		return null;
	}
	function simplifyUrlCite(cite) {
		const textNode = findFirstNonEmptyTextNode(cite);
		if (!textNode) return;
		const hasSpan = Boolean(cite.querySelector(":scope > span"));
		textNode.nodeValue = simplifyUrlText(textNode.nodeValue ?? "", hasSpan);
	}
	function enhanceForumMetaRow(cite, textCol, siteDiv, targetUrl) {
		if (!textCol || !siteDiv) return;
		const siteSpan = siteDiv.querySelector(":scope > span");
		if (!siteSpan) return;
		const hasCiteText = Boolean((cite.textContent ?? "").trim());
		let extraEl = textCol.querySelector(":scope > .gst-site-extra");
		if (targetUrl) {
			const originalSiteName = (siteSpan.textContent ?? "").trim();
			const { host, pathText, normalizedPath } = formatHrefParts(targetUrl);
			const extraContext = extractUniqueSiteExtra(originalSiteName, normalizedPath, host);
			siteSpan.textContent = "";
			siteSpan.appendChild(document.createTextNode(host));
			if (pathText) {
				const pathSpan = document.createElement("span");
				pathSpan.className = "gst-url-path";
				pathSpan.textContent = pathText;
				siteSpan.appendChild(pathSpan);
			}
			if (extraContext && !extraEl) {
				extraEl = document.createElement("span");
				extraEl.className = "gst-site-extra";
				const extraText = document.createElement("span");
				extraText.textContent = extraContext;
				extraEl.appendChild(extraText);
				siteDiv.after(extraEl);
			}
		}
		const hasSiteText = Boolean((siteSpan.textContent ?? "").trim());
		siteDiv.classList.toggle("gst-has-sep", hasSiteText && (Boolean(extraEl) || hasCiteText));
		if (extraEl) extraEl.classList.toggle("gst-has-sep", hasCiteText);
	}
	function findVisibleBadges(menuRow) {
		if (!menuRow) return [];
		const ghostCite = menuRow.querySelector("cite");
		const parent = ghostCite?.parentElement;
		if (!parent || parent.children.length < 2) return [];
		const badges = [];
		for (const child of parent.children) {
			if (child === ghostCite) continue;
			if (!child.textContent || !child.textContent.trim()) continue;
			if (getComputedStyle(child).visibility === "visible") badges.push(child);
		}
		return badges;
	}
	function collectHeaderTask(hdr) {
		if (hdr.getAttribute("data-gst-processed") === "1") return null;
		const titleSpan = hdr.querySelector(":scope > span:has(> a > h3)");
		const mainLink = titleSpan?.querySelector(":scope > a:has(> h3)");
		const urlDiv = mainLink?.querySelector(":scope > div:has(cite)");
		const cite = urlDiv?.querySelector("cite");
		if (!titleSpan || !mainLink || !urlDiv || !cite) return null;
		const menuRow = hdr.querySelector(":scope > div:has([role=\"button\"])");
		return {
			hdr,
			titleSpan,
			mainLink,
			urlDiv,
			cite,
			menuRow,
			menuWrap: menuRow?.querySelector(":scope > div:has([role=\"button\"])") || null,
			badges: findVisibleBadges(menuRow)
		};
	}
	function applyHeaderTask(task) {
		const { hdr, titleSpan, mainLink, urlDiv, cite, menuRow, menuWrap, badges } = task;
		titleSpan.classList.add("gst-title-wrap");
		const urlRow = document.createElement("span");
		urlRow.className = "gst-url-row";
		const urlLink = document.createElement("a");
		urlLink.className = "gst-url-link";
		urlLink.tabIndex = -1;
		const rawHref = mainLink.getAttribute("href");
		if (rawHref) urlLink.setAttribute("href", rawHref);
		for (const attr of [
			"target",
			"rel",
			"ping"
		]) {
			const val = mainLink.getAttribute(attr);
			if (val !== null) urlLink.setAttribute(attr, val);
		}
		urlDiv.classList.add("gst-url-box");
		urlLink.appendChild(urlDiv);
		urlRow.appendChild(urlLink);
		const citeDiv = cite.parentElement && cite.parentElement !== urlDiv && urlDiv.contains(cite.parentElement) ? cite.parentElement : null;
		const textCol = citeDiv?.parentElement && citeDiv.parentElement !== urlDiv && urlDiv.contains(citeDiv.parentElement) ? citeDiv.parentElement : null;
		const innerRow = textCol?.parentElement && urlDiv.contains(textCol.parentElement) ? textCol.parentElement : null;
		const faviconWrap = innerRow?.querySelector(":scope > span[aria-hidden=\"true\"]") || null;
		const siteDiv = textCol ? [...textCol.children].find((el) => el !== citeDiv && !el.querySelector("cite")) || null : null;
		if (innerRow) innerRow.classList.add("gst-url-inner");
		if (faviconWrap) faviconWrap.classList.add("gst-favicon");
		if (textCol) textCol.classList.add("gst-text-col");
		if (citeDiv) citeDiv.classList.add("gst-cite-wrap");
		if (siteDiv) siteDiv.classList.add("gst-site-wrap");
		const targetUrl = resolveTargetUrl(mainLink.href, location.origin);
		if (isCiteUrl(cite, targetUrl)) {
			simplifyUrlCite(cite);
			hdr.setAttribute("data-gst-kind", "url");
		} else {
			enhanceForumMetaRow(cite, textCol, siteDiv, targetUrl);
			hdr.setAttribute("data-gst-kind", "meta");
		}
		for (const badge of badges) {
			badge.classList.add("gst-badge");
			urlRow.appendChild(badge);
		}
		if (menuWrap) {
			menuWrap.classList.add("gst-menu");
			const menuBtn = menuWrap.querySelector("[role=\"button\"]");
			if (menuBtn) {
				let p = menuBtn.parentElement;
				while (p && p !== menuWrap) {
					p.classList.add("gst-menu-inner");
					p = p.parentElement;
				}
			}
			urlRow.appendChild(menuWrap);
		}
		titleSpan.after(urlRow);
		if (menuRow) menuRow.setAttribute("data-gst-ghost", "1");
		hdr.setAttribute("data-gst-processed", "1");
	}
	function processAllHeaders() {
		const headers = document.querySelectorAll(HEADER_SELECTOR);
		if (headers.length === 0) return;
		const tasks = [];
		for (const hdr of headers) {
			const task = collectHeaderTask(hdr);
			if (task) tasks.push(task);
		}
		for (const task of tasks) applyHeaderTask(task);
	}
	// userscripts/google-search-result-tweaks/src/nav.ts
	var STRIP_TAB_ATTRS = [
		"id",
		"jsaction",
		"jsname",
		"jscontroller",
		"jsdata",
		"data-hveid",
		"data-ved"
	];
	var cachedNavList = null;
	function getCachedNavList() {
		return cachedNavList;
	}
	function isMoreItem(item) {
		return Boolean(item.querySelector("[aria-controls], g-popup, g-menu"));
	}
	function isSelectedItem(item) {
		return Boolean(item.querySelector("[aria-current=\"page\"], [selected]:not([selected=\"false\"])"));
	}
	function getNavList() {
		if (cachedNavList && cachedNavList.isConnected) return cachedNavList;
		const lists = document.querySelectorAll("div[role=\"navigation\"] div[role=\"list\"]");
		for (const list of lists) if (!list.closest("#hdtb") && !list.closest("[role=\"listitem\"]")) {
			cachedNavList = list;
			return list;
		}
		cachedNavList = null;
		return null;
	}
	function findMoreMenuEntry(moreItem, link) {
		const legacy = link.closest("g-menu-item");
		if (legacy) return legacy;
		const dropdownList = moreItem.querySelector("[role=\"list\"]");
		if (dropdownList) {
			let node = link;
			while (node && node.parentElement !== dropdownList) node = node.parentElement;
			if (node) return node;
		}
		return link.closest("[role=\"listitem\"]") || link;
	}
	function findTemplateTab(items) {
		for (const item of items) {
			if (isMoreItem(item) || isSelectedItem(item)) continue;
			const a = item.querySelector(":scope > a[href]");
			if (!a) continue;
			const params = parseSearchParams(a.getAttribute("href"), location.origin);
			if (params && params.get("udm") === "50") continue;
			return item;
		}
		for (const item of items) {
			if (isMoreItem(item) || isSelectedItem(item)) continue;
			if (item.querySelector("a[href]")) return item;
		}
		return null;
	}
	function createPinnedWebTab(templateItem, href, label) {
		const clone = templateItem.cloneNode(true);
		if (!(clone instanceof Element)) return null;
		stripAttributes(clone, STRIP_TAB_ATTRS);
		clone.setAttribute("data-gst-web-tab", "1");
		for (const icon of clone.querySelectorAll("svg, img")) icon.remove();
		const a = clone.querySelector("a");
		if (!a) return null;
		a.setAttribute("href", href);
		a.removeAttribute("aria-disabled");
		a.removeAttribute("ping");
		for (const el of clone.querySelectorAll("[aria-current], [selected]")) {
			el.removeAttribute("aria-current");
			el.removeAttribute("selected");
		}
		setElementTextLabel(a, label);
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
		let allTab = null;
		for (const item of items) {
			if (isMoreItem(item)) continue;
			if (onAllPage && isSelectedItem(item)) {
				allTab = item;
				break;
			}
			const a = item.querySelector("a[href]");
			if (a && isAllParams(parseSearchParams(a.getAttribute("href"), location.origin))) {
				allTab = item;
				break;
			}
		}
		if (!allTab) for (const item of items) {
			if (isMoreItem(item)) continue;
			const a = item.querySelector("a[href]");
			const params = a ? parseSearchParams(a.getAttribute("href"), location.origin) : null;
			if (params && params.get("udm") === "50") continue;
			allTab = item;
			break;
		}
		if (!allTab) return;
		const moreItem = items.find(isMoreItem) || null;
		let moreWebLink = null;
		if (moreItem) {
			for (const a of moreItem.querySelectorAll("a[href]")) if (isWebParams(parseSearchParams(a.getAttribute("href"), location.origin))) {
				moreWebLink = a;
				break;
			}
		}
		const clonedWebTab = list.querySelector(":scope > [data-gst-web-tab=\"1\"]");
		let nativeWebTab = null;
		for (const item of items) {
			if (item === allTab || item === clonedWebTab || isMoreItem(item)) continue;
			if (onWebPage && isSelectedItem(item)) {
				nativeWebTab = item;
				break;
			}
			const a = item.querySelector("a[href]");
			if (a && isWebParams(parseSearchParams(a.getAttribute("href"), location.origin))) {
				nativeWebTab = item;
				break;
			}
		}
		const webTab = nativeWebTab || clonedWebTab;
		if (nativeWebTab && clonedWebTab) clonedWebTab.remove();
		if (webTab) {
			if (!webTab.getAttribute("data-gst-web-tab")) webTab.setAttribute("data-gst-web-tab", "native");
			if (webTab === clonedWebTab && moreWebLink && clonedWebTab.getAttribute("data-gst-web-source") !== "more") {
				const a = clonedWebTab.querySelector("a");
				const moreHref = moreWebLink.getAttribute("href");
				const moreLabel = (moreWebLink.textContent ?? "").trim();
				if (a && moreHref) a.setAttribute("href", moreHref);
				if (a && moreLabel) setElementTextLabel(a, moreLabel);
				clonedWebTab.setAttribute("data-gst-web-source", "more");
			}
			if (allTab.nextElementSibling !== webTab) allTab.after(webTab);
		} else {
			const templateTab = findTemplateTab(items);
			if (!templateTab) return;
			const pinned = createPinnedWebTab(templateTab, moreWebLink?.getAttribute("href") || buildFallbackWebHref(location.href), (moreWebLink?.textContent ?? "").trim() || "Web");
			if (!pinned) return;
			pinned.setAttribute("data-gst-web-source", moreWebLink ? "more" : "fallback");
			allTab.after(pinned);
		}
		if (moreItem && moreWebLink) {
			const entry = findMoreMenuEntry(moreItem, moreWebLink);
			if (entry.getAttribute("data-gst-hidden-more") !== "1") entry.setAttribute("data-gst-hidden-more", "1");
		}
	}
	// userscripts/google-search-result-tweaks/src/styles.css?raw
	var styles_default = "html.gst-js {\n	--gst-text: var(--YLNNHc, var(--COEmY, currentColor));\n	--gst-muted: var(--bbQxAb, var(--IXoxUe, color-mix(in srgb, var(--gst-text) 72%, transparent)));\n	--gst-favicon-size: 16px;\n	--gst-favicon-gap: 6px;\n	--gst-url-row-height: 20px;\n	--gst-url-font-size: 13px;\n	--gst-menu-size: 22px;\n	--gst-menu-gap: 8px;\n\n	& [data-gst-hidden-more='1'] {\n		display: none !important;\n	}\n\n	/* Frame-0 pre-process FOUC guard: keeps title above URL and locks URL row height\n	 * while HTML is still streaming or before rAF processes infinite-scroll batches.\n	 * Short-circuits immediately once JS stamps data-gst-processed='1'. */\n	&\n		:is(#search, #botstuff)\n		div:not([data-gst-processed='1']):has(> span > a > h3):has(> span > a > div cite):not(\n			#rhs *,\n			#tads *,\n			#tadsb *,\n			[data-text-ad] *\n		) {\n		display: flex !important;\n		flex-direction: column !important;\n		align-items: stretch !important;\n		margin-block-end: 4px !important;\n\n		& > span:has(> a > h3) {\n			position: static !important;\n			display: block !important;\n			transform: none !important;\n\n			& > a:has(> h3) {\n				display: flex !important;\n				flex-direction: column !important;\n				align-items: flex-start !important;\n				width: 100% !important;\n				max-width: 100% !important;\n				pointer-events: none !important;\n\n				& > h3 {\n					order: 1 !important;\n					position: static !important;\n					transform: none !important;\n					margin: 0 !important;\n					padding: 0 0 2px !important;\n					max-width: 100% !important;\n					pointer-events: auto !important;\n				}\n\n				& > br {\n					display: none !important;\n				}\n\n				& > div:has(cite) {\n					order: 2 !important;\n					position: static !important;\n					transform: none !important;\n					height: var(--gst-url-row-height) !important;\n					min-height: var(--gst-url-row-height) !important;\n					margin: 0 !important;\n					padding: 0 !important;\n					overflow: hidden !important;\n					pointer-events: auto !important;\n\n					& span[aria-hidden='true'] {\n						width: var(--gst-favicon-size) !important;\n						height: var(--gst-favicon-size) !important;\n						background: transparent !important;\n						border: 0 !important;\n					}\n				}\n			}\n		}\n\n		/* Visually suppress the unmoved ghost menu row without changing visibility\n		 * so findVisibleBadges() can still read computed visibility on inline badges. */\n		& > div:has([role='button']) {\n			height: 0 !important;\n			max-height: 0 !important;\n			margin: 0 !important;\n			padding: 0 !important;\n			overflow: hidden !important;\n			opacity: 0 !important;\n			pointer-events: none !important;\n		}\n	}\n\n	/* Processed organic result headers (flat class/attribute selectors, zero :has()). */\n	& div[data-gst-processed='1'] {\n		display: flex !important;\n		flex-direction: column !important;\n		align-items: stretch !important;\n		margin-block-end: 4px !important;\n\n		& > [data-gst-ghost='1'] {\n			display: none !important;\n		}\n\n		& > .gst-title-wrap {\n			position: static !important;\n			display: block !important;\n			transform: none !important;\n\n			& > a {\n				display: flex !important;\n				flex-direction: column !important;\n				align-items: flex-start !important;\n				width: 100% !important;\n				max-width: 100% !important;\n				pointer-events: none !important;\n\n				& > h3 {\n					position: static !important;\n					transform: none !important;\n					margin: 0 !important;\n					padding: 0 0 2px !important;\n					max-width: 100% !important;\n					pointer-events: auto !important;\n				}\n\n				& > br {\n					display: none !important;\n				}\n			}\n		}\n\n		& > span.gst-url-row {\n			display: flex !important;\n			flex-direction: row !important;\n			align-items: center !important;\n			gap: 4px !important;\n			max-width: 100% !important;\n			min-width: 0 !important;\n			height: var(--gst-url-row-height) !important;\n			min-height: var(--gst-url-row-height) !important;\n			margin: 0 !important;\n			padding: 0 !important;\n\n			& > a.gst-url-link {\n				display: flex !important;\n				align-items: center !important;\n				flex: 0 1 auto !important;\n				min-width: 0 !important;\n				max-width: 100% !important;\n				height: var(--gst-url-row-height) !important;\n				color: inherit !important;\n				text-decoration: none !important;\n				pointer-events: auto !important;\n			}\n\n			& .gst-url-box {\n				position: static !important;\n				transform: none !important;\n				min-width: 0 !important;\n				max-width: 100% !important;\n				width: auto !important;\n				height: var(--gst-url-row-height) !important;\n				min-height: var(--gst-url-row-height) !important;\n				margin: 0 !important;\n				padding: 0 !important;\n				line-height: var(--gst-url-row-height) !important;\n				pointer-events: auto !important;\n			}\n\n			& .gst-url-inner {\n				display: flex !important;\n				flex-direction: row !important;\n				align-items: center !important;\n				height: var(--gst-url-row-height) !important;\n				min-height: var(--gst-url-row-height) !important;\n				min-width: 0 !important;\n			}\n\n			/* Unbadged 16x16 favicon (covers both 18px-in-circle and 26px-badged variants). */\n			& .gst-favicon {\n				display: inline-flex !important;\n				align-items: center !important;\n				justify-content: center !important;\n				flex: 0 0 auto !important;\n				width: var(--gst-favicon-size) !important;\n				height: var(--gst-favicon-size) !important;\n				margin: 0 !important;\n				margin-inline-end: var(--gst-favicon-gap) !important;\n				padding: 0 !important;\n				background: transparent !important;\n				border: 0 !important;\n				border-radius: 0 !important;\n\n				& > span,\n				& > div,\n				& > span > div,\n				& img,\n				& svg {\n					display: block !important;\n					width: var(--gst-favicon-size) !important;\n					height: var(--gst-favicon-size) !important;\n					min-width: var(--gst-favicon-size) !important;\n					min-height: var(--gst-favicon-size) !important;\n					max-width: var(--gst-favicon-size) !important;\n					max-height: var(--gst-favicon-size) !important;\n					margin: 0 !important;\n					padding: 0 !important;\n					background: transparent !important;\n					border: 0 !important;\n					border-radius: 2px !important;\n					box-shadow: none !important;\n					object-fit: contain !important;\n				}\n			}\n\n			& .gst-text-col {\n				display: flex !important;\n				flex-direction: row !important;\n				align-items: center !important;\n				min-width: 0 !important;\n				height: var(--gst-url-row-height) !important;\n				line-height: var(--gst-url-row-height) !important;\n				overflow: hidden !important;\n			}\n\n			& .gst-cite-wrap,\n			& .gst-site-wrap {\n				display: inline-flex !important;\n				align-items: center !important;\n				flex: 0 1 auto !important;\n				min-width: 0 !important;\n				height: var(--gst-url-row-height) !important;\n				line-height: var(--gst-url-row-height) !important;\n				margin: 0 !important;\n				padding: 0 !important;\n			}\n\n			& .gst-cite-wrap > cite,\n			& .gst-site-wrap > span {\n				display: block !important;\n				height: var(--gst-url-row-height) !important;\n				margin: 0 !important;\n				padding: 0 !important;\n				font-size: var(--gst-url-font-size) !important;\n				line-height: var(--gst-url-row-height) !important;\n				white-space: nowrap !important;\n				overflow: hidden !important;\n				text-overflow: ellipsis !important;\n			}\n\n			& .gst-site-wrap > span {\n				color: var(--gst-text) !important;\n			}\n\n			& .gst-has-sep::after {\n				content: '·';\n				flex: 0 0 auto;\n				margin-inline: 5px;\n				color: var(--gst-muted);\n				font-size: var(--gst-url-font-size);\n				line-height: var(--gst-url-row-height);\n			}\n\n			& > .gst-badge {\n				display: inline-flex !important;\n				align-items: center !important;\n				flex: 0 0 auto !important;\n				position: static !important;\n				margin: 0 !important;\n				visibility: visible !important;\n				pointer-events: auto !important;\n			}\n\n			& > .gst-menu {\n				position: relative !important;\n				inset: auto !important;\n				display: inline-flex !important;\n				align-items: center !important;\n				justify-content: center !important;\n				flex: 0 0 auto !important;\n				width: var(--gst-menu-size) !important;\n				height: var(--gst-url-row-height) !important;\n				margin: 0 !important;\n				margin-inline-start: var(--gst-menu-gap) !important;\n				padding: 0 !important;\n				visibility: visible !important;\n				pointer-events: auto !important;\n				opacity: 0.45;\n\n				@media (prefers-reduced-motion: no-preference) {\n					transition: opacity 0.15s ease;\n				}\n\n				& .gst-menu-inner {\n					display: inline-flex !important;\n					align-items: center !important;\n					justify-content: center !important;\n					width: var(--gst-menu-size) !important;\n					height: var(--gst-url-row-height) !important;\n					line-height: 1 !important;\n					margin: 0 !important;\n					padding: 0 !important;\n				}\n\n				& [role='button'] {\n					display: inline-flex !important;\n					align-items: center !important;\n					justify-content: center !important;\n					width: var(--gst-menu-size) !important;\n					height: var(--gst-menu-size) !important;\n					margin: 0 !important;\n					padding: 0 !important;\n\n					& > span {\n						position: static !important;\n						inset: auto !important;\n						display: inline-flex !important;\n						align-items: center !important;\n						justify-content: center !important;\n						width: var(--gst-menu-size) !important;\n						height: var(--gst-menu-size) !important;\n					}\n				}\n			}\n		}\n\n		&:is(:hover, :focus-within) > span.gst-url-row > .gst-menu {\n			opacity: 1;\n		}\n\n		/* URL cards (including bare root domains): hide redundant site name. */\n		&[data-gst-kind='url'] > span.gst-url-row .gst-site-wrap {\n			display: none !important;\n		}\n\n		/* Forum/social metadata cards: let surfaced URL truncate while keeping\n		 * optional channel/context + engagement metadata visible on the same row. */\n		&[data-gst-kind='meta'] > span.gst-url-row {\n			& .gst-site-wrap .gst-url-path {\n				color: var(--gst-muted) !important;\n			}\n\n			& .gst-site-extra {\n				display: inline-flex !important;\n				align-items: center !important;\n				flex: 0 0 auto !important;\n				height: var(--gst-url-row-height) !important;\n				font-size: var(--gst-url-font-size) !important;\n				line-height: var(--gst-url-row-height) !important;\n				color: var(--gst-muted) !important;\n\n				& > span {\n					display: block !important;\n					max-width: 180px !important;\n					white-space: nowrap !important;\n					overflow: hidden !important;\n					text-overflow: ellipsis !important;\n				}\n			}\n\n			& .gst-cite-wrap {\n				flex: 0 0 auto !important;\n			}\n		}\n	}\n}\n";
	// userscripts/google-search-result-tweaks/src/index.ts
	var STYLE_ID = "gst-style";
	var ROOT_CLASS = "gst-js";
	var SYNC_NAV = 1;
	var SYNC_HEADERS = 2;
	var SYNC_ALL = 3;
	function sync(mask = SYNC_ALL) {
		if (mask & SYNC_NAV) pinWebTab();
		if (mask & SYNC_HEADERS) processAllHeaders();
	}
	var syncRaf = 0;
	var pendingMask = 0;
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
		if (!el.isConnected || el.classList.contains("gst-url-row") || el.classList.contains("gst-site-extra") || el.classList.contains("gst-url-path") || el.hasAttribute("data-gst-web-tab")) return 0;
		const tag = el.tagName;
		if (tag === "STYLE" || tag === "SCRIPT" || tag === "LINK" || tag === "SVG" || tag === "IMG") return 0;
		if (el.closest("[data-gst-processed=\"1\"]")) return 0;
		let mask = 0;
		if (tag === "CITE" || tag === "H3" || el.getElementsByTagName("cite").length > 0) mask |= SYNC_HEADERS;
		const cachedNavList = getCachedNavList();
		if (cachedNavList && cachedNavList.isConnected) {
			if (cachedNavList.contains(el)) mask |= SYNC_NAV;
		} else if (el.getAttribute("role") === "list" || el.querySelector("[role=\"list\"]")) mask |= SYNC_NAV;
		return mask;
	}
	function classifyMutations(mutations) {
		let mask = 0;
		for (const m of mutations) for (const node of m.addedNodes) {
			if (node.nodeType !== Node.ELEMENT_NODE) continue;
			mask |= classifyAddedElement(node);
			if (mask === SYNC_ALL) return SYNC_ALL;
		}
		return mask;
	}
	var observer = null;
	function startObserver() {
		if (observer) return;
		const target = document.getElementById("cnt") || document.body;
		if (!target) return;
		observer = new MutationObserver((mutations) => {
			const mask = classifyMutations(mutations);
			if (mask) scheduleSync(mask);
		});
		observer.observe(target, {
			childList: true,
			subtree: true
		});
	}
	var bootPending = false;
	function ensureHeadStyles() {
		if (document.documentElement) {
			document.documentElement.classList.add(ROOT_CLASS);
			injectStyle(STYLE_ID, styles_default);
			return true;
		}
		if (!bootPending) {
			bootPending = true;
			onDocumentElementReady(() => {
				bootPending = false;
				document.documentElement.classList.add(ROOT_CLASS);
				injectStyle(STYLE_ID, styles_default);
			});
		}
		return false;
	}
	function run() {
		ensureHeadStyles();
		sync(SYNC_ALL);
		startObserver();
	}
	if (typeof window.__gstRun === "function") window.__gstRun();
	else {
		window.__gstRun = run;
		ensureHeadStyles();
		if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
		else run();
	}
})();
