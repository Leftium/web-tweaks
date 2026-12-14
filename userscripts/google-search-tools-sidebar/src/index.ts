import { injectStyle, onDocumentElementReady } from '../../shared/dom.ts';
import { parsePageState } from './filters.ts';
import {
	ACTIVE_CLASS,
	applyRootState,
	attachClickHandler,
	classifyGroup,
	clearPendingState,
	DESKTOP_MEDIA,
	enhanceCustomRangeLabel,
	enhanceGroupActiveStates,
	enhanceLicenseLabels,
	enhanceResultStats,
	FILTERED_CLASS,
	IMAGES_CLASS,
	injectExtraTimePresets,
	NEWS_CLASS,
	READY_CLASS,
	syncSidebarTop
} from './sidebar.ts';
import styles from './styles.css?raw';

declare global {
	interface Window {
		__gsbRun?: () => void;
	}
}

const STYLE_ID = 'gsb-style';

let hdtbObserver: MutationObserver | null = null;
let docObserver: MutationObserver | null = null;
let observedHdtb: HTMLElement | null = null;
let rafPending = false;
let fallbackTimer = 0;

function getPageState() {
	return parsePageState(window.location.search);
}

function scheduleEnhance(): void {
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
function watchHdtb(hdtb: HTMLElement): void {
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
 * Enhance `#hdtb` once its filter lists exist and reveal it cleanly in one pass.
 * Returns `true` when `#hdtb` filters are present and ready.
 */
function enhanceSidebar(): boolean {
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

/**
 * Wait for `#hdtb` filter links to arrive during initial HTML streaming,
 * running `enhanceSidebar()` synchronously on the very mutation that adds them.
 */
function startDocumentObserver(): void {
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
function scheduleFallbackCheck(): void {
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

function attachLifecycleListeners(alreadyReady: boolean): void {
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

	const onWindowLoad = (): void => {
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

let bootPending = false;

function run(): void {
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
	injectStyle(STYLE_ID, styles);
	const ready = enhanceSidebar();
	if (!ready) {
		startDocumentObserver();
	}
	attachLifecycleListeners(ready);
}

// Idempotent re-entry hook (also keeps future bookmarklet re-runs safe).
if (typeof window.__gsbRun === 'function') {
	window.__gsbRun();
} else {
	window.__gsbRun = run;
	run();
}
