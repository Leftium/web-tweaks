import { injectStyle, onDocumentElementReady } from '../../shared/dom.ts';
import { processAllHeaders } from './headers.ts';
import { getCachedNavList, pinWebTab } from './nav.ts';
import styles from './styles.css?raw';

declare global {
	interface Window {
		__gstRun?: () => void;
	}
}

const STYLE_ID = 'gst-style';
const ROOT_CLASS = 'gst-js';

const SYNC_NAV = 1;
const SYNC_HEADERS = 2;
const SYNC_ALL = SYNC_NAV | SYNC_HEADERS;

function sync(mask = SYNC_ALL): void {
	if (mask & SYNC_NAV) pinWebTab();
	if (mask & SYNC_HEADERS) processAllHeaders();
}

let syncRaf = 0;
let pendingMask = 0;

function scheduleSync(mask: number): void {
	pendingMask |= mask;
	if (syncRaf) return;
	syncRaf = requestAnimationFrame(() => {
		const maskToRun = pendingMask;
		pendingMask = 0;
		syncRaf = 0;
		sync(maskToRun);
	});
}

function classifyAddedElement(el: Element): number {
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
	const cachedNavList = getCachedNavList();
	if (cachedNavList && cachedNavList.isConnected) {
		if (cachedNavList.contains(el)) mask |= SYNC_NAV;
	} else if (el.getAttribute('role') === 'list' || el.querySelector('[role="list"]')) {
		mask |= SYNC_NAV;
	}
	return mask;
}

function classifyMutations(mutations: MutationRecord[]): number {
	let mask = 0;
	for (const m of mutations) {
		for (const node of m.addedNodes) {
			if (node.nodeType !== Node.ELEMENT_NODE) continue;
			mask |= classifyAddedElement(node as Element);
			if (mask === SYNC_ALL) return SYNC_ALL;
		}
	}
	return mask;
}

let observer: MutationObserver | null = null;

function startObserver(): void {
	if (observer) return;
	const target = document.getElementById('cnt') || document.body;
	if (!target) return;

	observer = new MutationObserver((mutations) => {
		const mask = classifyMutations(mutations);
		if (mask) scheduleSync(mask);
	});
	observer.observe(target, { childList: true, subtree: true });
}

let bootPending = false;

function ensureHeadStyles(): boolean {
	if (document.documentElement) {
		document.documentElement.classList.add(ROOT_CLASS);
		injectStyle(STYLE_ID, styles);
		return true;
	}
	if (!bootPending) {
		bootPending = true;
		onDocumentElementReady(() => {
			bootPending = false;
			document.documentElement.classList.add(ROOT_CLASS);
			injectStyle(STYLE_ID, styles);
		});
	}
	return false;
}

function run(): void {
	ensureHeadStyles();
	sync(SYNC_ALL);
	startObserver();
}

// Idempotent re-entry hook (also keeps future bookmarklet re-runs safe).
if (typeof window.__gstRun === 'function') {
	window.__gstRun();
} else {
	window.__gstRun = run;

	// Inject CSS immediately at document-start for zero FOUC.
	ensureHeadStyles();

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', run, { once: true });
	} else {
		run();
	}
}
