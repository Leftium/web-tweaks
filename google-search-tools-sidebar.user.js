// ==UserScript==
// @name         Google Search Tools Sidebar
// @namespace    Leftium.com
// @author       Leftium
// @version      0.1.0
// @description  Moves Google Search Tools filters into a compact left sidebar on desktop with zero layout jump, Past 3/6 months and Pre-AI presets, concise labels, active custom range display, and click-to-reset filters.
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
	// userscripts/google-search-tools-sidebar/src/filters.ts
	var INCOMPATIBLE_UDM = /* @__PURE__ */ new Set([
		"1",
		"3",
		"5",
		"8",
		"15",
		"28",
		"44",
		"48",
		"50",
		"places",
		"products",
		"jobs",
		"shopping",
		"flights",
		"finance",
		"maps",
		"patents",
		"lodging",
		"lens"
	]);
	var INCOMPATIBLE_TBM = /* @__PURE__ */ new Set([
		"shop",
		"lcl",
		"map",
		"flm",
		"fin",
		"pts"
	]);
	var EXTRA_TIME_PRESETS = [{
		code: "m3",
		label: "Past 3 months"
	}, {
		code: "m6",
		label: "Past 6 months"
	}];
	var PRE_AI_PRESET = {
		default: {
			code: "pre-ai-2023",
			cdMax: "12/31/2022",
			label: "Pre-AI (<2023)",
			title: "Results up to Dec 31, 2022"
		},
		images: {
			code: "pre-ai-2022",
			cdMax: "12/31/2021",
			label: "Pre-AI (<2022)",
			title: "Results up to Dec 31, 2021"
		}
	};
	var LICENSE_LABELS = {
		default: "Any license",
		cl: "Creative Commons",
		ol: "Commercial & other"
	};
	var TRACKED_TBS_KEYS = [
		"qdr",
		"li",
		"ar",
		"sbd",
		"dur",
		"hq",
		"cc",
		"srcf",
		"isz",
		"isc",
		"ic",
		"itp",
		"il",
		"sur"
	];
	var COMPACT_NUMBER_FORMAT = new Intl.NumberFormat("en-US", {
		notation: "compact",
		maximumFractionDigits: 1
	});
	/**
	* Parse a Google `tbs` query parameter string (comma-separated `key:value` tokens).
	*/
	function parseTbs(tbsRaw) {
		const map = /* @__PURE__ */ new Map();
		if (!tbsRaw) return map;
		for (const part of tbsRaw.split(",")) {
			const idx = part.indexOf(":");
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
	function parsePageState(search) {
		const params = new URLSearchParams(search);
		const udm = (params.get("udm") ?? "").toLowerCase();
		const tbm = (params.get("tbm") ?? "").toLowerCase();
		const tbsRaw = params.get("tbs") ?? "";
		const lrRaw = params.get("lr") ?? "";
		return {
			udm,
			tbm,
			tbsRaw,
			lrRaw,
			tbs: parseTbs(tbsRaw),
			isEligible: !INCOMPATIBLE_UDM.has(udm) && !INCOMPATIBLE_TBM.has(tbm),
			isImages: udm === "2" || udm === "images" || tbm === "isch",
			isNews: udm === "12" || tbm === "nws",
			hasActiveFilter: Boolean(tbsRaw || lrRaw && lrRaw.includes("lang_"))
		};
	}
	/**
	* Extract parsed `tbs` + `lr` values for a filter link (`href="#"` uses current page state).
	*/
	function parseFilterLinkHref(href, origin, state, isResetLink = false) {
		if (!href || href === "#" || isResetLink) return {
			tbs: state.tbs,
			lr: state.lrRaw
		};
		try {
			const url = new URL(href, origin);
			if (url.pathname !== "/search") return null;
			return {
				tbs: parseTbs(url.searchParams.get("tbs") ?? ""),
				lr: url.searchParams.get("lr") ?? ""
			};
		} catch {
			return null;
		}
	}
	/**
	* Identify a filter group's deterministic sort order and type by inspecting
	* which `tbs` / `lr` keys vary across its links (immune to active-state param inheritance).
	*/
	function classifyFilterLinks(linkParams, state) {
		const valueSets = /* @__PURE__ */ new Map();
		const lrValues = /* @__PURE__ */ new Set();
		const addVal = (key, val) => {
			let set = valueSets.get(key);
			if (!set) {
				set = /* @__PURE__ */ new Set();
				valueSets.set(key, set);
			}
			set.add(val);
		};
		for (const parsed of linkParams) {
			for (const key of TRACKED_TBS_KEYS) addVal(key, parsed.tbs.get(key) ?? "");
			lrValues.add(parsed.lr.includes("lang_") ? parsed.lr : "");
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
			if (countNonEmpty("isz") >= 2) return {
				kind: "size",
				order: 1
			};
			if (countNonEmpty("isc") >= 2 || countNonEmpty("ic") >= 2) return {
				kind: "color",
				order: 2
			};
			if (countNonEmpty("itp") >= 2) return {
				kind: "type",
				order: 3
			};
			if (countNonEmpty("qdr") >= 2) return {
				kind: "time",
				order: 4
			};
			if (varies("il") || varies("sur")) return {
				kind: "rights",
				order: 5
			};
			return {
				kind: "other",
				order: 50
			};
		}
		if (countNonEmpty("qdr") >= 2) return {
			kind: "time",
			order: state.isNews && varies("ar") ? 1 : 2
		};
		if (varies("li") || varies("ar")) return {
			kind: "matching",
			order: 1
		};
		if (varies("sbd")) return {
			kind: "sort",
			order: 3
		};
		if (countNonEmpty("dur") >= 2) return {
			kind: "duration",
			order: 4
		};
		if (varies("hq")) return {
			kind: "quality",
			order: 5
		};
		if (varies("cc")) return {
			kind: "captions",
			order: 6
		};
		if (varies("srcf")) return {
			kind: "source",
			order: 7
		};
		if (lrValues.size >= 2) return {
			kind: "language",
			order: 8
		};
		return {
			kind: "other",
			order: 50
		};
	}
	/**
	* Return the Pre-AI custom range preset for the current search mode
	* (`<2022` on Images to avoid mid-2022 AI image generators; `<2023` elsewhere).
	*/
	function getPreAiPreset(state) {
		return state.isImages ? PRE_AI_PRESET.images : PRE_AI_PRESET.default;
	}
	/**
	* Check whether the active `tbs` filter matches the current mode's Pre-AI cutoff.
	*/
	function isPreAiActive(state) {
		const preset = getPreAiPreset(state);
		return state.tbs.get("cdr") === "1" && !state.tbs.get("cd_min") && state.tbs.get("cd_max") === preset.cdMax;
	}
	/**
	* Build a `/search?...` URL with time tokens (`qdr:...` or `cdr:1,cd_max:...`)
	* substituted into a template link's `tbs`. Pass `[]` to clear any active time filter.
	* Preserves all other active filter params (Verbatim, language, Images/Videos params, udm, etc.).
	*/
	function buildTimeHref(templateHref, timeTokens, origin) {
		try {
			const url = new URL(templateHref, origin);
			const parts = (url.searchParams.get("tbs") ?? "").split(",").map((p) => p.trim()).filter((p) => p && !p.startsWith("qdr:") && !p.startsWith("cdr:") && !p.startsWith("cd_"));
			parts.push(...timeTokens);
			url.searchParams.delete("tbs");
			url.searchParams.delete("ved");
			const baseSearch = url.searchParams.toString();
			if (parts.length === 0) return baseSearch ? `${url.pathname}?${baseSearch}` : url.pathname;
			const tbsEncoded = parts.map((p) => encodeURIComponent(p).replace(/%3A/gi, ":").replace(/%2F/gi, "/")).join(",");
			return `${url.pathname}?${baseSearch ? baseSearch + "&" : ""}tbs=${tbsEncoded}`;
		} catch {
			return "";
		}
	}
	function formatCustomRangeFallback(tbs) {
		const cdMin = tbs.get("cd_min") ?? "";
		const cdMax = tbs.get("cd_max") ?? "";
		if (cdMin && cdMax) return `${cdMin} – ${cdMax}`;
		if (cdMin) return `From ${cdMin}`;
		if (cdMax) return `Until ${cdMax}`;
		return "";
	}
	/**
	* Format a `#result-stats` text node compactly for the narrow sidebar:
	* - Large result counts become human-friendly units (`1.2K`, `34.5M`, `1.2B`).
	* - Sub-second durations convert to milliseconds (`420ms`); >=1s stays in seconds (`1.25s`).
	*/
	function formatResultStatsText(orig) {
		if (!orig.trim()) return orig;
		let next = orig.replace(/\((\d+(?:[.,]\d+)?)\s*(?:seconds?|secs?|s)\)/gi, (match, numStr) => {
			const sec = Number.parseFloat(numStr.replace(",", "."));
			if (!Number.isFinite(sec)) return match;
			if (sec < 1) {
				const ms = Math.round(sec * 1e3);
				return ms >= 1e3 ? "(1s)" : `(${ms}ms)`;
			}
			return `(${Number(sec.toFixed(2))}s)`;
		});
		next = next.replace(/(?<![\d.,\u00a0\u202f])(?:\d{1,3}(?:[,\u00a0\u202f]\d{3})+|\d{1,3}(?:\.\d{3})+|\d{4,})(?![\d.,\u00a0\u202fA-Za-z])/g, (match) => {
			const num = Number(match.replace(/[.,\u00a0\u202f]/g, ""));
			if (!Number.isFinite(num) || num < 1e3) return match;
			return COMPACT_NUMBER_FORMAT.format(num);
		});
		return next;
	}
	// userscripts/google-search-tools-sidebar/src/sidebar.ts
	var ROOT_CLASS = "gsb-js";
	var ACTIVE_CLASS = "gsb-active";
	var READY_CLASS = "gsb-ready";
	var IMAGES_CLASS = "gsb-images";
	var NEWS_CLASS = "gsb-news";
	var FILTERED_CLASS = "gsb-filtered";
	var NAVIGATING_CLASS = "gsb-navigating";
	var STRIP_GOOGLE_ATTRS = [
		"jsaction",
		"jsname",
		"jscontroller",
		"jsdata",
		"data-ved",
		"id"
	];
	var DESKTOP_MEDIA = window.matchMedia("(width >= 1100px)");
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
	function getListItems(innerList) {
		return Array.from(innerList.children).filter((el) => el.getAttribute("role") === "listitem");
	}
	function getLinkFilterParams(link, state) {
		return parseFilterLinkHref(link.getAttribute("href") ?? "", window.location.origin, state, link.hasAttribute("data-gsb-reset-href"));
	}
	function classifyGroup(groupEl, state) {
		const innerList = groupEl.querySelector("[role=\"list\"]");
		if (!innerList) {
			const hasAction = Boolean(groupEl.querySelector("a, [role=\"link\"]"));
			const hasStats = Boolean(groupEl.querySelector("#result-stats"));
			if (!hasAction && hasStats) return {
				kind: "stats",
				order: 100
			};
			if (hasAction) return {
				kind: "actions",
				order: 99
			};
			return {
				kind: "empty",
				order: 99
			};
		}
		const links = innerList.querySelectorAll("a[href]");
		const parsedLinks = [];
		for (const link of links) {
			const parsed = getLinkFilterParams(link, state);
			if (parsed) parsedLinks.push(parsed);
		}
		return classifyFilterLinks(parsedLinks, state);
	}
	/**
	* Inject `Past 3 months` (`qdr:m3`), `Past 6 months` (`qdr:m6`), and the mode-aware
	* `Pre-AI` cutoff (`cdr:1,cd_max:...`) in chronological order, avoiding duplicates
	* when Google natively renders an active `qdr:m3` or `qdr:m6` item.
	*/
	function injectExtraTimePresets(timeGroup, state) {
		const innerList = timeGroup.querySelector("[role=\"list\"]");
		if (!innerList) return;
		const items = getListItems(innerList);
		if (items.length < 3) return;
		const activeQdr = state.tbs.get("qdr") ?? "";
		let pastMonthLi = null;
		let pastYearLi = null;
		let customRangeLi = null;
		let activeLi = null;
		let templateLi = null;
		let templateHref = "";
		const existingByCode = /* @__PURE__ */ new Map();
		for (const li of items) {
			const injected = li.getAttribute("data-gsb-preset");
			if (injected) {
				existingByCode.set(injected, li);
				continue;
			}
			if (!customRangeLi && li.querySelector(":scope > [role=\"button\"]:not([aria-controls])")) {
				customRangeLi = li;
				continue;
			}
			const a = li.querySelector("a[href]");
			if (!a) continue;
			if (a.getAttribute("aria-current") === "page") {
				activeLi = li;
				if (activeQdr && li !== items[0]) existingByCode.set(activeQdr, li);
				continue;
			}
			const href = a.getAttribute("href") ?? "";
			const parsed = getLinkFilterParams(a, state);
			const qdr = parsed ? parsed.tbs.get("qdr") ?? "" : "";
			if (!qdr) continue;
			existingByCode.set(qdr, li);
			if (!templateLi && href && href !== "#" && !a.hasAttribute("data-gsb-reset-href")) {
				templateLi = li;
				templateHref = href;
			}
			if (qdr === "m") pastMonthLi = li;
			else if (qdr === "y") pastYearLi = li;
		}
		if (!templateLi || !templateHref) return;
		if (!pastMonthLi && activeQdr === "m" && activeLi && activeLi !== items[0]) pastMonthLi = activeLi;
		if (!pastYearLi && activeQdr === "y" && activeLi && activeLi !== items[0]) pastYearLi = activeLi;
		if (!pastMonthLi && !pastYearLi) return;
		const baseTemplateLi = templateLi;
		const createPresetItem = ({ code, label, href, isActive, title }) => {
			const clone = baseTemplateLi.cloneNode(true);
			if (!(clone instanceof Element)) return null;
			stripAttributes(clone, STRIP_GOOGLE_ATTRS);
			clone.setAttribute("data-gsb-preset", code);
			const link = clone.querySelector("a");
			if (!link) return null;
			link.setAttribute("href", href);
			if (isActive) link.setAttribute("aria-current", "page");
			else link.removeAttribute("aria-current");
			link.removeAttribute("data-gsb-reset-href");
			link.removeAttribute("data-gsb-direct-nav");
			link.removeAttribute("data-gsb-pending");
			link.removeAttribute("data-gsb-demoted");
			if (title) link.setAttribute("title", title);
			else link.removeAttribute("title");
			setElementTextLabel(link, label);
			return clone;
		};
		let cursor = pastMonthLi;
		for (const preset of EXTRA_TIME_PRESETS) {
			if (Boolean(activeLi && activeLi !== items[0] && activeLi !== pastMonthLi && activeLi !== pastYearLi && activeQdr === preset.code)) {
				if (pastMonthLi && activeLi === pastMonthLi.nextElementSibling) cursor = activeLi;
				continue;
			}
			const existingEl = existingByCode.get(preset.code);
			if (existingEl) {
				cursor = existingEl;
				continue;
			}
			const presetHref = buildTimeHref(templateHref, [`qdr:${preset.code}`], window.location.origin);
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
		const preAi = getPreAiPreset(state);
		const preAiActive = isPreAiActive(state);
		if (!existingByCode.get(preAi.code)) {
			const preAiHref = buildTimeHref(templateHref, ["cdr:1", `cd_max:${preAi.cdMax}`], window.location.origin);
			if (preAiHref) {
				const clone = createPresetItem({
					code: preAi.code,
					label: preAi.label,
					href: preAiHref,
					isActive: preAiActive,
					title: preAi.title
				});
				if (clone) {
					if (pastYearLi && pastYearLi.parentElement === innerList) pastYearLi.after(clone);
					else if (customRangeLi && customRangeLi.parentElement === innerList) innerList.insertBefore(clone, customRangeLi);
					else if (cursor && cursor.parentElement === innerList) cursor.after(clone);
					else innerList.append(clone);
				}
			}
		}
		if (state.tbs.get("cdr") === "1" || activeQdr) {
			const defaultLink = items[0].querySelector("a");
			const rawDefaultHref = defaultLink ? defaultLink.getAttribute("href") ?? "" : "";
			if (defaultLink && (defaultLink.getAttribute("aria-current") === "page" || !rawDefaultHref || rawDefaultHref === "#")) {
				const clearTimeHref = buildTimeHref(templateHref, [], window.location.origin);
				if (clearTimeHref) {
					defaultLink.removeAttribute("aria-current");
					defaultLink.setAttribute("href", clearTimeHref);
					defaultLink.setAttribute("data-gsb-direct-nav", "1");
				}
			}
		}
	}
	/**
	* Display the active custom date range (`cdr:1`) directly on the "Custom range..."
	* button while keeping `<g-dialog>` clickable to edit.
	*/
	function enhanceCustomRangeLabel(timeGroup, state) {
		const innerList = timeGroup.querySelector("[role=\"list\"]");
		if (!innerList) return;
		const customBtn = innerList.querySelector("[role=\"listitem\"] > [role=\"button\"]:not([aria-controls])");
		if (!customBtn) return;
		const isCustomActive = state.tbs.get("cdr") === "1" && !isPreAiActive(state);
		if (!isCustomActive && !customBtn.hasAttribute("data-gsb-custom-active")) return;
		const labelSpans = Array.from(customBtn.querySelectorAll("span")).filter((span) => !span.closest("g-dialog") && span.textContent?.trim());
		const labelSpan = labelSpans.find((span) => span.children.length === 0) || labelSpans[0] || null;
		if (!isCustomActive) {
			customBtn.removeAttribute("data-gsb-custom-active");
			const origLabel = labelSpan?.getAttribute("data-gsb-orig-label");
			if (labelSpan && origLabel && labelSpan.textContent !== origLabel) labelSpan.textContent = origLabel;
			if (origLabel) customBtn.removeAttribute("title");
			return;
		}
		const trigger = timeGroup.querySelector("[role=\"button\"][aria-controls]");
		let rangeText = trigger ? trigger.textContent?.trim() ?? "" : "";
		if (!rangeText) rangeText = formatCustomRangeFallback(state.tbs);
		if (!rangeText) return;
		if (labelSpan) {
			if (!labelSpan.getAttribute("data-gsb-orig-label")) labelSpan.setAttribute("data-gsb-orig-label", labelSpan.textContent?.trim() ?? "");
			if (labelSpan.textContent !== rangeText) labelSpan.textContent = rangeText;
		}
		if (customBtn.getAttribute("data-gsb-custom-active") !== "1") customBtn.setAttribute("data-gsb-custom-active", "1");
		const customTitle = `Custom range: ${rangeText} (click to edit)`;
		if (customBtn.getAttribute("title") !== customTitle) customBtn.setAttribute("title", customTitle);
	}
	/**
	* Shorten verbose Images Usage Rights labels ("Creative Commons licenses",
	* "Commercial & other licenses", "All") so they fit cleanly in the 156px sidebar.
	*/
	function enhanceLicenseLabels(rightsGroup, state) {
		const innerList = rightsGroup.querySelector("[role=\"list\"]");
		if (!innerList) return;
		const items = getListItems(innerList);
		for (let i = 0; i < items.length; i += 1) {
			const link = items[i].querySelector("a[href]");
			if (!(link instanceof HTMLAnchorElement)) continue;
			const parsed = getLinkFilterParams(link, state);
			if (!parsed) continue;
			const code = parsed.tbs.get("il") || parsed.tbs.get("sur") || "";
			let label = "";
			if (!code && i === 0) label = LICENSE_LABELS.default;
			else if (code === "cl") label = LICENSE_LABELS.cl;
			else if (code === "ol") label = LICENSE_LABELS.ol;
			if (!label) continue;
			if (link.textContent?.trim() !== label) setElementTextLabel(link, label);
		}
	}
	/**
	* Format `#result-stats` compactly for the narrow sidebar, preserving raw text in `title`.
	*/
	function enhanceResultStats(hdtb) {
		const statsEl = hdtb.querySelector("#result-stats");
		if (!(statsEl instanceof HTMLElement)) return;
		const rawText = statsEl.textContent ?? "";
		if (!rawText.trim()) return;
		if (statsEl.getAttribute("data-gsb-formatted-stats") === rawText) return;
		const normalizedRaw = rawText.replace(/\s+/g, " ").trim();
		const walker = document.createTreeWalker(statsEl, NodeFilter.SHOW_TEXT);
		const textNodes = [];
		let node;
		while (node = walker.nextNode()) textNodes.push(node);
		let changed = false;
		for (const textNode of textNodes) {
			const orig = textNode.nodeValue ?? "";
			const next = formatResultStatsText(orig);
			if (next !== orig) {
				textNode.nodeValue = next;
				changed = true;
			}
		}
		if (changed) statsEl.setAttribute("title", normalizedRaw);
		statsEl.setAttribute("data-gsb-formatted-stats", statsEl.textContent ?? "");
	}
	/**
	* Wire click-to-toggle-off on active non-default filters, stamp swatch grid hooks,
	* and apply URL-verified highlighting on active Images color swatches.
	*/
	function enhanceGroupActiveStates(groupEl, kind, state) {
		const innerList = groupEl.querySelector("[role=\"list\"]");
		if (!innerList) return;
		const items = getListItems(innerList);
		if (items.length < 2) return;
		const defaultLink = items[0].querySelector("a[href]");
		const rawDefaultHref = defaultLink ? defaultLink.getAttribute("href") ?? "" : "";
		const hasResetHref = Boolean(rawDefaultHref && rawDefaultHref !== "#" && (rawDefaultHref.startsWith("/search?") || rawDefaultHref.startsWith("https://")));
		const defaultLabel = defaultLink?.textContent?.trim() || "default";
		if (hasResetHref) for (let i = 1; i < items.length; i += 1) {
			const activeLink = items[i].querySelector("a[aria-current=\"page\"]");
			if (!activeLink) continue;
			if (activeLink.getAttribute("data-gsb-reset-href") !== rawDefaultHref) {
				activeLink.setAttribute("href", rawDefaultHref);
				activeLink.setAttribute("data-gsb-reset-href", rawDefaultHref);
				activeLink.setAttribute("title", `Click to reset to ${defaultLabel}`);
			}
		}
		if (kind === "color") {
			const activeIsc = state.tbs.get("isc") ?? "";
			for (let i = 1; i < items.length; i += 1) {
				const swatchLinks = items[i].querySelectorAll("a[href]");
				if (swatchLinks.length < 6) continue;
				if (items[i].getAttribute("data-gsb-swatch-item") !== "1") items[i].setAttribute("data-gsb-swatch-item", "1");
				let grid = swatchLinks[0].parentElement;
				const lastSwatch = swatchLinks[swatchLinks.length - 1];
				while (grid && grid !== items[i] && !grid.contains(lastSwatch)) grid = grid.parentElement;
				if (grid && grid.getAttribute("data-gsb-swatch-grid") !== "1") grid.setAttribute("data-gsb-swatch-grid", "1");
				for (const swatch of swatchLinks) {
					let swatchIsc = swatch.getAttribute("data-gsb-isc") ?? "";
					if (!swatchIsc) {
						const parsed = getLinkFilterParams(swatch, state);
						swatchIsc = parsed ? parsed.tbs.get("isc") ?? "" : "";
						if (swatchIsc) swatch.setAttribute("data-gsb-isc", swatchIsc);
					}
					if (Boolean(activeIsc && swatchIsc === activeIsc)) {
						if (swatch.getAttribute("data-gsb-swatch-active") !== "1") swatch.setAttribute("data-gsb-swatch-active", "1");
						if (hasResetHref && swatch.getAttribute("data-gsb-reset-href") !== rawDefaultHref) {
							swatch.setAttribute("href", rawDefaultHref);
							swatch.setAttribute("data-gsb-reset-href", rawDefaultHref);
							const colorName = swatch.getAttribute("aria-label") || swatch.getAttribute("title") || activeIsc;
							swatch.setAttribute("title", `${colorName} (click to reset to ${defaultLabel})`);
						}
					} else if (swatch.hasAttribute("data-gsb-swatch-active")) swatch.removeAttribute("data-gsb-swatch-active");
				}
			}
		}
	}
	/**
	* Measure the actual vertical start of `#center_col` / `#rcnt` so `--gsb-js-top`
	* aligns cleanly across banners, News headers, and Images topic-pill bars without
	* jumping once `#hdtb` reveals.
	*/
	function syncSidebarTop(hdtb, state) {
		if (!DESKTOP_MEDIA.matches) return;
		const anchor = document.getElementById("center_col") || document.getElementById("rcnt");
		if (!anchor) return;
		const anchorRect = anchor.getBoundingClientRect();
		if (anchorRect.height <= 0 && anchorRect.top <= 0) return;
		let measuredTop = Math.round(anchorRect.top + window.scrollY + (state.isImages ? 0 : 3));
		const navBar = document.querySelector("div[role=\"navigation\"]");
		if (navBar) {
			const navRect = navBar.getBoundingClientRect();
			if (navRect.height > 0) {
				const minTop = Math.round(navRect.bottom + window.scrollY + 8);
				if (measuredTop < minTop) measuredTop = minTop;
			}
		}
		if (measuredTop < 100 || measuredTop > 600) return;
		const prev = Number(hdtb.getAttribute("data-gsb-top") || "0");
		if (prev && Math.abs(measuredTop - prev) <= 3) return;
		hdtb.setAttribute("data-gsb-top", String(measuredTop));
		document.documentElement.style.setProperty("--gsb-js-top", `${measuredTop}px`);
	}
	/**
	* Clear any pending click feedback (needed when restoring from bfcache via Back button).
	*/
	function clearPendingState() {
		document.documentElement.classList.remove(NAVIGATING_CLASS);
		const pending = document.querySelectorAll("#hdtb [data-gsb-pending], #hdtb [data-gsb-demoted], #hdtb [data-gsb-swatch-pending], #hdtb [data-gsb-swatch-demoted]");
		for (const el of pending) {
			el.removeAttribute("data-gsb-pending");
			el.removeAttribute("data-gsb-demoted");
			el.removeAttribute("data-gsb-swatch-pending");
			el.removeAttribute("data-gsb-swatch-demoted");
		}
	}
	/**
	* Attach a single delegated click handler on `#hdtb` for:
	* 1. Reliable navigation on toggle-off active filters (`data-gsb-reset-href`),
	* 2. Instant visual feedback (prevents perceived click-time flicker).
	*/
	function attachClickHandler(hdtb) {
		if (hdtb.getAttribute("data-gsb-clicks") === "1") return;
		hdtb.setAttribute("data-gsb-clicks", "1");
		hdtb.addEventListener("click", (event) => {
			if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			const target = event.target;
			if (!(target instanceof Element)) return;
			const link = target.closest("a[href]");
			if (!(link instanceof HTMLAnchorElement) || !hdtb.contains(link)) return;
			const href = link.getAttribute("href") ?? "";
			if (!href || href === "#") return;
			document.documentElement.classList.add(NAVIGATING_CLASS);
			const groupList = link.closest("[role=\"list\"]");
			const isInnerFilterList = Boolean(groupList && groupList.getAttribute("data-gsb-outer-list") !== "1");
			const isSwatch = link.hasAttribute("data-gsb-isc");
			const resetHref = link.getAttribute("data-gsb-reset-href");
			if (isInnerFilterList && groupList) {
				for (const el of groupList.querySelectorAll("[data-gsb-pending], [data-gsb-swatch-pending]")) if (el !== link) {
					el.removeAttribute("data-gsb-pending");
					el.removeAttribute("data-gsb-swatch-pending");
				}
				const prevActive = groupList.querySelector("a[aria-current=\"page\"], [data-gsb-custom-active=\"1\"]");
				if (prevActive instanceof HTMLElement && prevActive !== link) prevActive.setAttribute("data-gsb-demoted", "1");
				const prevSwatch = groupList.querySelector("a[data-gsb-swatch-active=\"1\"]");
				if (prevSwatch instanceof HTMLElement && prevSwatch !== link) prevSwatch.setAttribute("data-gsb-swatch-demoted", "1");
			}
			const promoteDefault = () => {
				if (!isInnerFilterList || !groupList) return;
				const defaultLink = groupList.querySelector("[role=\"listitem\"] a[href]");
				if (defaultLink instanceof HTMLElement && defaultLink !== link) {
					defaultLink.removeAttribute("data-gsb-demoted");
					defaultLink.setAttribute("data-gsb-pending", "1");
				}
			};
			if (isSwatch) {
				if (link.hasAttribute("data-gsb-swatch-active")) {
					link.removeAttribute("data-gsb-swatch-pending");
					link.setAttribute("data-gsb-swatch-demoted", "1");
					if (resetHref) promoteDefault();
				} else {
					link.removeAttribute("data-gsb-swatch-demoted");
					link.setAttribute("data-gsb-swatch-pending", "1");
				}
			} else if (resetHref) {
				link.removeAttribute("data-gsb-pending");
				link.setAttribute("data-gsb-demoted", "1");
				promoteDefault();
			} else {
				link.removeAttribute("data-gsb-demoted");
				link.setAttribute("data-gsb-pending", "1");
			}
			const directHref = resetHref || (link.hasAttribute("data-gsb-direct-nav") ? href : "");
			if (directHref) {
				event.preventDefault();
				event.stopPropagation();
				window.location.assign(directHref);
			}
		}, true);
	}
	// userscripts/google-search-tools-sidebar/src/styles.css?raw
	var styles_default = "@media (width >= 1100px) {\n	html.gsb-js.gsb-active {\n		--gsb-sidebar-width: 156px;\n		--gsb-sidebar-gap: 20px;\n		--gsb-sidebar-gutter: 20px;\n		--gsb-sidebar-top: 165px;\n\n		/* Compact sidebar below 1360px so a full 652px center column + 372px\n		 * side panel + clean spacer fit comfortably without shrinking content. */\n		@media (width < 1360px) {\n			--gsb-sidebar-width: 136px;\n			--gsb-sidebar-gap: 12px;\n			--gsb-sidebar-gutter: 12px;\n		}\n\n		/* Google's desktop grid has a 20px column gap after column 1. */\n		--gsb-left-track: calc(\n			var(--gsb-sidebar-gutter) + var(--gsb-sidebar-width) + var(--gsb-sidebar-gap) - 20px\n		);\n		/* Match Google's centered 20-column track (1100px content) on wide viewports. */\n		--gsb-content-left: max(calc(var(--gsb-left-track) + 20px), calc((100% - 1100px) / 2));\n		--gsb-sidebar-left: calc(\n			var(--gsb-content-left) - var(--gsb-sidebar-width) - var(--gsb-sidebar-gap)\n		);\n		--gsb-radius: 6px;\n		--gsb-text: var(--YLNNHc, var(--COEmY, currentColor));\n		--gsb-muted: var(--bbQxAb, var(--IXoxUe, color-mix(in srgb, var(--gsb-text) 72%, transparent)));\n		--gsb-border: color-mix(in srgb, var(--gsb-text) 16%, transparent);\n		--gsb-hover: var(--XKMDxc, color-mix(in srgb, var(--gsb-text) 8%, transparent));\n\n		/* Collapse Google's empty 76px header spacer on News (prevents vertical snap). */\n		&.gsb-news #sfcnt:empty {\n			height: 0 !important;\n			min-height: 0 !important;\n		}\n\n		/* Frame-0 standard 20-column desktop grid lock (eliminates horizontal snap\n		 * while #hdtb filter links are still streaming/hydrating). */\n		&:not(.gsb-images) {\n			& body {\n				--center-abs-margin: var(--gsb-content-left) !important;\n			}\n\n			& :is(#searchform, #rcnt, #fbar, .YNk70c),\n			& #cnt > div:has(#hdtb-tls) {\n				grid-template-columns:\n					minmax(var(--gsb-left-track), 1fr)\n					repeat(12, 36px)\n					repeat(8, minmax(0, 36px))\n					minmax(0px, 1fr) !important;\n			}\n\n			/* Preserve both the full 652px center column and 372px right panel when\n			 * a Knowledge Panel / AI Overview side panel is open. */\n			&\n				:is(#rcnt, .YNk70c):has(\n					:is(#rhs, [data-container-id='rhs-col']):not(\n						:empty,\n						[hidden],\n						[style*='display: none' i],\n						[style*='display:none' i]\n					)\n				) {\n				grid-template-columns:\n					minmax(var(--gsb-left-track), 1fr)\n					repeat(12, 36px)\n					minmax(0px, 36px)\n					repeat(7, 36px)\n					minmax(0px, 1fr) !important;\n			}\n		}\n\n		/* Frame-0 Images layout lock: pin 156px sidebar to far left below topic pills\n		 * and let the image grid fill the remaining width cleanly. */\n		&.gsb-images {\n			--gsb-sidebar-width: 156px;\n			--gsb-sidebar-gutter: 16px;\n			--gsb-sidebar-gap: 16px;\n			--gsb-sidebar-top: 220px;\n			--gsb-sidebar-left: var(--gsb-sidebar-gutter);\n			--gsb-images-offset: calc(\n				var(--gsb-sidebar-gutter) + var(--gsb-sidebar-width) + var(--gsb-sidebar-gap)\n			);\n\n			& #hdtb {\n				padding-right: 0 !important;\n			}\n\n			/* Offset #center_col directly so initial and dynamically loaded batches\n			 * share the exact same width and left alignment with no overflow. */\n			& #center_col {\n				flex: 1 1 0% !important;\n				width: auto !important;\n				max-width: 100% !important;\n				min-width: 0 !important;\n				margin-left: 0 !important;\n				padding-left: var(--gsb-images-offset) !important;\n				box-sizing: border-box !important;\n\n				& div:has(.srKDX.cvP2Ce),\n				& .srKDX.cvP2Ce,\n				& .srKDX.cvP2Ce > .kb0PBd {\n					width: auto !important;\n					max-width: 100% !important;\n					min-width: 0 !important;\n					box-sizing: border-box !important;\n				}\n			}\n\n			& :is(#appbar, #extabar, #fbar):not(:has(#hdtb)):not(#center_col *) {\n				padding-left: var(--gsb-images-offset) !important;\n				box-sizing: border-box !important;\n			}\n		}\n\n		/* Hide the top \"Tools\" toggle button immediately on Frame 0. */\n		& #hdtb-tls {\n			display: none !important;\n		}\n\n		/* Pull #hdtb out of normal flow immediately on Frame 0 so it never flashes\n		 * inline above results, aligned dynamically once measured. */\n		& #hdtb {\n			position: absolute !important;\n			top: var(--gsb-js-top, var(--gsb-sidebar-top)) !important;\n			left: var(--gsb-sidebar-left) !important;\n			z-index: 45 !important;\n			width: var(--gsb-sidebar-width) !important;\n			height: auto !important;\n			min-height: 0 !important;\n			margin: 0 !important;\n			padding: 0 8px 16px 0 !important;\n			box-sizing: border-box !important;\n			background: transparent !important;\n			overflow: visible !important;\n\n			@media (prefers-reduced-motion: no-preference) {\n				transition: opacity 0.25s ease;\n			}\n\n			/* Uncollapse #hdtb's zero-height wrapper shells. */\n			& > div,\n			& > div > div {\n				position: static !important;\n				height: auto !important;\n				min-height: 0 !important;\n				overflow: visible !important;\n			}\n\n			/* Reveal outer Tools list and each filter group's nested list while\n			 * leaving Custom Range <g-dialog> hidden until triggered. */\n			& div:has(> [role='list']) {\n				display: block !important;\n				position: static !important;\n				width: 100% !important;\n				height: auto !important;\n				opacity: 1 !important;\n				visibility: visible !important;\n				overflow: visible !important;\n			}\n\n			& [role='list'] {\n				position: static !important;\n				display: flex !important;\n				flex-direction: column !important;\n				width: 100% !important;\n				min-width: 0 !important;\n				max-width: 100% !important;\n				height: auto !important;\n				max-height: none !important;\n				margin: 0 !important;\n				padding: 0 !important;\n				border: 0 !important;\n				border-radius: 0 !important;\n				background: transparent !important;\n				box-shadow: none !important;\n				opacity: 1 !important;\n				visibility: visible !important;\n				overflow: visible !important;\n				pointer-events: auto !important;\n			}\n\n			/* Vertical rhythm, subtle group separators, and JS-stamped group order. */\n			& [data-gsb-outer-list='1'] {\n				gap: 8px !important;\n\n				& > div {\n					display: flex !important;\n					flex-direction: column !important;\n					gap: 2px !important;\n					width: 100% !important;\n					order: var(--gsb-order, 50) !important;\n				}\n\n				& > div[data-gsb-group='filter'] {\n					padding-bottom: 8px !important;\n					border-bottom: 1px solid var(--gsb-border) !important;\n				}\n\n				& > div[data-gsb-kind='actions'],\n				& > div[data-gsb-kind='stats'] {\n					gap: 0 !important;\n					margin-top: 0 !important;\n				}\n\n				/* Hide Google's vertical toolbar divider inside Actions. */\n				&\n					> div[data-gsb-kind='actions']\n					> div:not([role='listitem']):not(:has(a, [role='link'], #result-stats)) {\n					display: none !important;\n				}\n\n				/* Separate result stats from Actions with a single divider. */\n				&[data-gsb-has-actions='1'] [role='listitem']:has(#result-stats:not(:empty)) {\n					padding-top: 8px !important;\n					border-top: 1px solid var(--gsb-border) !important;\n				}\n\n				& > div[data-gsb-kind='actions'] > [role='listitem']:has(#result-stats:not(:empty)) {\n					margin-top: 8px !important;\n				}\n\n				& > div[data-gsb-kind='empty'],\n				& > div[data-gsb-kind='stats']:has(#result-stats:empty) {\n					display: none !important;\n				}\n			}\n\n			/* Hide redundant dropdown trigger headers (\"Any time\", \"All results\", etc.). */\n			& [role='list'] [role='listitem'] > div:has(> [role='button'][aria-controls]),\n			& [role='button'][aria-controls] {\n				display: none !important;\n			}\n\n			/* Normalize listitem wrappers and strip Google's menu chrome/checkmarks. */\n			& [role='list'] [role='listitem'] {\n				display: block !important;\n				width: 100% !important;\n				height: auto !important;\n				min-height: 0 !important;\n				margin: 0 !important;\n				padding: 0 !important;\n				background: transparent !important;\n				box-sizing: border-box !important;\n\n				& > div:where(:not(:has(> [role='list'], > [role='button'][aria-controls]))) {\n					&:not([role='button'], [role='link'], [data-gsb-swatch-grid='1']) {\n						position: static !important;\n						display: block !important;\n						width: 100% !important;\n						min-height: 0 !important;\n						margin: 0 !important;\n						padding: 0 !important;\n						border: 0 !important;\n						border-radius: var(--gsb-radius) !important;\n						background: transparent !important;\n						box-shadow: none !important;\n					}\n\n					&::before,\n					&::after {\n						display: none !important;\n						content: none !important;\n					}\n				}\n			}\n\n			/* Result stats (\"About 1.2M results (240ms)\") at the bottom of the sidebar. */\n			& [role='listitem']:has(#result-stats:empty) {\n				display: none !important;\n			}\n\n			& [role='listitem']:has(#result-stats:not(:empty)) {\n				order: 100;\n				opacity: 1 !important;\n				visibility: visible !important;\n\n				& div:not(#result-stats) {\n					position: static !important;\n					height: auto !important;\n					overflow: visible !important;\n					opacity: 1 !important;\n					visibility: visible !important;\n				}\n			}\n\n			& #result-stats {\n				position: static !important;\n				display: block !important;\n				width: 100% !important;\n				height: auto !important;\n				min-height: 0 !important;\n				margin: 0 !important;\n				padding: 0 8px !important;\n				box-sizing: border-box !important;\n				color: var(--gsb-muted) !important;\n				font-size: 11.5px !important;\n				font-weight: 400 !important;\n				line-height: 1.35 !important;\n				text-align: left !important;\n				white-space: normal !important;\n				overflow-wrap: break-word !important;\n				overflow: visible !important;\n				opacity: 1 !important;\n				visibility: visible !important;\n			}\n\n			/* Compact rows shared by filter links, \"Custom range...\", and Actions. */\n			& [data-gsb-kind='actions'] :is([role='link'], a),\n			& [data-gsb-group='filter'] [role='list'] [role='listitem']:not([data-gsb-swatch-item='1']) a,\n			&\n				[data-gsb-group='filter']\n				[role='list']\n				[role='listitem']\n				> [role='button']:not([aria-controls]) {\n				position: static !important;\n				display: block !important;\n				width: 100% !important;\n				height: auto !important;\n				min-height: 24px !important;\n				margin: 0 !important;\n				padding: 4px 8px !important;\n				box-sizing: border-box !important;\n				border: 0 !important;\n				border-radius: var(--gsb-radius) !important;\n				background: transparent !important;\n				box-shadow: none !important;\n				color: var(--gsb-muted) !important;\n				font-size: 13px !important;\n				font-weight: 400 !important;\n				line-height: 1.25 !important;\n				text-align: left !important;\n				text-decoration: none !important;\n				white-space: nowrap !important;\n				overflow: hidden !important;\n				text-overflow: ellipsis !important;\n				cursor: pointer !important;\n\n				&[role='button']::before,\n				&[role='button']::after {\n					display: none !important;\n					content: none !important;\n				}\n\n				&:is(:hover, :focus-visible) {\n					background: var(--gsb-hover) !important;\n					color: var(--gsb-text) !important;\n					text-decoration: none !important;\n				}\n\n				&[aria-current='page'] {\n					color: var(--gsb-text) !important;\n					font-weight: 700 !important;\n				}\n\n				/* Active custom date range wraps cleanly across 1–2 lines. */\n				&[data-gsb-custom-active='1'] {\n					white-space: normal !important;\n					overflow: visible !important;\n					text-overflow: clip !important;\n					color: var(--gsb-text) !important;\n					font-weight: 700 !important;\n					line-height: 1.25 !important;\n				}\n\n				/* Instant click feedback before full-page navigation settles. */\n				&[data-gsb-demoted='1'] {\n					color: var(--gsb-muted) !important;\n					font-weight: 400 !important;\n				}\n\n				&[data-gsb-pending='1'] {\n					color: var(--gsb-text) !important;\n					font-weight: 700 !important;\n					background: var(--gsb-hover) !important;\n				}\n			}\n\n			/* Keep Actions emphasized while still allowing hover/pending above to win. */\n			& [data-gsb-kind='actions'] :is([role='link'], a):not([data-gsb-pending='1']) {\n				color: var(--gsb-text) !important;\n				font-weight: 600 !important;\n			}\n\n			/* Clip long inner-wrapped labels (e.g. non-English locales) with ellipsis. */\n			&\n				[data-gsb-group='filter']\n				[role='list']\n				[role='listitem']:not([data-gsb-swatch-item='1'])\n				a\n				:is(div, span) {\n				max-width: 100% !important;\n				min-width: 0 !important;\n				white-space: nowrap !important;\n				overflow: hidden !important;\n				text-overflow: ellipsis !important;\n			}\n\n			/* Images 12-color palette arranged as a compact 6-column grid (2 rows of 6). */\n			& [data-gsb-swatch-item='1'] [data-gsb-swatch-grid='1'],\n			& [data-gsb-swatch-item='1'][data-gsb-swatch-grid='1'] {\n				display: grid !important;\n				grid-template-columns: repeat(6, 18px) !important;\n				gap: 6px !important;\n				align-items: center !important;\n				justify-items: center !important;\n				justify-content: start !important;\n				width: 100% !important;\n				height: auto !important;\n				padding: 4px 8px !important;\n				box-sizing: border-box !important;\n\n				& > :not(a) {\n					display: flex !important;\n					align-items: center !important;\n					justify-content: center !important;\n					width: auto !important;\n					min-width: 0 !important;\n					margin: 0 !important;\n					padding: 0 !important;\n					border-color: transparent !important;\n					outline: none !important;\n					box-shadow: none !important;\n				}\n\n				& a {\n					display: block !important;\n					margin: 0 !important;\n					border-radius: 3px !important;\n					border-color: var(--gsb-border) !important;\n					outline: none !important;\n					box-shadow: none !important;\n\n					& :is(span, div) {\n						border-color: var(--gsb-border) !important;\n						outline: none !important;\n						box-shadow: none !important;\n					}\n\n					&:is(:hover, :focus-visible) {\n						outline: 2px solid var(--gsb-muted) !important;\n						outline-offset: 1px !important;\n						box-shadow: none !important;\n					}\n\n					&:is([data-gsb-swatch-active='1'], [data-gsb-swatch-pending='1']):not(\n							[data-gsb-swatch-demoted='1']\n						) {\n						outline: 2px solid var(--gsb-text) !important;\n						outline-offset: 1px !important;\n						box-shadow: none !important;\n					}\n\n					&[data-gsb-swatch-demoted='1'] {\n						outline: none !important;\n					}\n				}\n			}\n		}\n\n		/* Keep #hdtb hidden until JS finishes ordering, injecting presets, and\n		 * measuring vertical alignment — prevents any sidebar flash or reordering. */\n		&:not(.gsb-ready) #hdtb {\n			opacity: 0 !important;\n			transition: none !important;\n			pointer-events: none !important;\n		}\n\n		/* URL-driven resting opacity for active filters. */\n		&.gsb-ready:not(.gsb-filtered) #hdtb {\n			opacity: 0.28 !important;\n		}\n\n		&.gsb-ready.gsb-filtered #hdtb {\n			opacity: 0.78 !important;\n		}\n\n		&.gsb-ready #hdtb:is(:hover, :focus-within),\n		&.gsb-ready.gsb-navigating #hdtb {\n			opacity: 1 !important;\n			z-index: 200 !important;\n		}\n	}\n}\n";
	// userscripts/google-search-tools-sidebar/src/index.ts
	var STYLE_ID = "gsb-style";
	var hdtbObserver = null;
	var docObserver = null;
	var observedHdtb = null;
	var rafPending = false;
	var fallbackTimer = 0;
	function getPageState() {
		return parsePageState(window.location.search);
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
	*/
	function watchHdtb(hdtb) {
		if (docObserver) {
			docObserver.disconnect();
			docObserver = null;
		}
		if (!hdtbObserver) hdtbObserver = new MutationObserver((mutations) => {
			for (const m of mutations) if (m.type === "childList" && (m.addedNodes.length > 0 || m.removedNodes.length > 0)) {
				scheduleEnhance();
				return;
			}
		});
		observedHdtb = hdtb;
		hdtbObserver.observe(hdtb, {
			childList: true,
			subtree: true
		});
	}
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
		const hdtb = document.getElementById("hdtb");
		if (!hdtb) return false;
		const outerList = hdtb.querySelector("[data-gsb-outer-list=\"1\"]") || hdtb.querySelector("[role=\"list\"]:has([role=\"list\"])");
		const hasFilterLinks = Boolean(outerList && outerList.querySelector("[role=\"list\"] a[href*=\"tbs=\"], [role=\"list\"] a[href*=\"lr=\"]"));
		if (!outerList || !hasFilterLinks) return false;
		if (fallbackTimer) {
			window.clearTimeout(fallbackTimer);
			fallbackTimer = 0;
		}
		if (hdtbObserver) hdtbObserver.disconnect();
		try {
			if (outerList.getAttribute("data-gsb-outer-list") !== "1") outerList.setAttribute("data-gsb-outer-list", "1");
			let hasActions = false;
			const groups = Array.from(outerList.children);
			for (const groupEl of groups) {
				const { kind, order } = classifyGroup(groupEl, state);
				const isFilterGroup = kind !== "actions" && kind !== "stats" && kind !== "empty";
				if (kind === "actions") hasActions = true;
				if (groupEl.getAttribute("data-gsb-kind") !== kind) groupEl.setAttribute("data-gsb-kind", kind);
				const groupType = isFilterGroup ? "filter" : kind;
				if (groupEl.getAttribute("data-gsb-group") !== groupType) groupEl.setAttribute("data-gsb-group", groupType);
				const orderStr = String(order);
				if (groupEl instanceof HTMLElement && groupEl.style.getPropertyValue("--gsb-order") !== orderStr) groupEl.style.setProperty("--gsb-order", orderStr);
				if (kind === "time") {
					injectExtraTimePresets(groupEl, state);
					enhanceCustomRangeLabel(groupEl, state);
				} else if (kind === "rights") enhanceLicenseLabels(groupEl, state);
				if (isFilterGroup) enhanceGroupActiveStates(groupEl, kind, state);
			}
			if (hasActions) {
				if (outerList.getAttribute("data-gsb-has-actions") !== "1") outerList.setAttribute("data-gsb-has-actions", "1");
			} else if (outerList.hasAttribute("data-gsb-has-actions")) outerList.removeAttribute("data-gsb-has-actions");
			enhanceResultStats(hdtb);
			attachClickHandler(hdtb);
			syncSidebarTop(hdtb, state);
			document.documentElement.classList.add(READY_CLASS);
		} finally {
			watchHdtb(hdtb);
		}
		return true;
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
			const hdtb = document.getElementById("hdtb");
			if (!hdtb || !hdtb.querySelector("a[href*=\"tbs=\"], a[href*=\"lr=\"]")) return;
			if (enhanceSidebar() && docObserver) {
				docObserver.disconnect();
				docObserver = null;
			}
		});
		docObserver.observe(root, {
			childList: true,
			subtree: true
		});
	}
	/**
	* Safety fallback: if a search page turned out to have no Tools filters at all
	* after load, deactivate cleanly so no empty left gutter or hidden `#hdtb` remains.
	*/
	function scheduleFallbackCheck() {
		if (document.documentElement.classList.contains("gsb-ready")) return;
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
	var listenersAttached = false;
	function attachLifecycleListeners(alreadyReady) {
		if (listenersAttached) return;
		listenersAttached = true;
		window.addEventListener("pageshow", (event) => {
			if (!event.persisted) return;
			clearPendingState();
			enhanceSidebar();
		});
		DESKTOP_MEDIA.addEventListener("change", () => {
			if (DESKTOP_MEDIA.matches && observedHdtb && observedHdtb.isConnected) syncSidebarTop(observedHdtb, getPageState());
		});
		if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => {
			enhanceSidebar();
		}, { once: true });
		const onWindowLoad = () => {
			if (!enhanceSidebar()) scheduleFallbackCheck();
		};
		if (document.readyState === "complete") {
			if (!alreadyReady) scheduleFallbackCheck();
		} else window.addEventListener("load", onWindowLoad, { once: true });
	}
	var bootPending = false;
	function run() {
		if (!document.documentElement) {
			if (!bootPending) {
				bootPending = true;
				onDocumentElementReady(() => {
					bootPending = false;
					run();
				});
			}
			return;
		}
		const state = getPageState();
		applyRootState(state);
		if (!state.isEligible) {
			document.documentElement.classList.add(READY_CLASS);
			return;
		}
		injectStyle(STYLE_ID, styles_default);
		const ready = enhanceSidebar();
		if (!ready) startDocumentObserver();
		attachLifecycleListeners(ready);
	}
	if (typeof window.__gsbRun === "function") window.__gsbRun();
	else {
		window.__gsbRun = run;
		run();
	}
})();
