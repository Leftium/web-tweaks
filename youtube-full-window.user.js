// ==UserScript==
// @name         YouTube Full Window
// @namespace    Leftium.com
// @author       Leftium
// @version      0.1.0
// @description  Resizes YouTube videos to full window size, hides redundant theater button, and adds a left-docked, dark-themed, resizable, zero-jump Transcript/Chapters side panel.
// @license      MIT
// @homepageURL  https://web-tweaks.leftium.com/
// @supportURL   https://github.com/Leftium/web-tweaks/issues
// @match        https://www.youtube.com/*
// @exclude      https://www.youtube.com/embed/*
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
	// userscripts/youtube-full-window/src/logic.ts
	var CONFIG = {
		storageWidthKey: "ytfw_panel_width",
		defaultWidth: 400,
		minWidth: 260,
		maxWidthRatio: .6,
		enableOnLoad: true,
		curtainColdMs: 2500,
		curtainBootMs: 800,
		curtainNavMs: 600,
		toggleCode: "KeyW"
	};
	var DOCKABLE_ID_RE = /transcript|macro-markers|chapters|timeline/;
	var NON_DOCKABLE_ID_RE = /description|comment|chat|clip|product|shopping|merch|ads|info-panel|sponsor|playlist/;
	var SCROLL_KEYS = /* @__PURE__ */ new Set([
		"PageDown",
		"PageUp",
		"Home",
		"End",
		"ArrowDown",
		"ArrowUp",
		" "
	]);
	function parseWatchRoute(pathname, search) {
		const videoId = pathname === "/watch" ? new URLSearchParams(search).get("v") || null : pathname.startsWith("/live/") ? pathname.split("/")[2] || null : /^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)\/live\/?$/.test(pathname) ? pathname : null;
		return {
			isWatch: Boolean(videoId),
			videoId
		};
	}
	function asRecord(value) {
		return typeof value === "object" && value !== null ? value : null;
	}
	function extractTargetUrlFromNavDetail(detail, origin) {
		const detailObj = asRecord(detail);
		const webCommandMetadata = asRecord(asRecord(asRecord(detailObj?.endpoint)?.commandMetadata)?.webCommandMetadata);
		const raw = typeof detailObj?.url === "string" ? detailObj.url : typeof webCommandMetadata?.url === "string" ? webCommandMetadata.url : null;
		if (!raw) return null;
		try {
			return new URL(raw, origin);
		} catch {
			return null;
		}
	}
	function parseSavedWidth(rawValue) {
		if (!rawValue) return CONFIG.defaultWidth;
		const parsed = Number.parseInt(rawValue, 10);
		return Number.isFinite(parsed) && parsed > 0 ? Math.max(CONFIG.minWidth, parsed) : CONFIG.defaultWidth;
	}
	function clampWidth(width, viewportWidth) {
		if (viewportWidth <= 0) return Math.max(CONFIG.minWidth, width);
		const maxWidth = Math.max(CONFIG.minWidth, Math.floor(viewportWidth * CONFIG.maxWidthRatio));
		return Math.min(maxWidth, Math.max(CONFIG.minWidth, width));
	}
	function classifyTargetId(targetId) {
		const lower = targetId.toLowerCase();
		if (DOCKABLE_ID_RE.test(lower)) return "dockable";
		if (NON_DOCKABLE_ID_RE.test(lower)) return "non-dockable";
		return "unknown";
	}
	/**
	* Compute target scrollTop within a panel scroller for `scrollIntoView` interception.
	* Returns `null` when `block === 'nearest'` and the element is already fully visible.
	*/
	function computePanelScrollTarget(geom) {
		const relTop = geom.elTop - geom.scTop + geom.scScrollTop;
		const bottomAligned = relTop - (geom.scClientHeight - geom.elHeight);
		let targetTop = relTop;
		if (geom.block === "center") targetTop = relTop - (geom.scClientHeight - geom.elHeight) / 2;
		else if (geom.block === "end") targetTop = bottomAligned;
		else if (geom.block === "nearest") {
			if (geom.elTop < geom.scTop) targetTop = relTop;
			else if (geom.elBottom > geom.scBottom) targetTop = bottomAligned;
			else return null;
		}
		return Math.max(0, targetTop);
	}
	// userscripts/youtube-full-window/src/resizer.ts
	function initResizer(callbacks) {
		if (!document.body) return;
		const resizer = document.createElement("div");
		resizer.id = "ytfw-resizer";
		resizer.title = "Drag to resize panel";
		document.body.appendChild(resizer);
		let isDragging = false;
		let dragRaf = 0;
		let dragOffset = 0;
		let pendingClientX = 0;
		const applyDragWidth = () => {
			const nextWidth = callbacks.clampWidth(Math.round(pendingClientX - dragOffset));
			callbacks.setWidth(nextWidth);
		};
		resizer.addEventListener("pointerdown", (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			isDragging = true;
			dragOffset = e.clientX - callbacks.clampWidth(callbacks.getWidth());
			resizer.setPointerCapture(e.pointerId);
			resizer.classList.add("dragging");
			document.body.style.userSelect = "none";
		});
		resizer.addEventListener("pointermove", (e) => {
			if (!isDragging) return;
			pendingClientX = e.clientX;
			if (dragRaf) return;
			dragRaf = requestAnimationFrame(() => {
				dragRaf = 0;
				if (!isDragging) return;
				applyDragWidth();
				callbacks.onResize(30);
			});
		});
		const finishDrag = (e) => {
			if (!isDragging) return;
			isDragging = false;
			if (dragRaf) {
				cancelAnimationFrame(dragRaf);
				dragRaf = 0;
				applyDragWidth();
			}
			if (resizer.hasPointerCapture(e.pointerId)) resizer.releasePointerCapture(e.pointerId);
			resizer.classList.remove("dragging");
			if (document.body) document.body.style.userSelect = "";
			callbacks.saveWidth(callbacks.getWidth());
			callbacks.onResize(0);
		};
		resizer.addEventListener("pointerup", finishDrag);
		resizer.addEventListener("pointercancel", finishDrag);
		resizer.addEventListener("lostpointercapture", finishDrag);
	}
	// userscripts/youtube-full-window/src/scroll-guard.ts
	function isEditableTarget(target) {
		return target instanceof Element && Boolean(target instanceof HTMLElement && target.isContentEditable || target.closest("input, textarea, select, [role=\"textbox\"]"));
	}
	function getParentCrossingShadow(node) {
		if (node.parentElement) return node.parentElement;
		const rootNode = node.getRootNode?.();
		return rootNode instanceof ShadowRoot ? rootNode.host : null;
	}
	function createScrollGuard(root, getActivePanel) {
		let scrollGuardActive = false;
		let scrollGuardTimer;
		let scrollGuardLockedY = 0;
		const panelScrollerCache = /* @__PURE__ */ new WeakMap();
		function isInsideActivePanel(node) {
			const activePanel = getActivePanel();
			if (!activePanel || !(node instanceof Node)) return false;
			for (let curr = node; curr;) {
				if (activePanel.contains(curr)) return true;
				const rootNode = curr.getRootNode?.();
				curr = rootNode instanceof ShadowRoot ? rootNode.host : null;
			}
			return false;
		}
		const origWindowScrollTo = window.scrollTo.bind(window);
		const origElScrollTo = Element.prototype.scrollTo;
		function scrollElementWithinPanelOnly(el, arg) {
			const activePanel = getActivePanel();
			if (!activePanel || el === activePanel) return;
			const elRect = el.getBoundingClientRect();
			if (elRect.height === 0 && elRect.width === 0) return;
			let scroller = panelScrollerCache.get(activePanel) ?? null;
			if (!scroller || !scroller.isConnected || !scroller.contains(el) || scroller.scrollHeight <= scroller.clientHeight + 2) {
				scroller = null;
				for (let curr = getParentCrossingShadow(el); curr && curr !== activePanel; curr = getParentCrossingShadow(curr)) if (curr.scrollHeight > curr.clientHeight + 2 && /^(auto|scroll|overlay)$/.test(getComputedStyle(curr).overflowY)) {
					scroller = curr;
					panelScrollerCache.set(activePanel, scroller);
					break;
				}
			}
			if (!scroller) return;
			const block = arg === false ? "end" : arg && typeof arg === "object" && arg.block ? arg.block : "start";
			const behavior = arg && typeof arg === "object" && arg.behavior === "smooth" ? "smooth" : "auto";
			const scRect = scroller.getBoundingClientRect();
			const targetTop = computePanelScrollTarget({
				elTop: elRect.top,
				elBottom: elRect.bottom,
				elHeight: elRect.height,
				scTop: scRect.top,
				scBottom: scRect.bottom,
				scScrollTop: scroller.scrollTop,
				scClientHeight: scroller.clientHeight,
				block
			});
			if (targetTop === null) return;
			origElScrollTo.call(scroller, {
				top: targetTop,
				behavior
			});
		}
		const scrollMethods = [
			"scrollTo",
			"scroll",
			"scrollBy"
		];
		for (const fn of scrollMethods) {
			const orig = window[fn];
			if (typeof orig === "function") {
				const patched = (...args) => {
					if (scrollGuardActive) return;
					orig.apply(window, args);
				};
				window[fn] = patched;
			}
		}
		for (const fn of scrollMethods) {
			const orig = Element.prototype[fn];
			if (typeof orig === "function") {
				const patched = function(...args) {
					if (scrollGuardActive && (this === root || this === document.body)) return;
					orig.apply(this, args);
				};
				Element.prototype[fn] = patched;
			}
		}
		const scrollTopDesc = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
		if (scrollTopDesc?.set) {
			const origSet = scrollTopDesc.set;
			Object.defineProperty(Element.prototype, "scrollTop", {
				configurable: true,
				enumerable: scrollTopDesc.enumerable,
				get: scrollTopDesc.get,
				set(val) {
					if (scrollGuardActive && (this === root || this === document.body)) return;
					origSet.call(this, val);
				}
			});
		}
		const origScrollIntoView = Element.prototype.scrollIntoView;
		if (typeof origScrollIntoView === "function") Element.prototype.scrollIntoView = function(...args) {
			if (scrollGuardActive) return;
			const activePanel = getActivePanel();
			if (activePanel && this instanceof Node && this.contains(activePanel)) return;
			if (isInsideActivePanel(this)) {
				scrollElementWithinPanelOnly(this, args[0]);
				return;
			}
			origScrollIntoView.apply(this, args);
		};
		const legacyProto = Element.prototype;
		const origScrollIntoViewIfNeeded = legacyProto.scrollIntoViewIfNeeded;
		if (typeof origScrollIntoViewIfNeeded === "function") legacyProto.scrollIntoViewIfNeeded = function(...args) {
			if (scrollGuardActive) return;
			const activePanel = getActivePanel();
			if (activePanel && this instanceof Node && this.contains(activePanel)) return;
			if (isInsideActivePanel(this)) {
				const centerIfNeeded = args[0] ?? true;
				scrollElementWithinPanelOnly(this, {
					block: centerIfNeeded ? "center" : "nearest",
					behavior: "auto"
				});
				return;
			}
			origScrollIntoViewIfNeeded.apply(this, args);
		};
		const origFocus = HTMLElement.prototype.focus;
		HTMLElement.prototype.focus = function(...args) {
			if (scrollGuardActive) return;
			if (isInsideActivePanel(this)) {
				if (!isEditableTarget(this)) return;
				const options = args[0];
				const safeOptions = options && typeof options === "object" ? {
					...options,
					preventScroll: true
				} : { preventScroll: true };
				origFocus.call(this, safeOptions);
				return;
			}
			origFocus.apply(this, args);
		};
		function cancel() {
			scrollGuardActive = false;
			clearTimeout(scrollGuardTimer);
			root.classList.remove("ytfw-scroll-lock");
		}
		function arm(duration = 1400, lockCurrentScroll = true) {
			if (lockCurrentScroll) scrollGuardLockedY = window.scrollY;
			scrollGuardActive = true;
			if (scrollGuardLockedY <= 1) root.classList.add("ytfw-scroll-lock");
			clearTimeout(scrollGuardTimer);
			scrollGuardTimer = setTimeout(cancel, duration);
		}
		function scrollToTopSmooth() {
			cancel();
			if (window.scrollY > 0) origWindowScrollTo({
				left: 0,
				top: 0,
				behavior: "smooth"
			});
		}
		function interceptWindowScroll() {
			if (scrollGuardActive && Math.abs(window.scrollY - scrollGuardLockedY) > 1) {
				origWindowScrollTo({
					left: 0,
					top: scrollGuardLockedY,
					behavior: "instant"
				});
				return true;
			}
			return false;
		}
		return {
			isActive: () => scrollGuardActive,
			arm,
			cancel,
			scrollToTopSmooth,
			interceptWindowScroll
		};
	}
	// userscripts/youtube-full-window/src/styles.css?raw
	var styles_default = ":root {\n	--ytfw-panel-width: 400px;\n	--ytfw-side-width: 0px;\n}\n\nhtml.ytfw-curtain:not(.ytfw-fullscreen)::before {\n	content: '';\n	position: fixed;\n	inset: 0;\n	background: #000;\n	z-index: 2147483647;\n	pointer-events: none;\n}\n\n.ytfw-transcript-btn {\n	display: inline-flex !important;\n	align-items: center !important;\n	justify-content: center !important;\n	vertical-align: top !important;\n	color: #fff !important;\n\n	&[aria-pressed='true'] svg {\n		fill: #3ea6ff !important;\n	}\n}\n\n.ytfw-collapse-icon {\n	display: none !important;\n}\n\n#ytfw-resizer {\n	display: none;\n	position: absolute;\n	top: 0;\n	left: var(--ytfw-panel-width);\n	width: 8px;\n	height: 100vh;\n	cursor: ew-resize;\n	z-index: 2060;\n	background: transparent;\n	touch-action: none;\n\n	&::before {\n		content: '';\n		position: absolute;\n		inset: 0 auto 0 -1px;\n		width: 3px;\n		background: transparent;\n		pointer-events: none;\n		transition: background 0.15s;\n	}\n\n	&:hover::before,\n	&.dragging::before {\n		background: rgba(62, 166, 255, 0.85);\n	}\n}\n\n/* ======================== WINDOW PLAYER MODE ======================== */\nhtml.ytfw-active:not(.ytfw-fullscreen) {\n	background: var(--yt-spec-base-background, #fff) linear-gradient(#000, #000) no-repeat 0 0 / 100%\n		100vh !important;\n	overflow-x: clip !important;\n\n	&,\n	& body {\n		scrollbar-width: none !important;\n	}\n\n	&::-webkit-scrollbar,\n	& body::-webkit-scrollbar {\n		display: none !important;\n		width: 0 !important;\n		height: 0 !important;\n	}\n\n	&.ytfw-scroll-lock,\n	&.ytfw-scroll-lock body {\n		overflow-y: hidden !important;\n	}\n\n	/* Hide SSR top-menu & non-player watch skeletons */\n	& #masthead-skeleton,\n	& #watch-page-skeleton:not(:has(#player, #movie_player)),\n	& #watch-page-skeleton > :not(#player):not(:has(#movie_player)) {\n		display: none !important;\n	}\n\n	/* Keep watch-page ancestors static so player & docked panel anchor to (0, 0) */\n	&\n		:is(\n			ytd-app,\n			#content.ytd-app,\n			#page-manager.ytd-app,\n			#watch-page-skeleton,\n			ytd-watch-flexy,\n			ytd-watch-grid,\n			:is(ytd-watch-flexy, ytd-watch-grid) :is(#columns, #primary, #primary-inner)\n		) {\n		position: static !important;\n	}\n\n	& #page-manager.ytd-app {\n		margin-top: 0 !important;\n		padding-top: var(--ytd-masthead-height, var(--ytd-toolbar-height, 56px)) !important;\n	}\n\n	/* Collapse outer Polymer player wrappers around #player-container */\n	&\n		:is(ytd-watch-flexy, ytd-watch-grid)\n		:is(\n			#full-bleed-container,\n			#player-full-bleed-container,\n			#player-wide-container,\n			#player-theater-container,\n			#player,\n			#player-container-outer,\n			#player-container-inner\n		):has(#movie_player) {\n		position: static !important;\n		width: auto !important;\n		max-width: none !important;\n		height: 0 !important;\n		min-height: 0 !important;\n		max-height: 0 !important;\n		padding: 0 !important;\n		margin: 0 !important;\n		overflow: visible !important;\n		transition: none !important;\n	}\n\n	/* Full-window player layout (skipped when Enhancer for YouTube mini/pinned player is active) */\n	& body:not(.efyt-mini-player):not(.enhancer-for-youtube-pinned-player) {\n		position: static !important;\n		margin-top: 0 !important;\n		padding-top: 100vh !important;\n		background: transparent none !important;\n\n		/* Pin SSR #player.skeleton + Polymer #player-container */\n		& #player.skeleton,\n		& #player:has(> #player-wrap #movie_player),\n		& :is(ytd-watch-flexy, ytd-watch-grid) #player-container:has(#movie_player) {\n			position: absolute !important;\n			inset: 0 auto auto var(--ytfw-side-width) !important;\n			width: calc(100% - var(--ytfw-side-width)) !important;\n			min-width: 0 !important;\n			max-width: calc(100% - var(--ytfw-side-width)) !important;\n			height: 100vh !important;\n			min-height: 100vh !important;\n			max-height: 100vh !important;\n			margin: 0 !important;\n			padding: 0 !important;\n			border-radius: 0 !important;\n			background-color: #000 !important;\n			transition: none !important;\n			z-index: 10 !important;\n		}\n\n		/* Fill player container immediately (SSR skeleton + Polymer) */\n		&\n			:is(#player.skeleton, #player:has(> #player-wrap #movie_player))\n			:is(#player-wrap, #player-api) {\n			position: static !important;\n		}\n\n		&\n			:is(#player.skeleton, #player:has(> #player-wrap #movie_player))\n			:is(#player-wrap, #player-api),\n		&\n			:is(ytd-watch-flexy, ytd-watch-grid)\n			:is(ytd-player#ytd-player, #container.ytd-player):has(#movie_player),\n		& #movie_player {\n			display: block !important;\n			width: 100% !important;\n			min-width: 0 !important;\n			max-width: 100% !important;\n			height: 100% !important;\n			min-height: 100% !important;\n			max-height: 100% !important;\n			margin: 0 !important;\n			padding: 0 !important;\n			top: 0 !important;\n			left: 0 !important;\n			border-radius: 0 !important;\n			transition: none !important;\n		}\n	}\n\n	& #movie_player {\n		background-color: #000 !important;\n\n		& .ytp-size-button {\n			display: none !important;\n		}\n\n		& .html5-video-container,\n		& video.html5-main-video {\n			top: 0 !important;\n			left: 0 !important;\n			width: 100% !important;\n			height: 100% !important;\n			margin: 0 !important;\n			padding: 0 !important;\n			transition: none !important;\n		}\n\n		& video.html5-main-video {\n			max-width: 100% !important;\n			max-height: 100% !important;\n			object-fit: contain !important;\n		}\n\n		& .ytp-chrome-bottom {\n			width: calc(100% - 24px) !important;\n			max-width: calc(100% - 24px) !important;\n			left: 12px !important;\n		}\n	}\n\n	& .ytp-cued-thumbnail-overlay {\n		z-index: 10;\n	}\n\n	& .ytp-cued-thumbnail-overlay-image {\n		background-size: contain !important;\n	}\n\n	& .html5-video-player :is(.ad-container-single-media-element-annotations, .ytp-upnext),\n	& button.ytp-button.ytp-cards-button {\n		top: 0;\n	}\n\n	& #error-screen {\n		z-index: 11;\n	}\n\n	/* Masthead & Guide */\n	& #skip-navigation.ytd-masthead {\n		top: -150vh;\n	}\n\n	&.ytfw-viewing-video #masthead-container {\n		position: absolute !important;\n		top: 100vh !important;\n		left: 0 !important;\n		right: 0 !important;\n		z-index: 0 !important;\n		transition: none !important;\n	}\n\n	&.ytfw-viewing-video tp-yt-app-drawer#guide {\n		top: 100vh !important;\n	}\n\n	/* ============== LEFT-DOCKED TRANSCRIPT & CHAPTERS PANEL ============== */\n	&.ytfw-docked {\n		& #ytfw-resizer {\n			display: block;\n		}\n\n		& .ytfw-untrap,\n		& :is(ytd-watch-flexy, ytd-watch-grid) :is(#below, #secondary, #secondary-inner, #panels) {\n			position: static !important;\n			transform: none !important;\n			filter: none !important;\n			perspective: none !important;\n			contain: none !important;\n			container-type: normal !important;\n			will-change: auto !important;\n			overflow: visible !important;\n			content-visibility: visible !important;\n			z-index: auto !important;\n		}\n\n		& .ytfw-panel {\n			position: absolute !important;\n			inset: 0 auto auto 0 !important;\n			width: var(--ytfw-panel-width) !important;\n			min-width: var(--ytfw-panel-width) !important;\n			max-width: var(--ytfw-panel-width) !important;\n			height: 100vh !important;\n			max-height: 100vh !important;\n			margin: 0 !important;\n			padding: 0 !important;\n			display: flex !important;\n			flex-direction: column !important;\n			border-radius: 0 !important;\n			border: none !important;\n			border-right: 1px solid rgba(255, 255, 255, 0.12) !important;\n			z-index: 2050 !important;\n			box-sizing: border-box !important;\n			opacity: 1 !important;\n			visibility: visible !important;\n			pointer-events: auto !important;\n			content-visibility: visible !important;\n			contain: strict !important;\n			transition: none !important;\n			color-scheme: dark !important;\n			scrollbar-color: #484848 #181818;\n			scrollbar-width: thin;\n			background: #181818 !important;\n			color: #f1f1f1 !important;\n\n			/* Scoped true YouTube Dark Mode tokens */\n			--yt-spec-base-background: #181818;\n			--yt-spec-raised-background: #212121;\n			--yt-spec-menu-background: #282828;\n			--yt-spec-inverted-background: #f1f1f1;\n			--yt-spec-additive-background: rgba(255, 255, 255, 0.1);\n			--yt-spec-outline: rgba(255, 255, 255, 0.15);\n			--yt-spec-10-percent-layer: rgba(255, 255, 255, 0.1);\n			--yt-spec-text-primary: #f1f1f1;\n			--yt-spec-text-primary-inverse: #0f0f0f;\n			--yt-spec-text-secondary: #aaaaaa;\n			--yt-spec-text-disabled: #717171;\n			--yt-spec-call-to-action: #3ea6ff;\n			--yt-spec-call-to-action-inverse: #065fd4;\n			--yt-spec-suggested-action: #263850;\n			--yt-spec-suggested-action-hover: #2c4361;\n			--yt-spec-icon-active-other: #f1f1f1;\n			--yt-spec-icon-inactive: #aaaaaa;\n			--yt-spec-icon-disabled: #606060;\n			--yt-spec-badge-chip-background: rgba(255, 255, 255, 0.1);\n			--yt-spec-button-chip-background-hover: rgba(255, 255, 255, 0.2);\n			--yt-spec-touch-response: #ffffff;\n			--yt-spec-touch-response-inverse: #000000;\n			--ytd-searchbox-background: #2f2f2f;\n			--ytd-searchbox-text-color: #f1f1f1;\n			--ytd-searchbox-legacy-border-color: rgba(255, 255, 255, 0.12);\n			--primary-text-color: #f1f1f1;\n			--secondary-text-color: #aaaaaa;\n\n			&\n				:where(\n					#content,\n					#body,\n					#scroll-container,\n					#contents,\n					ytd-item-section-renderer,\n					yt-item-section-renderer\n				) {\n				scrollbar-width: thin;\n			}\n\n			& > #header,\n			& > #subheader,\n			& > #content,\n			& > #footer {\n				width: 100% !important;\n				max-width: 100% !important;\n				box-sizing: border-box !important;\n				margin-inline: 0 !important;\n			}\n\n			/* Transcript/chapters on top; tab bar + collapse button on a single compact bottom row */\n			& > #content {\n				order: 1 !important;\n			}\n\n			& > #footer {\n				order: 2 !important;\n			}\n\n			& > #subheader {\n				order: 3 !important;\n			}\n\n			& > #header {\n				order: 4 !important;\n				flex: 0 0 auto !important;\n				position: relative !important;\n				z-index: 20 !important;\n				padding: 6px 8px 6px 12px !important;\n				min-height: 44px !important;\n				background: #212121 none !important;\n				border-top: 1px solid rgba(255, 255, 255, 0.1) !important;\n				border-bottom: none !important;\n			}\n\n			& > #header,\n			&\n				> #header\n				:is(\n					ytd-engagement-panel-title-header-renderer,\n					panel-header-view-model,\n					yt-panel-header-view-model\n				) {\n				display: flex !important;\n				flex-direction: row !important;\n				align-items: center !important;\n				justify-content: flex-end !important;\n				flex-wrap: nowrap !important;\n				gap: 4px !important;\n				width: 100% !important;\n				box-sizing: border-box !important;\n			}\n\n			&\n				> #header\n				:is(\n					ytd-engagement-panel-title-header-renderer,\n					panel-header-view-model,\n					yt-panel-header-view-model\n				) {\n				padding: 0 !important;\n				min-height: 0 !important;\n				background: transparent !important;\n			}\n\n			/* Hide redundant \"In this video\" / panel title heading */\n			& .ytfw-hidden-title {\n				display: none !important;\n			}\n\n			/* Tabs on the left, menu/collapse actions on the right of the bottom row */\n			& .ytfw-bottom-tabs {\n				order: 1 !important;\n				flex: 1 1 auto !important;\n				min-width: 0 !important;\n				width: auto !important;\n				padding: 0 !important;\n				margin: 0 !important;\n				border: none !important;\n				background: transparent !important;\n			}\n\n			& .ytfw-bottom-actions {\n				order: 2 !important;\n				flex: 0 0 auto !important;\n				width: auto !important;\n				padding: 0 !important;\n				margin: 0 !important;\n				min-height: 0 !important;\n				background: transparent !important;\n			}\n\n			&\n				> #header\n				:is(chip-bar-view-model, yt-chip-cloud-renderer, #chips-wrapper, [class*='ChipBar' i]) {\n				padding-block: 0 !important;\n				margin-block: 0 !important;\n				background: transparent !important;\n			}\n\n			/* Move transcript search input to bottom (above tab bar) as one unified full-width bottom bar */\n			&.ytfw-has-search > #content {\n				padding-inline: 0 !important;\n				padding-bottom: 0 !important;\n			}\n\n			& .ytfw-search-host {\n				display: flex !important;\n				flex-direction: column-reverse !important;\n				padding: 0 !important;\n				margin: 0 !important;\n\n				& > :not(.ytfw-search-row) {\n					padding-bottom: 8px !important;\n				}\n			}\n\n			& .ytfw-search-row {\n				flex: 0 0 auto !important;\n				position: relative !important;\n				z-index: 15 !important;\n				width: 100% !important;\n				max-width: 100% !important;\n				box-sizing: border-box !important;\n				margin: 0 !important;\n				padding: 8px 12px 4px !important;\n				background: #212121 none !important;\n				border: none !important;\n				border-top: 1px solid rgba(255, 255, 255, 0.1) !important;\n				border-radius: 0 !important;\n				box-shadow: none !important;\n\n				& > :not(.ytfw-search-pill):not(button) {\n					margin-inline: 0 !important;\n					border: none !important;\n					box-shadow: none !important;\n					background: transparent !important;\n				}\n			}\n\n			&.ytfw-has-search > #header {\n				border-top: none !important;\n				padding-top: 4px !important;\n			}\n\n			/* Replace native close X with left-collapse icon while docked */\n			& .ytfw-collapse-btn {\n				position: relative !important;\n\n				& :is(yt-icon, .yt-icon-shape, svg:not(.ytfw-collapse-icon)) {\n					opacity: 0 !important;\n				}\n\n				& > .ytfw-collapse-icon {\n					display: block !important;\n					position: absolute !important;\n					inset: 0 !important;\n					margin: auto !important;\n					color: #f1f1f1 !important;\n					fill: none !important;\n					pointer-events: none !important;\n				}\n			}\n\n			/* Prevent Chrome from skipping/culling inner lists */\n			&\n				:where(\n					#header,\n					#subheader,\n					#content,\n					#body,\n					#contents,\n					ytd-section-list-renderer,\n					ytd-item-section-renderer,\n					yt-item-section-renderer,\n					ytd-transcript-renderer,\n					ytd-transcript-segment-list-renderer,\n					ytd-macro-markers-list-renderer\n				) {\n				content-visibility: visible !important;\n				visibility: visible !important;\n			}\n\n			/* Base dark surfaces (:where lets specific component rules win cleanly) */\n			&\n				:where(\n					#subheader,\n					#content,\n					#body,\n					#scroll-container,\n					chip-bar-view-model,\n					yt-chip-cloud-renderer,\n					ytd-section-list-renderer,\n					ytd-item-section-renderer,\n					yt-item-section-renderer,\n					ytd-transcript-renderer,\n					ytd-transcript-search-panel-renderer,\n					ytd-transcript-segment-list-renderer,\n					ytd-macro-markers-list-renderer,\n					[class*='ChipBar' i],\n					[class*='SearchHeader' i]\n				) {\n				background: #181818 none !important;\n				color: #f1f1f1 !important;\n				border-color: rgba(255, 255, 255, 0.1) !important;\n			}\n\n			&\n				:where(\n					#header,\n					#header-container,\n					#title-container,\n					ytd-engagement-panel-title-header-renderer,\n					panel-header-view-model,\n					yt-panel-header-view-model,\n					[class*='PanelHeader' i],\n					[class*='HeaderViewModel' i]\n				) {\n				background: #212121 none !important;\n				color: #f1f1f1 !important;\n				border-color: rgba(255, 255, 255, 0.1) !important;\n			}\n\n			&\n				:where(\n					#header > *:not(button):not([role='tab']):not(.ytfw-search-pill),\n					#subheader > *:not(button):not([role='tab']):not(.ytfw-search-pill)\n				) {\n				background-color: transparent !important;\n				border-color: rgba(255, 255, 255, 0.1) !important;\n			}\n\n			&\n				:where(\n					#header,\n					ytd-engagement-panel-title-header-renderer,\n					panel-header-view-model,\n					yt-panel-header-view-model\n				)\n				:where(\n					h1,\n					h2,\n					h3,\n					#title-text,\n					#title,\n					yt-formatted-string,\n					.yt-core-attributed-string,\n					yt-icon,\n					.yt-icon-shape,\n					svg\n				) {\n				color: #f1f1f1 !important;\n				fill: currentColor !important;\n			}\n\n			/* Keep outer chip wrappers transparent (no dual square/rounded corners) */\n			&\n				:is(\n					chip-view-model,\n					chip-view-model button:has(.ytChipShapeChip),\n					[role='tab']:has(.ytChipShapeChip),\n					.ytChipShapeButtonReset\n				) {\n				background: transparent !important;\n				border: none !important;\n				box-shadow: none !important;\n			}\n\n			/* Chapters / Transcript tab chips — Inactive, Hover, Active */\n			&\n				:is(\n					.ytChipShapeChip,\n					yt-chip-cloud-chip-renderer:not(:has(.ytChipShapeChip)),\n					[role='tab']:not(:has(.ytChipShapeChip))\n				) {\n				background-color: rgba(255, 255, 255, 0.1) !important;\n				border-color: transparent !important;\n				border-radius: 8px !important;\n\n				&,\n				& * {\n					color: #f1f1f1 !important;\n				}\n\n				&:hover {\n					background-color: rgba(255, 255, 255, 0.2) !important;\n				}\n			}\n\n			& button:hover > .ytChipShapeChip {\n				background-color: rgba(255, 255, 255, 0.2) !important;\n			}\n\n			&\n				:is(\n					[aria-selected='true'] .ytChipShapeChip,\n					[aria-pressed='true'] .ytChipShapeChip,\n					.ytChipShapeChip.ytChipShapeActive,\n					.ytChipShapeChip[aria-selected='true'],\n					.iron-selected .ytChipShapeChip,\n					[role='tab'][aria-selected='true']:not(:has(.ytChipShapeChip)),\n					yt-chip-cloud-chip-renderer[selected]:not([selected='false']):not(:has(.ytChipShapeChip))\n				) {\n				background-color: #f1f1f1 !important;\n\n				&,\n				& * {\n					color: #0f0f0f !important;\n				}\n			}\n\n			/* Search transcript pill & clear button */\n			& .ytfw-search-pill {\n				background-color: #2f2f2f !important;\n				border: 1px solid rgba(255, 255, 255, 0.08) !important;\n				border-radius: 9999px !important;\n				color: #f1f1f1 !important;\n				box-shadow: none !important;\n				transition:\n					background-color 0.15s,\n					border-color 0.15s;\n\n				&:focus-within,\n				&:focus {\n					background-color: #383838 !important;\n					border-color: rgba(255, 255, 255, 0.28) !important;\n				}\n			}\n\n			& :is(.ytfw-search-row, .ytfw-search-pill) {\n				& :is(svg, yt-icon, .yt-icon-shape, button) {\n					color: #aaaaaa !important;\n					fill: currentColor !important;\n				}\n\n				& button:hover {\n					color: #f1f1f1 !important;\n\n					& :is(svg, yt-icon, .yt-icon-shape) {\n						color: #f1f1f1 !important;\n					}\n				}\n			}\n\n			& :is(input, textarea) {\n				color: #f1f1f1 !important;\n				-webkit-text-fill-color: #f1f1f1 !important;\n				caret-color: #f1f1f1 !important;\n			}\n\n			& .ytfw-search-input {\n				background: transparent !important;\n				border: none !important;\n				outline: none !important;\n				color: #f1f1f1 !important;\n				-webkit-text-fill-color: #f1f1f1 !important;\n				caret-color: #f1f1f1 !important;\n			}\n\n			& :is(input, textarea)::placeholder {\n				color: #9e9e9e !important;\n				-webkit-text-fill-color: #9e9e9e !important;\n				opacity: 1 !important;\n			}\n\n			& .ytfw-dup-placeholder {\n				opacity: 0 !important;\n				pointer-events: none !important;\n			}\n\n			& .ytfw-search-label {\n				color: #9e9e9e !important;\n			}\n\n			/* Chapter headings inside transcript */\n			&\n				:is(\n					ytd-transcript-section-header-renderer,\n					transcript-section-header-view-model,\n					[class*='SectionHeader' i]\n				) {\n				&,\n				& * {\n					color: #f1f1f1 !important;\n				}\n			}\n\n			/* Inactive timestamp badges */\n			& :is(.segment-timestamp, #time, [class*='Timestamp' i], [class*='TimeRange' i]) {\n				background-color: rgba(255, 255, 255, 0.1) !important;\n				border-radius: 9999px !important;\n\n				&,\n				& * {\n					color: #aaaaaa !important;\n				}\n			}\n\n			/* Transcript & Chapters rows (default, hover, active) */\n			&\n				:is(\n					transcript-segment-view-model,\n					ytd-transcript-segment-renderer,\n					timeline-chapter-view-model,\n					ytd-macro-markers-list-item-renderer,\n					macro-markers-list-item-view-model\n				) {\n				border-radius: 8px !important;\n\n				& :is(span, p, div, a, yt-formatted-string, .yt-core-attributed-string) {\n					color: #aaaaaa !important;\n				}\n\n				& :is(h1, h2, h3, h4, [class*='Title' i]) {\n					color: #f1f1f1 !important;\n				}\n\n				&:hover {\n					background-color: rgba(255, 255, 255, 0.06) !important;\n\n					& :is(span, p, div, a, yt-formatted-string, .yt-core-attributed-string) {\n						color: #f1f1f1 !important;\n					}\n				}\n\n				&:is(\n					[active]:not([active='false']),\n					[aria-current='true'],\n					.active,\n					[class*='Active'],\n					[class*='-active']\n				),\n				&\n					> :is(\n						[active]:not([active='false']),\n						[aria-current='true'],\n						.active,\n						[class*='Active'],\n						[class*='-active'],\n						[class*='highlight' i]\n					) {\n					background-color: rgba(255, 255, 255, 0.09) !important;\n					border-radius: 8px !important;\n\n					& :is(span, p, div, a, yt-formatted-string, .yt-core-attributed-string) {\n						color: #f1f1f1 !important;\n					}\n\n					& :is(.segment-timestamp, #time, [class*='Timestamp' i], [class*='TimeRange' i]) {\n						background-color: #263850 !important;\n\n						&,\n						& * {\n							color: #3ea6ff !important;\n						}\n					}\n				}\n			}\n\n			/* Floating \"Sync to video time\" pill button — lift above bottom tab bar (+ search bar when present) */\n			& :is(.ytSectionListRendererSyncContainer, #sync-container) {\n				pointer-events: none !important;\n\n				& button {\n					pointer-events: auto !important;\n				}\n			}\n\n			&\n				:where(#content, #footer)\n				:where(\n					button.ytSpecButtonShapeNextHost,\n					button.yt-spec-button-shape-next--mono.yt-spec-button-shape-next--filled\n				) {\n				translate: 0 -50px !important;\n			}\n\n			&.ytfw-has-search\n				:where(#content, #footer)\n				:where(\n					button.ytSpecButtonShapeNextHost,\n					button.yt-spec-button-shape-next--mono.yt-spec-button-shape-next--filled\n				) {\n				translate: 0 -106px !important;\n			}\n\n			&.ytfw-panel\n				:is(\n					transcript-segment-view-model,\n					ytd-transcript-segment-renderer,\n					timeline-chapter-view-model,\n					ytd-macro-markers-list-item-renderer,\n					macro-markers-list-item-view-model,\n					.ytfw-search-row,\n					.ytfw-search-pill,\n					ytd-transcript-search-box-renderer\n				)\n				button {\n				translate: none !important;\n			}\n\n			& .yt-spec-button-shape-next--mono.yt-spec-button-shape-next--filled {\n				background-color: #f1f1f1 !important;\n\n				&,\n				& * {\n					color: #0f0f0f !important;\n				}\n\n				&:hover {\n					background-color: #d9d9d9 !important;\n				}\n			}\n\n			/* Stretch inner scroll area + contain scroll ONLY on real scrollers */\n			& > #content,\n			& #body.ytd-transcript-renderer {\n				flex: 1 1 auto !important;\n				min-height: 0 !important;\n				max-height: none !important;\n				height: auto !important;\n				overflow-y: auto !important;\n				overscroll-behavior-y: contain !important;\n			}\n		}\n	}\n}\n";
	// userscripts/youtube-full-window/src/index.ts
	var STYLE_ID = "ytfw-style";
	var PANEL_SEL = "ytd-engagement-panel-section-list-renderer";
	var PANEL_TAG = PANEL_SEL.toUpperCase();
	var EXPANDED_VIS = "ENGAGEMENT_PANEL_VISIBILITY_EXPANDED";
	var HIDDEN_VIS = "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN";
	var CLOSE_BTN_SEL = "#visibility-button button, :is(ytd-engagement-panel-title-header-renderer, panel-header-view-model, yt-panel-header-view-model) button[aria-label*=\"Close\" i]";
	var PANEL_TAB_SEL = ":is(#header, #subheader) :is([role=\"tab\"], chip-view-model button, yt-chip-cloud-chip-renderer)";
	var SELECTED_TAB_SEL = "[aria-selected=\"true\"], [aria-pressed=\"true\"], [selected]:not([selected=\"false\"]), .ytChipShapeActive, .iron-selected";
	var TRANSCRIPT_SEL = "ytd-transcript-renderer, ytd-transcript-segment-renderer, transcript-segment-view-model, ytd-transcript-search-panel-renderer";
	var CHAPTERS_SEL = "ytd-macro-markers-list-renderer, ytd-macro-markers-list-item-renderer, macro-markers-list-item-view-model, timeline-chapter-view-model";
	function readSavedWidth() {
		try {
			return parseSavedWidth(localStorage.getItem(CONFIG.storageWidthKey));
		} catch {
			return CONFIG.defaultWidth;
		}
	}
	function saveWidth(w) {
		try {
			localStorage.setItem(CONFIG.storageWidthKey, String(w));
		} catch {}
	}
	function getTargetId(el) {
		return `${el.getAttribute("target-id") ?? ""} ${el.getAttribute("data-target-id") ?? ""}`.toLowerCase();
	}
	function getLabel(el) {
		return (el.getAttribute("aria-label") || el.textContent || "").trim().toLowerCase();
	}
	function createSvgIcon(size, pathData, stroke = false) {
		const ns = "http://www.w3.org/2000/svg";
		const svg = document.createElementNS(ns, "svg");
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("width", String(size));
		svg.setAttribute("height", String(size));
		if (stroke) {
			svg.setAttribute("fill", "none");
			svg.setAttribute("stroke", "currentColor");
			svg.setAttribute("stroke-width", "1.8");
			svg.setAttribute("stroke-linecap", "round");
			svg.setAttribute("stroke-linejoin", "round");
		} else svg.setAttribute("fill", "currentColor");
		const path = document.createElementNS(ns, "path");
		path.setAttribute("d", pathData);
		svg.appendChild(path);
		return svg;
	}
	function main() {
		const root = document.documentElement;
		let savedWidth = readSavedWidth();
		let userEnabled = CONFIG.enableOnLoad;
		let isWatchPage = false;
		let activeVideoId = null;
		let activePanel = null;
		let untrappedAncestors = [];
		let untrappedChain = [];
		let untrappedForPanel = null;
		let cachedPanels = null;
		let controlBtn = null;
		let panelHasTaggedInput = false;
		let isViewingVideo = false;
		let resizeTimer;
		let syncQueued = false;
		let isDispatchingResize = false;
		let curtainTimer;
		let navFinishTimer;
		let popstateTimer;
		let expandDescTimer;
		let postOpenTimers = [];
		const hookedScrollPanels = /* @__PURE__ */ new WeakSet();
		const rootVarCache = Object.create(null);
		function setRootVar(prop, val) {
			if (rootVarCache[prop] !== val) {
				rootVarCache[prop] = val;
				root.style.setProperty(prop, val);
			}
		}
		function clampWidth$1(width, vw = root.clientWidth) {
			return clampWidth(width, vw);
		}
		function updatePanelWidthVar() {
			const vw = root.clientWidth;
			if (vw > 0) setRootVar("--ytfw-panel-width", `${clampWidth$1(savedWidth, vw)}px`);
		}
		function getPanelsRoot() {
			if (cachedPanels?.isConnected && !cachedPanels.closest("[hidden]")) return cachedPanels;
			const el = document.querySelector("ytd-watch-flexy:not([hidden]) #panels, ytd-watch-grid:not([hidden]) #panels") || document.getElementById("panels");
			cachedPanels = el && !el.closest("[hidden]") ? el : null;
			return cachedPanels;
		}
		function clearWideCookie() {
			if (/(?:^|;\s*)wide=1(?:;|$)/.test(document.cookie)) {
				document.cookie = "wide=0; path=/; domain=.youtube.com; SameSite=Lax";
				document.cookie = "wide=0; path=/; SameSite=Lax";
			}
		}
		function armCurtainTimer(ms) {
			clearTimeout(curtainTimer);
			if (!document.hidden) curtainTimer = setTimeout(endCurtain, ms);
		}
		function endCurtain() {
			clearTimeout(curtainTimer);
			root.classList.remove("ytfw-curtain");
		}
		function activateWithCurtain(ms) {
			clearWideCookie();
			isViewingVideo = true;
			root.classList.add("ytfw-active", "ytfw-viewing-video", "ytfw-curtain");
			armCurtainTimer(ms);
		}
		setRootVar("--ytfw-panel-width", `${savedWidth}px`);
		injectStyle(STYLE_ID, styles_default);
		const initialRoute = parseWatchRoute(location.pathname, location.search);
		isWatchPage = initialRoute.isWatch;
		activeVideoId = initialRoute.videoId;
		if (isWatchPage && userEnabled) activateWithCurtain(CONFIG.curtainColdMs);
		document.addEventListener("playing", (e) => {
			if (root.classList.contains("ytfw-curtain") && e.target instanceof HTMLVideoElement && e.target.closest("#movie_player")) requestAnimationFrame(endCurtain);
		}, true);
		document.addEventListener("visibilitychange", () => {
			if (!document.hidden && root.classList.contains("ytfw-curtain")) {
				if (document.readyState === "complete" || document.querySelector("#movie_player")) requestAnimationFrame(endCurtain);
				else armCurtainTimer(CONFIG.curtainBootMs);
			}
		});
		document.addEventListener("fullscreenchange", () => {
			const isFs = Boolean(document.fullscreenElement);
			root.classList.toggle("ytfw-fullscreen", isFs);
			if (!isFs) requestAnimationFrame(() => {
				updatePanelWidthVar();
				schedulePlayerResize(30);
			});
		});
		const scrollGuard = createScrollGuard(root, () => activePanel);
		const isWindowPlayerActive = () => root.classList.contains("ytfw-active");
		function updateViewingVideoClass() {
			const next = isWatchPage && isWindowPlayerActive() && window.scrollY < window.innerHeight;
			if (next !== isViewingVideo) {
				isViewingVideo = next;
				root.classList.toggle("ytfw-viewing-video", next);
			}
		}
		function syncWindowPlayerState() {
			isWatchPage = parseWatchRoute(location.pathname, location.search).isWatch;
			const unavailEl = document.querySelector("[player-unavailable]");
			const unavailable = Boolean(unavailEl && !unavailEl.closest("[hidden]"));
			const shouldActivate = isWatchPage && userEnabled && !unavailable;
			const wasActive = isWindowPlayerActive();
			root.classList.toggle("ytfw-active", shouldActivate);
			updateViewingVideoClass();
			if (shouldActivate) document.querySelector("input#search[autofocus], input[name=\"search_query\"][autofocus]")?.removeAttribute("autofocus");
			else {
				scrollGuard.cancel();
				endCurtain();
			}
			if (shouldActivate !== wasActive) {
				if (!shouldActivate) setRootVar("--ytfw-side-width", "0px");
				schedulePlayerResize(40);
			}
		}
		function toggleWindowPlayer() {
			if (!isWatchPage) return;
			userEnabled = !userEnabled;
			syncWindowPlayerState();
			syncDockState();
		}
		function schedulePlayerResize(delay = 50) {
			clearTimeout(resizeTimer);
			resizeTimer = setTimeout(() => {
				isDispatchingResize = true;
				try {
					window.dispatchEvent(new Event("resize"));
				} finally {
					isDispatchingResize = false;
				}
			}, delay);
		}
		function nudgePanelRender(panel) {
			if (!panel) return;
			panel.offsetHeight;
			for (const el of panel.querySelectorAll("#content, #body, #scroll-container, #contents, ytd-item-section-renderer")) if (el.id === "content" || el.scrollHeight > el.clientHeight + 2) el.dispatchEvent(new Event("scroll"));
		}
		function getPanelTabs(panel) {
			if (!panel) return [];
			const candidates = Array.from(panel.querySelectorAll(PANEL_TAB_SEL));
			return candidates.filter((el) => !candidates.some((other) => other !== el && el.contains(other)));
		}
		function isTabSelected(tab) {
			if (!tab) return false;
			return Boolean(tab.matches(SELECTED_TAB_SEL) || tab.parentElement?.matches(SELECTED_TAB_SEL) || tab.closest("yt-chip-cloud-chip-renderer, chip-view-model")?.matches(SELECTED_TAB_SEL) || tab.querySelector(SELECTED_TAB_SEL));
		}
		function hasVisibleMatch(panel, selector) {
			for (const el of panel.querySelectorAll(selector)) if (!el.hidden && el.offsetParent !== null) return true;
			return false;
		}
		function getTranscriptTabInfo(panel) {
			const tabs = getPanelTabs(panel);
			return {
				tabs,
				labeledTab: tabs.find((t) => getLabel(t) === "transcript") || null
			};
		}
		function isShowingTranscript(panel, info = getTranscriptTabInfo(panel)) {
			if (!panel) return false;
			if (info.labeledTab) return isTabSelected(info.labeledTab);
			if (info.tabs.length > 0) {
				if (hasVisibleMatch(panel, TRANSCRIPT_SEL)) return true;
				if (hasVisibleMatch(panel, CHAPTERS_SEL)) return false;
			}
			return getTargetId(panel).includes("transcript") || Boolean(panel.querySelector(TRANSCRIPT_SEL));
		}
		function findTranscriptTab(panel) {
			const info = getTranscriptTabInfo(panel);
			if (info.labeledTab) return info.labeledTab;
			if (info.tabs.length === 2 && !isShowingTranscript(panel, info)) return info.tabs.find((t) => !isTabSelected(t)) || null;
			return null;
		}
		function hookRealScrollers(panel) {
			if (hookedScrollPanels.has(panel)) return;
			hookedScrollPanels.add(panel);
			panel.addEventListener("scroll", (e) => {
				if (e.target instanceof HTMLElement && e.target !== panel && e.target.style.overscrollBehaviorY !== "contain") e.target.style.overscrollBehaviorY = "contain";
			}, {
				capture: true,
				passive: true
			});
			const recheckDupPlaceholder = () => {
				tagSearchInputs(panel, true);
				requestAnimationFrame(() => tagSearchInputs(panel, true));
			};
			const onSearchReset = (e) => {
				if ((e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) && !e.target.value) recheckDupPlaceholder();
			};
			panel.addEventListener("input", onSearchReset, { passive: true });
			panel.addEventListener("focusout", onSearchReset, { passive: true });
			panel.addEventListener("click", (e) => {
				if (e.target instanceof Element && e.target.closest("button") && e.target.closest(".ytfw-search-pill, .ytfw-search-row")) {
					recheckDupPlaceholder();
					setTimeout(() => tagSearchInputs(panel, true), 60);
				}
			}, {
				capture: true,
				passive: true
			});
		}
		function replaceCloseIcon(panel) {
			const btn = panel?.querySelector(CLOSE_BTN_SEL);
			if (!btn || btn.querySelector(".ytfw-collapse-icon")) return;
			const svg = createSvgIcon(20, "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm4 0v16M16 9l-3 3 3 3", true);
			svg.classList.add("ytfw-collapse-icon");
			svg.setAttribute("aria-hidden", "true");
			btn.classList.add("ytfw-collapse-btn");
			btn.appendChild(svg);
			btn.title = "Collapse panel";
		}
		function syncDockLayoutClasses(panel) {
			const header = panel.querySelector(":scope > #header");
			if (header) {
				for (const el of header.querySelectorAll("#title-container, #title, #title-text, #contextual-info, [class*=\"TitleContainer\" i], [class*=\"PanelHeader\" i] :is(h1, h2, h3)")) if (!el.querySelector("button, [role=\"tab\"], chip-view-model, yt-chip-cloud-chip-renderer, input")) el.classList.add("ytfw-hidden-title");
				const containers = [header, ...header.querySelectorAll("ytd-engagement-panel-title-header-renderer, panel-header-view-model, yt-panel-header-view-model")];
				for (const container of containers) for (const child of container.children) {
					const hasTabs = Boolean(child.querySelector("[role=\"tab\"], chip-view-model, yt-chip-cloud-chip-renderer"));
					const hasClose = Boolean(child.querySelector("button[aria-label*=\"Close\" i], #visibility-button"));
					child.classList.toggle("ytfw-bottom-tabs", hasTabs && !hasClose);
					child.classList.toggle("ytfw-bottom-actions", hasClose && !hasTabs);
				}
			}
			let hasVisibleSearch = false;
			for (const host of panel.querySelectorAll(".ytSectionListRendererHost")) {
				const input = host.querySelector("input, textarea");
				const isSearchHost = Boolean(input);
				host.classList.toggle("ytfw-search-host", isSearchHost);
				for (const child of host.children) child.classList.toggle("ytfw-search-row", isSearchHost && (child === input || child.contains(input)));
				if (isSearchHost && !host.closest("[hidden]")) hasVisibleSearch = true;
			}
			panel.classList.toggle("ytfw-has-search", hasVisibleSearch);
		}
		function tagSearchInputs(panel, forceRecheck = false) {
			if (!panel) return;
			const sel = forceRecheck ? ":is(input, textarea)" : ":is(input, textarea):not([data-ytfw-dup-checked])";
			for (const input of panel.querySelectorAll(sel)) {
				let pillTarget = input.closest(".ytfw-search-pill");
				if (!pillTarget) {
					pillTarget = input;
					if ((Number.parseFloat(getComputedStyle(input).borderRadius) || 0) < 6) {
						let curr = input.parentElement;
						for (let d = 0; d < 3 && curr && curr !== panel; d++, curr = curr.parentElement) if ((Number.parseFloat(getComputedStyle(curr).borderRadius) || 0) >= 6) {
							pillTarget = curr;
							break;
						}
						if (pillTarget === input && input.parentElement && input.parentElement !== panel) pillTarget = input.parentElement;
					}
					pillTarget.classList.add("ytfw-search-pill");
					if (pillTarget !== input) input.classList.add("ytfw-search-input");
				}
				const placeholderText = (input.getAttribute("placeholder") ?? "").trim().toLowerCase();
				const searchScope = pillTarget.parentElement && pillTarget.parentElement !== panel ? pillTarget.parentElement : pillTarget;
				let matchedDupOrLabel = false;
				for (const el of searchScope.querySelectorAll("label, span, div, yt-formatted-string")) {
					if (el === input || el === pillTarget || el.contains(input) || el.querySelector("button, svg, yt-icon, input, textarea")) continue;
					const elText = (el.textContent ?? "").trim().toLowerCase();
					if (!elText) continue;
					if (placeholderText && elText === placeholderText) {
						el.classList.add("ytfw-dup-placeholder");
						matchedDupOrLabel = true;
					} else if (!placeholderText && el.tagName === "LABEL") {
						el.classList.add("ytfw-search-label");
						matchedDupOrLabel = true;
					}
				}
				if (placeholderText || matchedDupOrLabel) input.dataset.ytfwDupChecked = "1";
			}
		}
		function isDockablePanel(panel) {
			const targetClass = classifyTargetId(getTargetId(panel));
			if (targetClass === "dockable") return true;
			if (targetClass === "non-dockable") return false;
			if (panel.querySelector(`${TRANSCRIPT_SEL}, ${CHAPTERS_SEL}`)) return true;
			if (getPanelTabs(panel).some((t) => /^(transcript|chapters)$/.test(getLabel(t)))) return true;
			const title = (panel.querySelector("#header :is(#title-text, h2)")?.textContent ?? "").trim().toLowerCase();
			return /^(in this video|transcript|chapters)$/.test(title);
		}
		function getActiveDockablePanel() {
			const panelsRoot = getPanelsRoot();
			const scope = panelsRoot || document;
			for (const panel of scope.querySelectorAll(`${PANEL_SEL}[visibility="${EXPANDED_VIS}"]:not([hidden])`)) if (isDockablePanel(panel)) return panel;
			if (panelsRoot) for (const panel of panelsRoot.querySelectorAll(`${PANEL_SEL}:not([visibility="${HIDDEN_VIS}"]):not([visibility="${EXPANDED_VIS}"]):not([hidden])`)) {
				if (!isDockablePanel(panel) || panel.offsetParent === null) continue;
				const rect = panel.getBoundingClientRect();
				if (rect.width > 50 && rect.height > 50) return panel;
			}
			return null;
		}
		function clearAncestors() {
			for (const el of untrappedAncestors) el.classList.remove("ytfw-untrap");
			untrappedAncestors = [];
			untrappedChain = [];
			untrappedForPanel = null;
		}
		function isSameAncestorChain(panel) {
			if (untrappedForPanel !== panel) return false;
			let i = 0;
			for (let curr = panel.parentElement; curr && curr !== document.body && curr !== root; curr = curr.parentElement) if (untrappedChain[i++] !== curr) return false;
			return i === untrappedChain.length;
		}
		function untrapAncestors(panel, force = false) {
			if (!force && isSameAncestorChain(panel)) return;
			clearAncestors();
			untrappedForPanel = panel;
			for (let curr = panel.parentElement; curr && curr !== document.body && curr !== root; curr = curr.parentElement) {
				untrappedChain.push(curr);
				const cs = getComputedStyle(curr);
				if (cs.position !== "static" || cs.transform !== "none" || cs.filter !== "none" || cs.perspective !== "none" || cs.overflowX !== "visible" || cs.overflowY !== "visible" || cs.willChange && cs.willChange !== "auto" || cs.contain && cs.contain !== "none" && cs.contain !== "style" || cs.containerType && cs.containerType !== "normal" || cs.contentVisibility && cs.contentVisibility !== "visible" || cs.zIndex !== "auto" && Number.parseInt(cs.zIndex, 10) < 2050) {
					curr.classList.add("ytfw-untrap");
					untrappedAncestors.push(curr);
				}
			}
		}
		function syncDockState() {
			try {
				const windowMode = isWatchPage && isWindowPlayerActive();
				const openPanel = isWatchPage ? getActiveDockablePanel() : null;
				const foundPanel = windowMode ? openPanel : null;
				const panelChanged = foundPanel !== activePanel;
				if (activePanel && panelChanged) activePanel.classList.remove("ytfw-panel", "ytfw-has-search");
				const wasDocked = root.classList.contains("ytfw-docked");
				const shouldDock = Boolean(foundPanel);
				if (foundPanel) {
					hookRealScrollers(foundPanel);
					untrapAncestors(foundPanel);
					foundPanel.classList.add("ytfw-panel");
					replaceCloseIcon(foundPanel);
					syncDockLayoutClasses(foundPanel);
					tagSearchInputs(foundPanel);
					panelHasTaggedInput = Boolean(foundPanel.querySelector("[data-ytfw-dup-checked=\"1\"]"));
				} else {
					panelHasTaggedInput = false;
					clearAncestors();
				}
				activePanel = foundPanel;
				root.classList.toggle("ytfw-docked", shouldDock);
				setRootVar("--ytfw-side-width", shouldDock ? "var(--ytfw-panel-width)" : "0px");
				if (foundPanel && (!wasDocked || panelChanged)) {
					updatePanelWidthVar();
					requestAnimationFrame(() => {
						if (activePanel !== foundPanel) return;
						replaceCloseIcon(foundPanel);
						syncDockLayoutClasses(foundPanel);
						tagSearchInputs(foundPanel);
						panelHasTaggedInput = Boolean(foundPanel.querySelector("[data-ytfw-dup-checked=\"1\"]"));
						nudgePanelRender(foundPanel);
					});
				}
				if (!controlBtn?.isConnected) controlBtn = document.querySelector("#movie_player .ytfw-transcript-btn");
				if (controlBtn) {
					const pressed = String(Boolean(openPanel && isShowingTranscript(openPanel)));
					if (controlBtn.getAttribute("aria-pressed") !== pressed) controlBtn.setAttribute("aria-pressed", pressed);
				}
				if (shouldDock !== wasDocked) schedulePlayerResize(30);
			} catch (err) {
				console.error("[ytfw] syncDockState error:", err);
			}
		}
		function queueSync() {
			if (syncQueued) return;
			syncQueued = true;
			requestAnimationFrame(() => {
				syncQueued = false;
				injectControlButton();
				syncDockState();
			});
		}
		function schedulePostOpenSync(delays = [
			120,
			450,
			1e3
		]) {
			for (const t of postOpenTimers) clearTimeout(t);
			postOpenTimers = delays.map((ms) => setTimeout(queueSync, ms));
		}
		function isTranscriptButtonEl(btn) {
			if (!btn) return false;
			if (btn.closest("ytd-video-description-transcript-section-renderer") || getTargetId(btn).includes("transcript")) return true;
			if (btn.closest("ytd-watch-metadata, #description")) {
				const label = getLabel(btn);
				return label.includes("show transcript") || label === "transcript";
			}
			return false;
		}
		function isNativeTranscriptButton(el) {
			return el instanceof Element && isTranscriptButtonEl(el.closest("button"));
		}
		function findNativeTranscriptButton() {
			const direct = document.querySelector("ytd-video-description-transcript-section-renderer button, ytd-watch-metadata button[target-id*=\"transcript\" i], ytd-watch-metadata button[data-target-id*=\"transcript\" i]");
			if (direct) return direct;
			for (const btn of document.querySelectorAll("ytd-watch-metadata button, #description button")) if (isTranscriptButtonEl(btn)) return btn;
			return null;
		}
		function closePanel(panel, guardAndSync = true) {
			if (!panel) return;
			if (guardAndSync && isWindowPlayerActive()) scrollGuard.arm(700);
			const closeBtn = panel.querySelector(CLOSE_BTN_SEL);
			if (closeBtn) closeBtn.click();
			else panel.setAttribute("visibility", HIDDEN_VIS);
			if (guardAndSync) queueSync();
		}
		function switchToTranscriptTab(panel, tab, guardScroll = true) {
			if (guardScroll && isWindowPlayerActive()) scrollGuard.arm(1200);
			tab.click();
			queueSync();
			requestAnimationFrame(() => nudgePanelRender(panel));
			schedulePostOpenSync([
				120,
				450,
				900
			]);
		}
		function openExistingTranscriptPanel(currentOpenPanel = null) {
			const existing = (getPanelsRoot() || document).querySelector(`${PANEL_SEL}[target-id*="transcript" i], ${PANEL_SEL}[data-target-id*="transcript" i]`);
			if (!existing || existing.hidden || existing === currentOpenPanel || !existing.querySelector(TRANSCRIPT_SEL)) return false;
			if (isWindowPlayerActive()) scrollGuard.arm(1200, !scrollGuard.isActive());
			if (currentOpenPanel) closePanel(currentOpenPanel, false);
			existing.setAttribute("visibility", EXPANDED_VIS);
			syncDockState();
			schedulePostOpenSync([120, 450]);
			return true;
		}
		function triggerNativeTranscriptLoad(onFail, currentOpenPanel = null) {
			clearTimeout(expandDescTimer);
			const clickNative = (btn, lockScroll) => {
				if (isWindowPlayerActive()) scrollGuard.arm(1800, lockScroll);
				btn.click();
				syncDockState();
				schedulePostOpenSync();
			};
			const nativeBtn = findNativeTranscriptButton();
			if (nativeBtn) {
				clickNative(nativeBtn, true);
				return true;
			}
			const expandDesc = document.querySelector("#description-inline-expander #expand");
			if (expandDesc && expandDesc.offsetParent !== null) {
				if (isWindowPlayerActive()) scrollGuard.arm(2200);
				expandDesc.click();
				expandDescTimer = setTimeout(() => {
					const delayedBtn = findNativeTranscriptButton();
					if (delayedBtn) clickNative(delayedBtn, false);
					else if (!openExistingTranscriptPanel(currentOpenPanel) && onFail) onFail();
				}, 150);
				return true;
			}
			return openExistingTranscriptPanel(currentOpenPanel);
		}
		function toggleTranscript() {
			clearTimeout(expandDescTimer);
			const openPanel = getActiveDockablePanel();
			if (openPanel) {
				if (isShowingTranscript(openPanel)) {
					closePanel(openPanel);
					return;
				}
				const transcriptTab = findTranscriptTab(openPanel);
				if (transcriptTab) {
					switchToTranscriptTab(openPanel, transcriptTab);
					return;
				}
				const closeChapters = () => {
					if (getActiveDockablePanel() === openPanel) closePanel(openPanel);
				};
				if (triggerNativeTranscriptLoad(closeChapters, openPanel)) return;
				closeChapters();
				return;
			}
			triggerNativeTranscriptLoad();
		}
		function injectControlButton() {
			try {
				if (!isWatchPage || controlBtn && controlBtn.isConnected) return;
				const player = document.querySelector("#movie_player");
				if (!player) return;
				const existing = player.querySelector(".ytfw-transcript-btn");
				if (existing) {
					controlBtn = existing;
					return;
				}
				const anchor = player.querySelector(".ytp-subtitles-button, .ytp-settings-button");
				const container = anchor?.parentElement || player.querySelector(".ytp-right-controls-left, .ytp-right-controls");
				if (!container) return;
				const svg = createSvgIcon(22, "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm0 2v12h16V6H4zm2 2h12v2H6V8zm0 4h12v2H6v-2zm0 4h8v2H6v-2z");
				const btn = document.createElement("button");
				btn.type = "button";
				btn.className = "ytp-button ytfw-transcript-btn";
				btn.title = "Toggle Transcript";
				btn.setAttribute("aria-label", "Toggle Transcript");
				btn.appendChild(svg);
				btn.addEventListener("click", toggleTranscript);
				if (anchor && anchor.parentElement === container) container.insertBefore(btn, anchor);
				else container.prepend(btn);
				controlBtn = btn;
			} catch (err) {
				console.error("[ytfw] injectControlButton error:", err);
			}
		}
		function handleToggleKey(e) {
			if (e.code !== CONFIG.toggleCode || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
			if (!isWatchPage || isEditableTarget(e.composedPath?.()[0] || e.target)) return;
			e.preventDefault();
			e.stopPropagation();
			if (e.type === "keydown" && !e.repeat) toggleWindowPlayer();
		}
		window.addEventListener("keydown", handleToggleKey, true);
		window.addEventListener("keyup", handleToggleKey, true);
		window.addEventListener("scroll", () => {
			if (scrollGuard.interceptWindowScroll()) return;
			updateViewingVideoClass();
		}, { passive: true });
		const cancelScrollGuardOutsidePanel = (e) => {
			if (!scrollGuard.isActive()) return;
			if (e instanceof WheelEvent && e.deltaMode === 0 && Math.abs(e.deltaY) < 4) return;
			if (!activePanel || !(e.target instanceof Node) || !activePanel.contains(e.target)) scrollGuard.cancel();
		};
		window.addEventListener("wheel", cancelScrollGuardOutsidePanel, {
			passive: true,
			capture: true
		});
		window.addEventListener("touchstart", cancelScrollGuardOutsidePanel, {
			passive: true,
			capture: true
		});
		window.addEventListener("keydown", (e) => {
			if (scrollGuard.isActive() && SCROLL_KEYS.has(e.key) && !isEditableTarget(e.composedPath?.()[0] || e.target)) scrollGuard.cancel();
		}, {
			passive: true,
			capture: true
		});
		let resizeUntrapRaf = 0;
		window.addEventListener("resize", () => {
			if (isDispatchingResize) return;
			updateViewingVideoClass();
			updatePanelWidthVar();
			if (activePanel && !resizeUntrapRaf) resizeUntrapRaf = requestAnimationFrame(() => {
				resizeUntrapRaf = 0;
				if (activePanel) untrapAncestors(activePanel, true);
			});
		});
		document.addEventListener("click", (e) => {
			if (!(e.target instanceof Element) || !isWindowPlayerActive() || !e.isTrusted) return;
			if (activePanel?.contains(e.target)) {
				if (e.target.closest(CLOSE_BTN_SEL)) scrollGuard.arm(700);
				else if (e.target.closest(PANEL_TAB_SEL)) {
					scrollGuard.arm(1200);
					schedulePostOpenSync([
						120,
						450,
						900
					]);
				}
				return;
			}
			if (isNativeTranscriptButton(e.target)) {
				const openPanel = getActiveDockablePanel();
				if (openPanel) {
					if (isShowingTranscript(openPanel)) {
						e.preventDefault();
						e.stopPropagation();
						scrollGuard.scrollToTopSmooth();
						return;
					}
					const tab = findTranscriptTab(openPanel);
					if (tab) {
						e.preventDefault();
						e.stopPropagation();
						switchToTranscriptTab(openPanel, tab, false);
						scrollGuard.scrollToTopSmooth();
						return;
					}
				}
				schedulePostOpenSync([120, 400]);
				requestAnimationFrame(() => scrollGuard.scrollToTopSmooth());
				return;
			}
			if (e.target.closest(".ytp-chapter-container")) {
				scrollGuard.arm(activePanel ? 600 : 1200);
				schedulePostOpenSync([120, 400]);
			}
		}, true);
		function clearAsyncNavTimers() {
			clearTimeout(navFinishTimer);
			clearTimeout(popstateTimer);
			clearTimeout(expandDescTimer);
			for (const t of postOpenTimers) clearTimeout(t);
			postOpenTimers = [];
		}
		function onNavigateStart(e) {
			scrollGuard.cancel();
			clearAsyncNavTimers();
			const targetUrl = extractTargetUrlFromNavDetail("detail" in e ? e.detail : null, location.origin);
			if (!targetUrl) return;
			const targetRoute = parseWatchRoute(targetUrl.pathname, targetUrl.search);
			if (targetRoute.isWatch && userEnabled) {
				if (!isWatchPage || targetRoute.videoId && targetRoute.videoId !== activeVideoId) activateWithCurtain(CONFIG.curtainNavMs);
				else clearWideCookie();
			} else endCurtain();
		}
		function onNavigateFinish() {
			clearTimeout(popstateTimer);
			cachedPanels = null;
			const { videoId } = parseWatchRoute(location.pathname, location.search);
			const videoChanged = videoId !== activeVideoId;
			activeVideoId = videoId;
			syncWindowPlayerState();
			if (!isWatchPage) {
				syncDockState();
				return;
			}
			queueSync();
			const vidEl = document.querySelector("#movie_player video.html5-main-video");
			if (vidEl && !vidEl.paused && vidEl.readyState >= 2) requestAnimationFrame(endCurtain);
			if (videoChanged) {
				if (isWindowPlayerActive()) schedulePlayerResize(40);
				clearTimeout(navFinishTimer);
				navFinishTimer = setTimeout(() => {
					syncWindowPlayerState();
					queueSync();
				}, 250);
			}
		}
		window.addEventListener("yt-navigate-start", onNavigateStart);
		window.addEventListener("yt-navigate-finish", onNavigateFinish);
		window.addEventListener("yt-navigate-error", () => {
			endCurtain();
			syncWindowPlayerState();
			syncDockState();
		});
		window.addEventListener("popstate", () => {
			clearTimeout(popstateTimer);
			popstateTimer = setTimeout(onNavigateFinish, 350);
		});
		function classifyMutations(mutations) {
			if (!isWatchPage) return 0;
			const needsButton = !controlBtn || !controlBtn.isConnected;
			const panels = getPanelsRoot();
			let result = 0;
			for (const m of mutations) {
				const target = m.target;
				if (!(target instanceof Element)) continue;
				if (m.type === "attributes" && m.attributeName === "player-unavailable") return 2;
				if (result) continue;
				if (panels && (target === panels || panels.contains(target))) {
					if (m.type === "attributes") {
						if (target.tagName === PANEL_TAG || m.attributeName === "aria-selected" || m.attributeName === "aria-pressed" || m.attributeName === "selected") result = 1;
					} else if (target === panels || target.tagName === PANEL_TAG || target.id === "content" && target.parentElement?.tagName === PANEL_TAG || target.closest("#header, #subheader, ytd-transcript-search-box-renderer")) result = 1;
					else if (activePanel && !panelHasTaggedInput && activePanel.contains(target)) {
						for (const n of m.addedNodes) if (n instanceof Element && (n.tagName === "INPUT" || n.tagName === "TEXTAREA" || n.getElementsByTagName("input").length > 0 || n.getElementsByTagName("textarea").length > 0)) {
							result = 1;
							break;
						}
					}
					continue;
				}
				if (m.type === "childList") {
					if (!panels && (/^(secondary|secondary-inner)$/.test(target.id) || /^YTD-WATCH-(FLEXY|GRID)$/.test(target.tagName))) result = 1;
					else if (needsButton && (target.id === "movie_player" || target.id === "player-container" || target.closest("#movie_player"))) result = 1;
				}
			}
			return result;
		}
		function boot() {
			initResizer({
				getWidth: () => savedWidth,
				setWidth: (w) => {
					savedWidth = w;
					setRootVar("--ytfw-panel-width", `${savedWidth}px`);
				},
				clampWidth: (w) => clampWidth$1(w),
				saveWidth,
				onResize: schedulePlayerResize
			});
			updatePanelWidthVar();
			syncWindowPlayerState();
			if (root.classList.contains("ytfw-curtain")) armCurtainTimer(CONFIG.curtainBootMs);
			new MutationObserver((mutations) => {
				const level = classifyMutations(mutations);
				if (level === 2) syncWindowPlayerState();
				if (level) queueSync();
			}).observe(document.querySelector("ytd-page-manager") || document.body || root, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: [
					"visibility",
					"hidden",
					"target-id",
					"data-target-id",
					"aria-selected",
					"aria-pressed",
					"selected",
					"player-unavailable"
				]
			});
			queueSync();
		}
		if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
		else boot();
	}
	if (!window.__ytfwLoaded) {
		window.__ytfwLoaded = true;
		onDocumentElementReady(main);
	}
})();
