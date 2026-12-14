import { injectStyle, onDocumentElementReady } from '../../shared/dom.ts';
import {
	clampWidth as clampWidthToViewport,
	classifyTargetId,
	CONFIG,
	extractTargetUrlFromNavDetail,
	parseSavedWidth,
	parseWatchRoute,
	SCROLL_KEYS
} from './logic.ts';
import { initResizer } from './resizer.ts';
import { createScrollGuard, isEditableTarget } from './scroll-guard.ts';
import styles from './styles.css?raw';

declare global {
	interface Window {
		__ytfwLoaded?: boolean;
	}
}

const STYLE_ID = 'ytfw-style';
const PANEL_SEL = 'ytd-engagement-panel-section-list-renderer';
const PANEL_TAG = PANEL_SEL.toUpperCase();
const EXPANDED_VIS = 'ENGAGEMENT_PANEL_VISIBILITY_EXPANDED';
const HIDDEN_VIS = 'ENGAGEMENT_PANEL_VISIBILITY_HIDDEN';
const CLOSE_BTN_SEL =
	'#visibility-button button, :is(ytd-engagement-panel-title-header-renderer, panel-header-view-model, yt-panel-header-view-model) button[aria-label*="Close" i]';
const PANEL_TAB_SEL =
	':is(#header, #subheader) :is([role="tab"], chip-view-model button, yt-chip-cloud-chip-renderer)';
const SELECTED_TAB_SEL =
	'[aria-selected="true"], [aria-pressed="true"], [selected]:not([selected="false"]), .ytChipShapeActive, .iron-selected';
const TRANSCRIPT_SEL =
	'ytd-transcript-renderer, ytd-transcript-segment-renderer, transcript-segment-view-model, ytd-transcript-search-panel-renderer';
const CHAPTERS_SEL =
	'ytd-macro-markers-list-renderer, ytd-macro-markers-list-item-renderer, macro-markers-list-item-view-model, timeline-chapter-view-model';

function readSavedWidth(): number {
	try {
		return parseSavedWidth(localStorage.getItem(CONFIG.storageWidthKey));
	} catch {
		return CONFIG.defaultWidth;
	}
}

function saveWidth(w: number): void {
	try {
		localStorage.setItem(CONFIG.storageWidthKey, String(w));
	} catch {
		// Ignore storage errors in restricted contexts
	}
}

function getTargetId(el: Element): string {
	return `${el.getAttribute('target-id') ?? ''} ${el.getAttribute('data-target-id') ?? ''}`.toLowerCase();
}

function getLabel(el: Element): string {
	return (el.getAttribute('aria-label') || el.textContent || '').trim().toLowerCase();
}

function createSvgIcon(size: number, pathData: string, stroke = false): SVGSVGElement {
	const ns = 'http://www.w3.org/2000/svg';
	const svg = document.createElementNS(ns, 'svg');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('width', String(size));
	svg.setAttribute('height', String(size));
	if (stroke) {
		svg.setAttribute('fill', 'none');
		svg.setAttribute('stroke', 'currentColor');
		svg.setAttribute('stroke-width', '1.8');
		svg.setAttribute('stroke-linecap', 'round');
		svg.setAttribute('stroke-linejoin', 'round');
	} else {
		svg.setAttribute('fill', 'currentColor');
	}
	const path = document.createElementNS(ns, 'path');
	path.setAttribute('d', pathData);
	svg.appendChild(path);
	return svg;
}

function main(): void {
	const root = document.documentElement;

	let savedWidth = readSavedWidth();
	let userEnabled: boolean = CONFIG.enableOnLoad;
	let isWatchPage = false;
	let activeVideoId: string | null = null;
	let activePanel: HTMLElement | null = null;
	let untrappedAncestors: Element[] = [];
	let untrappedChain: Element[] = [];
	let untrappedForPanel: HTMLElement | null = null;
	let cachedPanels: Element | null = null;
	let controlBtn: HTMLButtonElement | null = null;
	let panelHasTaggedInput = false;
	let isViewingVideo = false;
	let resizeTimer: ReturnType<typeof setTimeout> | undefined;
	let syncQueued = false;
	let isDispatchingResize = false;

	// Curtain & async nav timers
	let curtainTimer: ReturnType<typeof setTimeout> | undefined;
	let navFinishTimer: ReturnType<typeof setTimeout> | undefined;
	let popstateTimer: ReturnType<typeof setTimeout> | undefined;
	let expandDescTimer: ReturnType<typeof setTimeout> | undefined;
	let postOpenTimers: ReturnType<typeof setTimeout>[] = [];
	const hookedScrollPanels = new WeakSet<HTMLElement>();

	// Cache CSS custom property writes to avoid redundant style recalcs
	const rootVarCache: Record<string, string> = Object.create(null) as Record<string, string>;
	function setRootVar(prop: string, val: string): void {
		if (rootVarCache[prop] !== val) {
			rootVarCache[prop] = val;
			root.style.setProperty(prop, val);
		}
	}

	function clampWidth(width: number, vw = root.clientWidth): number {
		return clampWidthToViewport(width, vw);
	}

	function updatePanelWidthVar(): void {
		const vw = root.clientWidth;
		if (vw > 0) setRootVar('--ytfw-panel-width', `${clampWidth(savedWidth, vw)}px`);
	}

	function getPanelsRoot(): Element | null {
		if (cachedPanels?.isConnected && !cachedPanels.closest('[hidden]')) return cachedPanels;
		const el =
			document.querySelector(
				'ytd-watch-flexy:not([hidden]) #panels, ytd-watch-grid:not([hidden]) #panels'
			) || document.getElementById('panels');
		cachedPanels = el && !el.closest('[hidden]') ? el : null;
		return cachedPanels;
	}

	// --- 1. Route, Cookie & Curtain Helpers ---
	// Clear wide=1 so YouTube doesn't reparent #movie_player into Theater mode on reload
	function clearWideCookie(): void {
		if (/(?:^|;\s*)wide=1(?:;|$)/.test(document.cookie)) {
			document.cookie = 'wide=0; path=/; domain=.youtube.com; SameSite=Lax';
			document.cookie = 'wide=0; path=/; SameSite=Lax';
		}
	}

	function armCurtainTimer(ms: number): void {
		clearTimeout(curtainTimer);
		if (!document.hidden) curtainTimer = setTimeout(endCurtain, ms);
	}

	function endCurtain(): void {
		clearTimeout(curtainTimer);
		root.classList.remove('ytfw-curtain');
	}

	function activateWithCurtain(ms: number): void {
		clearWideCookie();
		isViewingVideo = true;
		root.classList.add('ytfw-active', 'ytfw-viewing-video', 'ytfw-curtain');
		armCurtainTimer(ms);
	}

	// --- 2. Inject Styles IMMEDIATELY at document-start ---
	setRootVar('--ytfw-panel-width', `${savedWidth}px`);
	injectStyle(STYLE_ID, styles);

	// Apply watch-page classes + basic curtain BEFORE first paint on cold load
	const initialRoute = parseWatchRoute(location.pathname, location.search);
	isWatchPage = initialRoute.isWatch;
	activeVideoId = initialRoute.videoId;
	if (isWatchPage && userEnabled) activateWithCurtain(CONFIG.curtainColdMs);

	document.addEventListener(
		'playing',
		(e) => {
			if (
				root.classList.contains('ytfw-curtain') &&
				e.target instanceof HTMLVideoElement &&
				e.target.closest('#movie_player')
			) {
				requestAnimationFrame(endCurtain);
			}
		},
		true
	);

	// If opened in a background tab, lift immediately if already loaded, else arm short timer
	document.addEventListener('visibilitychange', () => {
		if (!document.hidden && root.classList.contains('ytfw-curtain')) {
			if (document.readyState === 'complete' || document.querySelector('#movie_player')) {
				requestAnimationFrame(endCurtain);
			} else {
				armCurtainTimer(CONFIG.curtainBootMs);
			}
		}
	});

	document.addEventListener('fullscreenchange', () => {
		const isFs = Boolean(document.fullscreenElement);
		root.classList.toggle('ytfw-fullscreen', isFs);
		if (!isFs) {
			requestAnimationFrame(() => {
				updatePanelWidthVar();
				schedulePlayerResize(30);
			});
		}
	});

	// --- 3. Window-Player State & Scroll Guard ---
	const scrollGuard = createScrollGuard(root, () => activePanel);
	const isWindowPlayerActive = (): boolean => root.classList.contains('ytfw-active');

	function updateViewingVideoClass(): void {
		const next = isWatchPage && isWindowPlayerActive() && window.scrollY < window.innerHeight;
		if (next !== isViewingVideo) {
			isViewingVideo = next;
			root.classList.toggle('ytfw-viewing-video', next);
		}
	}

	function syncWindowPlayerState(): void {
		isWatchPage = parseWatchRoute(location.pathname, location.search).isWatch;
		const unavailEl = document.querySelector('[player-unavailable]');
		const unavailable = Boolean(unavailEl && !unavailEl.closest('[hidden]'));
		const shouldActivate = isWatchPage && userEnabled && !unavailable;
		const wasActive = isWindowPlayerActive();

		root.classList.toggle('ytfw-active', shouldActivate);
		updateViewingVideoClass();

		if (shouldActivate) {
			document
				.querySelector('input#search[autofocus], input[name="search_query"][autofocus]')
				?.removeAttribute('autofocus');
		} else {
			scrollGuard.cancel();
			endCurtain();
		}

		if (shouldActivate !== wasActive) {
			if (!shouldActivate) setRootVar('--ytfw-side-width', '0px');
			schedulePlayerResize(40);
		}
	}

	function toggleWindowPlayer(): void {
		if (!isWatchPage) return;
		userEnabled = !userEnabled;
		syncWindowPlayerState();
		syncDockState();
	}

	function schedulePlayerResize(delay = 50): void {
		clearTimeout(resizeTimer);
		resizeTimer = setTimeout(() => {
			isDispatchingResize = true;
			try {
				window.dispatchEvent(new Event('resize'));
			} finally {
				isDispatchingResize = false;
			}
		}, delay);
	}

	function nudgePanelRender(panel: HTMLElement | null): void {
		if (!panel) return;
		void panel.offsetHeight;
		for (const el of panel.querySelectorAll(
			'#content, #body, #scroll-container, #contents, ytd-item-section-renderer'
		)) {
			if (el.id === 'content' || el.scrollHeight > el.clientHeight + 2) {
				el.dispatchEvent(new Event('scroll'));
			}
		}
	}

	// --- 4. Panel Detection, Tab Helpers, Dark Mode & Safe Scroll Containment ---
	function getPanelTabs(panel: Element | null): HTMLElement[] {
		if (!panel) return [];
		const candidates = Array.from(panel.querySelectorAll<HTMLElement>(PANEL_TAB_SEL));
		return candidates.filter(
			(el) => !candidates.some((other) => other !== el && el.contains(other))
		);
	}

	function isTabSelected(tab: Element | null): boolean {
		if (!tab) return false;
		return Boolean(
			tab.matches(SELECTED_TAB_SEL) ||
			tab.parentElement?.matches(SELECTED_TAB_SEL) ||
			tab.closest('yt-chip-cloud-chip-renderer, chip-view-model')?.matches(SELECTED_TAB_SEL) ||
			tab.querySelector(SELECTED_TAB_SEL)
		);
	}

	function hasVisibleMatch(panel: Element, selector: string): boolean {
		for (const el of panel.querySelectorAll<HTMLElement>(selector)) {
			if (!el.hidden && el.offsetParent !== null) return true;
		}
		return false;
	}

	interface TranscriptTabInfo {
		tabs: HTMLElement[];
		labeledTab: HTMLElement | null;
	}

	function getTranscriptTabInfo(panel: Element | null): TranscriptTabInfo {
		const tabs = getPanelTabs(panel);
		const labeledTab = tabs.find((t) => getLabel(t) === 'transcript') || null;
		return { tabs, labeledTab };
	}

	function isShowingTranscript(
		panel: Element | null,
		info: TranscriptTabInfo = getTranscriptTabInfo(panel)
	): boolean {
		if (!panel) return false;
		if (info.labeledTab) return isTabSelected(info.labeledTab);
		if (info.tabs.length > 0) {
			if (hasVisibleMatch(panel, TRANSCRIPT_SEL)) return true;
			if (hasVisibleMatch(panel, CHAPTERS_SEL)) return false;
		}
		return (
			getTargetId(panel).includes('transcript') || Boolean(panel.querySelector(TRANSCRIPT_SEL))
		);
	}

	function findTranscriptTab(panel: Element | null): HTMLElement | null {
		const info = getTranscriptTabInfo(panel);
		if (info.labeledTab) return info.labeledTab;
		// Locale-independent fallback: in a 2-tab panel currently showing Chapters, pick the unselected tab
		if (info.tabs.length === 2 && !isShowingTranscript(panel, info)) {
			return info.tabs.find((t) => !isTabSelected(t)) || null;
		}
		return null;
	}

	function hookRealScrollers(panel: HTMLElement): void {
		if (hookedScrollPanels.has(panel)) return;
		hookedScrollPanels.add(panel);
		panel.addEventListener(
			'scroll',
			(e) => {
				if (
					e.target instanceof HTMLElement &&
					e.target !== panel &&
					e.target.style.overscrollBehaviorY !== 'contain'
				) {
					e.target.style.overscrollBehaviorY = 'contain';
				}
			},
			{ capture: true, passive: true }
		);

		const recheckDupPlaceholder = (): void => {
			tagSearchInputs(panel, true);
			requestAnimationFrame(() => tagSearchInputs(panel, true));
		};
		const onSearchReset = (e: Event): void => {
			if (
				(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) &&
				!e.target.value
			) {
				recheckDupPlaceholder();
			}
		};
		panel.addEventListener('input', onSearchReset, { passive: true });
		panel.addEventListener('focusout', onSearchReset, { passive: true });
		panel.addEventListener(
			'click',
			(e) => {
				if (
					e.target instanceof Element &&
					e.target.closest('button') &&
					e.target.closest('.ytfw-search-pill, .ytfw-search-row')
				) {
					recheckDupPlaceholder();
					setTimeout(() => tagSearchInputs(panel, true), 60);
				}
			},
			{ capture: true, passive: true }
		);
	}

	function replaceCloseIcon(panel: HTMLElement | null): void {
		const btn = panel?.querySelector<HTMLElement>(CLOSE_BTN_SEL);
		if (!btn || btn.querySelector('.ytfw-collapse-icon')) return;
		const svg = createSvgIcon(
			20,
			'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm4 0v16M16 9l-3 3 3 3',
			true
		);
		svg.classList.add('ytfw-collapse-icon');
		svg.setAttribute('aria-hidden', 'true');
		btn.classList.add('ytfw-collapse-btn');
		btn.appendChild(svg);
		btn.title = 'Collapse panel';
	}

	function syncDockLayoutClasses(panel: HTMLElement): void {
		const header = panel.querySelector(':scope > #header');
		if (header) {
			for (const el of header.querySelectorAll(
				'#title-container, #title, #title-text, #contextual-info, [class*="TitleContainer" i], [class*="PanelHeader" i] :is(h1, h2, h3)'
			)) {
				if (
					!el.querySelector(
						'button, [role="tab"], chip-view-model, yt-chip-cloud-chip-renderer, input'
					)
				) {
					el.classList.add('ytfw-hidden-title');
				}
			}

			const containers = [
				header,
				...header.querySelectorAll(
					'ytd-engagement-panel-title-header-renderer, panel-header-view-model, yt-panel-header-view-model'
				)
			];
			for (const container of containers) {
				for (const child of container.children) {
					const hasTabs = Boolean(
						child.querySelector('[role="tab"], chip-view-model, yt-chip-cloud-chip-renderer')
					);
					const hasClose = Boolean(
						child.querySelector('button[aria-label*="Close" i], #visibility-button')
					);
					child.classList.toggle('ytfw-bottom-tabs', hasTabs && !hasClose);
					child.classList.toggle('ytfw-bottom-actions', hasClose && !hasTabs);
				}
			}
		}

		let hasVisibleSearch = false;
		for (const host of panel.querySelectorAll('.ytSectionListRendererHost')) {
			const input = host.querySelector('input, textarea');
			const isSearchHost = Boolean(input);
			host.classList.toggle('ytfw-search-host', isSearchHost);
			for (const child of host.children) {
				child.classList.toggle(
					'ytfw-search-row',
					isSearchHost && (child === input || child.contains(input))
				);
			}
			if (isSearchHost && !host.closest('[hidden]')) hasVisibleSearch = true;
		}
		panel.classList.toggle('ytfw-has-search', hasVisibleSearch);
	}

	function tagSearchInputs(panel: HTMLElement | null, forceRecheck = false): void {
		if (!panel) return;
		const sel = forceRecheck
			? ':is(input, textarea)'
			: ':is(input, textarea):not([data-ytfw-dup-checked])';
		for (const input of panel.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(sel)) {
			let pillTarget = input.closest('.ytfw-search-pill');
			if (!pillTarget) {
				pillTarget = input;
				if ((Number.parseFloat(getComputedStyle(input).borderRadius) || 0) < 6) {
					let curr = input.parentElement;
					for (let d = 0; d < 3 && curr && curr !== panel; d++, curr = curr.parentElement) {
						if ((Number.parseFloat(getComputedStyle(curr).borderRadius) || 0) >= 6) {
							pillTarget = curr;
							break;
						}
					}
					if (pillTarget === input && input.parentElement && input.parentElement !== panel) {
						pillTarget = input.parentElement;
					}
				}
				pillTarget.classList.add('ytfw-search-pill');
				if (pillTarget !== input) input.classList.add('ytfw-search-input');
			}

			const placeholderText = (input.getAttribute('placeholder') ?? '').trim().toLowerCase();
			const searchScope =
				pillTarget.parentElement && pillTarget.parentElement !== panel
					? pillTarget.parentElement
					: pillTarget;

			let matchedDupOrLabel = false;
			for (const el of searchScope.querySelectorAll('label, span, div, yt-formatted-string')) {
				if (
					el === input ||
					el === pillTarget ||
					el.contains(input) ||
					el.querySelector('button, svg, yt-icon, input, textarea')
				) {
					continue;
				}
				const elText = (el.textContent ?? '').trim().toLowerCase();
				if (!elText) continue;
				if (placeholderText && elText === placeholderText) {
					el.classList.add('ytfw-dup-placeholder');
					matchedDupOrLabel = true;
				} else if (!placeholderText && el.tagName === 'LABEL') {
					el.classList.add('ytfw-search-label');
					matchedDupOrLabel = true;
				}
			}

			if (placeholderText || matchedDupOrLabel) {
				input.dataset.ytfwDupChecked = '1';
			}
		}
	}

	function isDockablePanel(panel: Element): boolean {
		const targetClass = classifyTargetId(getTargetId(panel));
		if (targetClass === 'dockable') return true;
		if (targetClass === 'non-dockable') return false;
		if (panel.querySelector(`${TRANSCRIPT_SEL}, ${CHAPTERS_SEL}`)) return true;

		if (getPanelTabs(panel).some((t) => /^(transcript|chapters)$/.test(getLabel(t)))) return true;
		const title = (panel.querySelector('#header :is(#title-text, h2)')?.textContent ?? '')
			.trim()
			.toLowerCase();
		return /^(in this video|transcript|chapters)$/.test(title);
	}

	function getActiveDockablePanel(): HTMLElement | null {
		const panelsRoot = getPanelsRoot();
		const scope: ParentNode = panelsRoot || document;
		for (const panel of scope.querySelectorAll<HTMLElement>(
			`${PANEL_SEL}[visibility="${EXPANDED_VIS}"]:not([hidden])`
		)) {
			if (isDockablePanel(panel)) return panel;
		}

		if (panelsRoot) {
			for (const panel of panelsRoot.querySelectorAll<HTMLElement>(
				`${PANEL_SEL}:not([visibility="${HIDDEN_VIS}"]):not([visibility="${EXPANDED_VIS}"]):not([hidden])`
			)) {
				if (!isDockablePanel(panel) || panel.offsetParent === null) continue;
				const rect = panel.getBoundingClientRect();
				if (rect.width > 50 && rect.height > 50) return panel;
			}
		}
		return null;
	}

	function clearAncestors(): void {
		for (const el of untrappedAncestors) el.classList.remove('ytfw-untrap');
		untrappedAncestors = [];
		untrappedChain = [];
		untrappedForPanel = null;
	}

	function isSameAncestorChain(panel: HTMLElement): boolean {
		if (untrappedForPanel !== panel) return false;
		let i = 0;
		for (
			let curr = panel.parentElement;
			curr && curr !== document.body && curr !== root;
			curr = curr.parentElement
		) {
			if (untrappedChain[i++] !== curr) return false;
		}
		return i === untrappedChain.length;
	}

	function untrapAncestors(panel: HTMLElement, force = false): void {
		if (!force && isSameAncestorChain(panel)) return;
		clearAncestors();
		untrappedForPanel = panel;
		for (
			let curr = panel.parentElement;
			curr && curr !== document.body && curr !== root;
			curr = curr.parentElement
		) {
			untrappedChain.push(curr);
			const cs = getComputedStyle(curr);
			const trapsLayout =
				cs.position !== 'static' ||
				cs.transform !== 'none' ||
				cs.filter !== 'none' ||
				cs.perspective !== 'none' ||
				cs.overflowX !== 'visible' ||
				cs.overflowY !== 'visible' ||
				(cs.willChange && cs.willChange !== 'auto') ||
				(cs.contain && cs.contain !== 'none' && cs.contain !== 'style') ||
				(cs.containerType && cs.containerType !== 'normal') ||
				(cs.contentVisibility && cs.contentVisibility !== 'visible') ||
				(cs.zIndex !== 'auto' && Number.parseInt(cs.zIndex, 10) < 2050);

			if (trapsLayout) {
				curr.classList.add('ytfw-untrap');
				untrappedAncestors.push(curr);
			}
		}
	}

	function syncDockState(): void {
		try {
			const windowMode = isWatchPage && isWindowPlayerActive();
			const openPanel = isWatchPage ? getActiveDockablePanel() : null;
			const foundPanel = windowMode ? openPanel : null;
			const panelChanged = foundPanel !== activePanel;

			if (activePanel && panelChanged)
				activePanel.classList.remove('ytfw-panel', 'ytfw-has-search');

			const wasDocked = root.classList.contains('ytfw-docked');
			const shouldDock = Boolean(foundPanel);

			if (foundPanel) {
				hookRealScrollers(foundPanel);
				untrapAncestors(foundPanel);
				foundPanel.classList.add('ytfw-panel');
				replaceCloseIcon(foundPanel);
				syncDockLayoutClasses(foundPanel);
				tagSearchInputs(foundPanel);
				panelHasTaggedInput = Boolean(foundPanel.querySelector('[data-ytfw-dup-checked="1"]'));
			} else {
				panelHasTaggedInput = false;
				clearAncestors();
			}

			activePanel = foundPanel;
			root.classList.toggle('ytfw-docked', shouldDock);
			setRootVar('--ytfw-side-width', shouldDock ? 'var(--ytfw-panel-width)' : '0px');

			if (foundPanel && (!wasDocked || panelChanged)) {
				updatePanelWidthVar();
				requestAnimationFrame(() => {
					if (activePanel !== foundPanel) return;
					replaceCloseIcon(foundPanel);
					syncDockLayoutClasses(foundPanel);
					tagSearchInputs(foundPanel);
					panelHasTaggedInput = Boolean(foundPanel.querySelector('[data-ytfw-dup-checked="1"]'));
					nudgePanelRender(foundPanel);
				});
			}

			if (!controlBtn?.isConnected) {
				controlBtn = document.querySelector<HTMLButtonElement>(
					'#movie_player .ytfw-transcript-btn'
				);
			}
			if (controlBtn) {
				const pressed = String(Boolean(openPanel && isShowingTranscript(openPanel)));
				if (controlBtn.getAttribute('aria-pressed') !== pressed) {
					controlBtn.setAttribute('aria-pressed', pressed);
				}
			}

			if (shouldDock !== wasDocked) schedulePlayerResize(30);
		} catch (err) {
			console.error('[ytfw] syncDockState error:', err);
		}
	}

	function queueSync(): void {
		if (syncQueued) return;
		syncQueued = true;
		requestAnimationFrame(() => {
			syncQueued = false;
			injectControlButton();
			syncDockState();
		});
	}

	function schedulePostOpenSync(delays: readonly number[] = [120, 450, 1000]): void {
		for (const t of postOpenTimers) clearTimeout(t);
		postOpenTimers = delays.map((ms) => setTimeout(queueSync, ms));
	}

	// --- 5. Transcript Open / Switch / Close ---
	function isTranscriptButtonEl(btn: HTMLButtonElement | null): boolean {
		if (!btn) return false;
		if (
			btn.closest('ytd-video-description-transcript-section-renderer') ||
			getTargetId(btn).includes('transcript')
		) {
			return true;
		}
		if (btn.closest('ytd-watch-metadata, #description')) {
			const label = getLabel(btn);
			return label.includes('show transcript') || label === 'transcript';
		}
		return false;
	}

	function isNativeTranscriptButton(el: EventTarget | null): boolean {
		return el instanceof Element && isTranscriptButtonEl(el.closest('button'));
	}

	function findNativeTranscriptButton(): HTMLButtonElement | null {
		const direct = document.querySelector<HTMLButtonElement>(
			'ytd-video-description-transcript-section-renderer button, ytd-watch-metadata button[target-id*="transcript" i], ytd-watch-metadata button[data-target-id*="transcript" i]'
		);
		if (direct) return direct;
		for (const btn of document.querySelectorAll<HTMLButtonElement>(
			'ytd-watch-metadata button, #description button'
		)) {
			if (isTranscriptButtonEl(btn)) return btn;
		}
		return null;
	}

	function closePanel(panel: HTMLElement | null, guardAndSync = true): void {
		if (!panel) return;
		if (guardAndSync && isWindowPlayerActive()) scrollGuard.arm(700);
		const closeBtn = panel.querySelector<HTMLElement>(CLOSE_BTN_SEL);
		if (closeBtn) closeBtn.click();
		else panel.setAttribute('visibility', HIDDEN_VIS);
		if (guardAndSync) queueSync();
	}

	function switchToTranscriptTab(panel: HTMLElement, tab: HTMLElement, guardScroll = true): void {
		if (guardScroll && isWindowPlayerActive()) scrollGuard.arm(1200);
		tab.click();
		queueSync();
		requestAnimationFrame(() => nudgePanelRender(panel));
		schedulePostOpenSync([120, 450, 900]);
	}

	function openExistingTranscriptPanel(currentOpenPanel: HTMLElement | null = null): boolean {
		const existing = (getPanelsRoot() || document).querySelector<HTMLElement>(
			`${PANEL_SEL}[target-id*="transcript" i], ${PANEL_SEL}[data-target-id*="transcript" i]`
		);
		if (
			!existing ||
			existing.hidden ||
			existing === currentOpenPanel ||
			!existing.querySelector(TRANSCRIPT_SEL)
		) {
			return false;
		}
		if (isWindowPlayerActive()) scrollGuard.arm(1200, !scrollGuard.isActive());
		if (currentOpenPanel) closePanel(currentOpenPanel, false);
		existing.setAttribute('visibility', EXPANDED_VIS);
		syncDockState();
		schedulePostOpenSync([120, 450]);
		return true;
	}

	function triggerNativeTranscriptLoad(
		onFail?: () => void,
		currentOpenPanel: HTMLElement | null = null
	): boolean {
		clearTimeout(expandDescTimer);
		const clickNative = (btn: HTMLButtonElement, lockScroll: boolean): void => {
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

		const expandDesc = document.querySelector<HTMLElement>('#description-inline-expander #expand');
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

	function toggleTranscript(): void {
		clearTimeout(expandDescTimer);
		const openPanel = getActiveDockablePanel();
		if (openPanel) {
			if (isShowingTranscript(openPanel)) {
				closePanel(openPanel);
				return;
			}

			// Panel is open on Chapters: switch to Transcript instead of closing
			const transcriptTab = findTranscriptTab(openPanel);
			if (transcriptTab) {
				switchToTranscriptTab(openPanel, transcriptTab);
				return;
			}

			// Separate legacy Chapters panel: open native Transcript; fall back to closing if none exists
			const closeChapters = (): void => {
				if (getActiveDockablePanel() === openPanel) closePanel(openPanel);
			};
			if (triggerNativeTranscriptLoad(closeChapters, openPanel)) return;
			closeChapters();
			return;
		}

		triggerNativeTranscriptLoad();
	}

	// --- 6. Player Control Button (Trusted Types Safe) ---
	function injectControlButton(): void {
		try {
			if (!isWatchPage || (controlBtn && controlBtn.isConnected)) return;
			const player = document.querySelector('#movie_player');
			if (!player) return;

			const existing = player.querySelector<HTMLButtonElement>('.ytfw-transcript-btn');
			if (existing) {
				controlBtn = existing;
				return;
			}

			const anchor = player.querySelector('.ytp-subtitles-button, .ytp-settings-button');
			const container =
				anchor?.parentElement ||
				player.querySelector('.ytp-right-controls-left, .ytp-right-controls');
			if (!container) return;

			const svg = createSvgIcon(
				22,
				'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm0 2v12h16V6H4zm2 2h12v2H6V8zm0 4h12v2H6v-2zm0 4h8v2H6v-2z'
			);

			const btn = document.createElement('button');
			btn.type = 'button';
			btn.className = 'ytp-button ytfw-transcript-btn';
			btn.title = 'Toggle Transcript';
			btn.setAttribute('aria-label', 'Toggle Transcript');
			btn.appendChild(svg);
			btn.addEventListener('click', toggleTranscript);

			if (anchor && anchor.parentElement === container) container.insertBefore(btn, anchor);
			else container.prepend(btn);
			controlBtn = btn;
		} catch (err) {
			console.error('[ytfw] injectControlButton error:', err);
		}
	}

	// --- 7. Event Listeners & Scoped Observer ---
	function handleToggleKey(e: KeyboardEvent): void {
		if (e.code !== CONFIG.toggleCode || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
		if (!isWatchPage || isEditableTarget(e.composedPath?.()[0] || e.target)) return;
		e.preventDefault();
		e.stopPropagation();
		if (e.type === 'keydown' && !e.repeat) toggleWindowPlayer();
	}

	window.addEventListener('keydown', handleToggleKey, true);
	window.addEventListener('keyup', handleToggleKey, true);

	window.addEventListener(
		'scroll',
		() => {
			if (scrollGuard.interceptWindowScroll()) return;
			updateViewingVideoClass();
		},
		{ passive: true }
	);

	const cancelScrollGuardOutsidePanel = (e: Event): void => {
		if (!scrollGuard.isActive()) return;
		if (e instanceof WheelEvent && e.deltaMode === 0 && Math.abs(e.deltaY) < 4) return;
		if (!activePanel || !(e.target instanceof Node) || !activePanel.contains(e.target)) {
			scrollGuard.cancel();
		}
	};
	window.addEventListener('wheel', cancelScrollGuardOutsidePanel, { passive: true, capture: true });
	window.addEventListener('touchstart', cancelScrollGuardOutsidePanel, {
		passive: true,
		capture: true
	});
	window.addEventListener(
		'keydown',
		(e) => {
			if (
				scrollGuard.isActive() &&
				SCROLL_KEYS.has(e.key) &&
				!isEditableTarget(e.composedPath?.()[0] || e.target)
			) {
				scrollGuard.cancel();
			}
		},
		{ passive: true, capture: true }
	);

	let resizeUntrapRaf = 0;
	window.addEventListener('resize', () => {
		if (isDispatchingResize) return;
		updateViewingVideoClass();
		updatePanelWidthVar();
		if (activePanel && !resizeUntrapRaf) {
			resizeUntrapRaf = requestAnimationFrame(() => {
				resizeUntrapRaf = 0;
				if (activePanel) untrapAncestors(activePanel, true);
			});
		}
	});

	document.addEventListener(
		'click',
		(e) => {
			if (!(e.target instanceof Element) || !isWindowPlayerActive() || !e.isTrusted) return;

			if (activePanel?.contains(e.target)) {
				if (e.target.closest(CLOSE_BTN_SEL)) scrollGuard.arm(700);
				else if (e.target.closest(PANEL_TAB_SEL)) {
					scrollGuard.arm(1200);
					schedulePostOpenSync([120, 450, 900]);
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

			if (e.target.closest('.ytp-chapter-container')) {
				scrollGuard.arm(activePanel ? 600 : 1200);
				schedulePostOpenSync([120, 400]);
			}
		},
		true
	);

	function clearAsyncNavTimers(): void {
		clearTimeout(navFinishTimer);
		clearTimeout(popstateTimer);
		clearTimeout(expandDescTimer);
		for (const t of postOpenTimers) clearTimeout(t);
		postOpenTimers = [];
	}

	function onNavigateStart(e: Event): void {
		scrollGuard.cancel();
		clearAsyncNavTimers();

		const detail: unknown = 'detail' in e ? (e as CustomEvent<unknown>).detail : null;
		const targetUrl = extractTargetUrlFromNavDetail(detail, location.origin);
		if (!targetUrl) return;
		const targetRoute = parseWatchRoute(targetUrl.pathname, targetUrl.search);

		if (targetRoute.isWatch && userEnabled) {
			if (!isWatchPage || (targetRoute.videoId && targetRoute.videoId !== activeVideoId)) {
				activateWithCurtain(CONFIG.curtainNavMs);
			} else {
				clearWideCookie();
			}
		} else {
			endCurtain();
		}
	}

	function onNavigateFinish(): void {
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

		const vidEl = document.querySelector<HTMLVideoElement>('#movie_player video.html5-main-video');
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

	window.addEventListener('yt-navigate-start', onNavigateStart);
	window.addEventListener('yt-navigate-finish', onNavigateFinish);
	window.addEventListener('yt-navigate-error', () => {
		endCurtain();
		syncWindowPlayerState();
		syncDockState();
	});
	window.addEventListener('popstate', () => {
		clearTimeout(popstateTimer);
		popstateTimer = setTimeout(onNavigateFinish, 350);
	});

	// Returns 0 = ignore, 1 = dock sync, 2 = window-state + dock sync
	function classifyMutations(mutations: MutationRecord[]): number {
		if (!isWatchPage) return 0;
		const needsButton = !controlBtn || !controlBtn.isConnected;
		const panels = getPanelsRoot();
		let result = 0;

		for (const m of mutations) {
			const target = m.target;
			if (!(target instanceof Element)) continue;

			if (m.type === 'attributes' && m.attributeName === 'player-unavailable') {
				return 2;
			}

			if (result) continue;

			if (panels && (target === panels || panels.contains(target))) {
				if (m.type === 'attributes') {
					if (
						target.tagName === PANEL_TAG ||
						m.attributeName === 'aria-selected' ||
						m.attributeName === 'aria-pressed' ||
						m.attributeName === 'selected'
					) {
						result = 1;
					}
				} else if (
					target === panels ||
					target.tagName === PANEL_TAG ||
					(target.id === 'content' && target.parentElement?.tagName === PANEL_TAG) ||
					target.closest('#header, #subheader, ytd-transcript-search-box-renderer')
				) {
					result = 1;
				} else if (activePanel && !panelHasTaggedInput && activePanel.contains(target)) {
					for (const n of m.addedNodes) {
						if (
							n instanceof Element &&
							(n.tagName === 'INPUT' ||
								n.tagName === 'TEXTAREA' ||
								n.getElementsByTagName('input').length > 0 ||
								n.getElementsByTagName('textarea').length > 0)
						) {
							result = 1;
							break;
						}
					}
				}
				continue;
			}

			if (m.type === 'childList') {
				if (
					!panels &&
					(/^(secondary|secondary-inner)$/.test(target.id) ||
						/^YTD-WATCH-(FLEXY|GRID)$/.test(target.tagName))
				) {
					result = 1;
				} else if (
					needsButton &&
					(target.id === 'movie_player' ||
						target.id === 'player-container' ||
						target.closest('#movie_player'))
				) {
					result = 1;
				}
			}
		}
		return result;
	}

	// --- 8. Boot Once DOM Is Ready ---
	function boot(): void {
		initResizer({
			getWidth: () => savedWidth,
			setWidth: (w) => {
				savedWidth = w;
				setRootVar('--ytfw-panel-width', `${savedWidth}px`);
			},
			clampWidth: (w) => clampWidth(w),
			saveWidth,
			onResize: schedulePlayerResize
		});
		updatePanelWidthVar();
		syncWindowPlayerState();
		if (root.classList.contains('ytfw-curtain')) armCurtainTimer(CONFIG.curtainBootMs);

		const observer = new MutationObserver((mutations) => {
			const level = classifyMutations(mutations);
			if (level === 2) syncWindowPlayerState();
			if (level) queueSync();
		});
		observer.observe(document.querySelector('ytd-page-manager') || document.body || root, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: [
				'visibility',
				'hidden',
				'target-id',
				'data-target-id',
				'aria-selected',
				'aria-pressed',
				'selected',
				'player-unavailable'
			]
		});

		queueSync();
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', boot, { once: true });
	} else {
		boot();
	}
}

if (!window.__ytfwLoaded) {
	window.__ytfwLoaded = true;
	onDocumentElementReady(main);
}
