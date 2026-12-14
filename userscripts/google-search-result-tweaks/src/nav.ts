import { setElementTextLabel, stripAttributes } from '../../shared/dom.ts';
import { buildFallbackWebHref, isAllParams, isWebParams, parseSearchParams } from './url-format.ts';

const STRIP_TAB_ATTRS = [
	'id',
	'jsaction',
	'jsname',
	'jscontroller',
	'jsdata',
	'data-hveid',
	'data-ved'
] as const;

let cachedNavList: Element | null = null;

export function getCachedNavList(): Element | null {
	return cachedNavList;
}

function isMoreItem(item: Element): boolean {
	return Boolean(item.querySelector('[aria-controls], g-popup, g-menu'));
}

function isSelectedItem(item: Element): boolean {
	return Boolean(item.querySelector('[aria-current="page"], [selected]:not([selected="false"])'));
}

function getNavList(): Element | null {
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

function findMoreMenuEntry(moreItem: Element, link: Element): Element {
	const legacy = link.closest('g-menu-item');
	if (legacy) return legacy;
	const dropdownList = moreItem.querySelector('[role="list"]');
	if (dropdownList) {
		let node: Element | null = link;
		while (node && node.parentElement !== dropdownList) {
			node = node.parentElement;
		}
		if (node) return node;
	}
	return link.closest('[role="listitem"]') || link;
}

function findTemplateTab(items: Element[]): Element | null {
	for (const item of items) {
		if (isMoreItem(item) || isSelectedItem(item)) continue;
		const a = item.querySelector(':scope > a[href]');
		if (!a) continue;
		const params = parseSearchParams(a.getAttribute('href'), location.origin);
		if (params && params.get('udm') === '50') continue; // Skip AI Mode tab
		return item;
	}
	for (const item of items) {
		if (isMoreItem(item) || isSelectedItem(item)) continue;
		if (item.querySelector('a[href]')) return item;
	}
	return null;
}

function createPinnedWebTab(templateItem: Element, href: string, label: string): Element | null {
	const clone = templateItem.cloneNode(true);
	if (!(clone instanceof Element)) return null;

	stripAttributes(clone, STRIP_TAB_ATTRS);
	clone.setAttribute('data-gst-web-tab', '1');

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

	setElementTextLabel(a, label);

	return clone;
}

export function pinWebTab(): void {
	const list = getNavList();
	if (!list) return;

	const items = [...list.children];
	if (items.length === 0) return;

	const currentParams = new URLSearchParams(location.search);
	const onAllPage = isAllParams(currentParams);
	const onWebPage = isWebParams(currentParams);

	// Locale-agnostic "All" tab detection (resilient to AI Mode before All).
	let allTab: Element | null = null;
	for (const item of items) {
		if (isMoreItem(item)) continue;
		if (onAllPage && isSelectedItem(item)) {
			allTab = item;
			break;
		}
		const a = item.querySelector('a[href]');
		if (a && isAllParams(parseSearchParams(a.getAttribute('href'), location.origin))) {
			allTab = item;
			break;
		}
	}
	if (!allTab) {
		for (const item of items) {
			if (isMoreItem(item)) continue;
			const a = item.querySelector('a[href]');
			const params = a ? parseSearchParams(a.getAttribute('href'), location.origin) : null;
			if (params && params.get('udm') === '50') continue;
			allTab = item;
			break;
		}
	}
	if (!allTab) return;

	const moreItem = items.find(isMoreItem) || null;
	let moreWebLink: Element | null = null;
	if (moreItem) {
		for (const a of moreItem.querySelectorAll('a[href]')) {
			if (isWebParams(parseSearchParams(a.getAttribute('href'), location.origin))) {
				moreWebLink = a;
				break;
			}
		}
	}

	// 1. Prefer an existing native top-level Web tab; otherwise reuse our cloned tab.
	const clonedWebTab = list.querySelector(':scope > [data-gst-web-tab="1"]');
	let nativeWebTab: Element | null = null;
	for (const item of items) {
		if (item === allTab || item === clonedWebTab || isMoreItem(item)) continue;
		if (onWebPage && isSelectedItem(item)) {
			nativeWebTab = item;
			break;
		}
		const a = item.querySelector('a[href]');
		if (a && isWebParams(parseSearchParams(a.getAttribute('href'), location.origin))) {
			nativeWebTab = item;
			break;
		}
	}

	const webTab = nativeWebTab || clonedWebTab;
	if (nativeWebTab && clonedWebTab) {
		clonedWebTab.remove();
	}

	if (webTab) {
		if (!webTab.getAttribute('data-gst-web-tab')) {
			webTab.setAttribute('data-gst-web-tab', 'native');
		}
		if (
			webTab === clonedWebTab &&
			moreWebLink &&
			clonedWebTab.getAttribute('data-gst-web-source') !== 'more'
		) {
			const a = clonedWebTab.querySelector('a');
			const moreHref = moreWebLink.getAttribute('href');
			const moreLabel = (moreWebLink.textContent ?? '').trim();
			if (a && moreHref) a.setAttribute('href', moreHref);
			if (a && moreLabel) setElementTextLabel(a, moreLabel);
			clonedWebTab.setAttribute('data-gst-web-source', 'more');
		}
		if (allTab.nextElementSibling !== webTab) {
			allTab.after(webTab);
		}
	} else {
		// 2. Clone a sibling nav tab wired to More's Web link (or fallback udm=14 URL).
		const templateTab = findTemplateTab(items);
		if (!templateTab) return;

		const webHref = moreWebLink?.getAttribute('href') || buildFallbackWebHref(location.href);
		const webLabel = (moreWebLink?.textContent ?? '').trim() || 'Web';
		const pinned = createPinnedWebTab(templateTab, webHref, webLabel);
		if (!pinned) return;

		pinned.setAttribute('data-gst-web-source', moreWebLink ? 'more' : 'fallback');
		allTab.after(pinned);
	}

	// Always hide any duplicate Web entry inside More once Web is in the main bar.
	if (moreItem && moreWebLink) {
		const entry = findMoreMenuEntry(moreItem, moreWebLink);
		if (entry.getAttribute('data-gst-hidden-more') !== '1') {
			entry.setAttribute('data-gst-hidden-more', '1');
		}
	}
}
