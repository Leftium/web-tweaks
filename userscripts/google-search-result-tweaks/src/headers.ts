import {
	extractUniqueSiteExtra,
	formatHrefParts,
	isCiteTextUrl,
	resolveTargetUrl,
	simplifyUrlText
} from './url-format.ts';

const HEADER_SELECTOR =
	':is(#search, #botstuff) div:not([data-gst-processed]):has(> span > a > h3):has(> span > a > div cite):not(#rhs *, #tads *, #tadsb *, [data-text-ad] *)';

interface HeaderTask {
	hdr: Element;
	titleSpan: Element;
	mainLink: HTMLAnchorElement;
	urlDiv: Element;
	cite: Element;
	menuRow: Element | null;
	menuWrap: Element | null;
	badges: Element[];
}

function isCiteUrl(cite: Element, targetUrl: URL | null): boolean {
	return isCiteTextUrl(
		cite.textContent ?? '',
		() => {
			const firstSpan = cite.querySelector(':scope > span');
			return Boolean(firstSpan && (firstSpan.textContent ?? '').includes('›'));
		},
		targetUrl
	);
}

function findFirstNonEmptyTextNode(root: Node): Text | null {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	let node: Node | null;
	while ((node = walker.nextNode())) {
		if ((node.nodeValue ?? '').trim()) return node as Text;
	}
	return null;
}

function simplifyUrlCite(cite: Element): void {
	const textNode = findFirstNonEmptyTextNode(cite);
	if (!textNode) return;
	const hasSpan = Boolean(cite.querySelector(':scope > span'));
	textNode.nodeValue = simplifyUrlText(textNode.nodeValue ?? '', hasSpan);
}

function enhanceForumMetaRow(
	cite: Element,
	textCol: Element | null,
	siteDiv: Element | null,
	targetUrl: URL | null
): void {
	if (!textCol || !siteDiv) return;
	const siteSpan = siteDiv.querySelector(':scope > span');
	if (!siteSpan) return;

	const hasCiteText = Boolean((cite.textContent ?? '').trim());
	let extraEl = textCol.querySelector(':scope > .gst-site-extra');

	if (targetUrl) {
		const originalSiteName = (siteSpan.textContent ?? '').trim();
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

	const hasSiteText = Boolean((siteSpan.textContent ?? '').trim());
	siteDiv.classList.toggle('gst-has-sep', hasSiteText && (Boolean(extraEl) || hasCiteText));
	if (extraEl) {
		extraEl.classList.toggle('gst-has-sep', hasCiteText);
	}
}

function findVisibleBadges(menuRow: Element | null): Element[] {
	if (!menuRow) return [];
	const ghostCite = menuRow.querySelector('cite');
	const parent = ghostCite?.parentElement;
	if (!parent || parent.children.length < 2) return [];

	const badges: Element[] = [];
	for (const child of parent.children) {
		if (child === ghostCite) continue;
		if (!child.textContent || !child.textContent.trim()) continue;
		if (getComputedStyle(child).visibility === 'visible') {
			badges.push(child);
		}
	}
	return badges;
}

function collectHeaderTask(hdr: Element): HeaderTask | null {
	if (hdr.getAttribute('data-gst-processed') === '1') return null;

	const titleSpan = hdr.querySelector(':scope > span:has(> a > h3)');
	const mainLink = titleSpan?.querySelector<HTMLAnchorElement>(':scope > a:has(> h3)');
	const urlDiv = mainLink?.querySelector(':scope > div:has(cite)');
	const cite = urlDiv?.querySelector('cite');
	if (!titleSpan || !mainLink || !urlDiv || !cite) return null;

	const menuRow = hdr.querySelector(':scope > div:has([role="button"])');
	const menuWrap = menuRow?.querySelector(':scope > div:has([role="button"])') || null;
	const badges = findVisibleBadges(menuRow);

	return { hdr, titleSpan, mainLink, urlDiv, cite, menuRow, menuWrap, badges };
}

function applyHeaderTask(task: HeaderTask): void {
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
		textCol?.parentElement && urlDiv.contains(textCol.parentElement) ? textCol.parentElement : null;
	const faviconWrap = innerRow?.querySelector(':scope > span[aria-hidden="true"]') || null;
	const siteDiv = textCol
		? [...textCol.children].find((el) => el !== citeDiv && !el.querySelector('cite')) || null
		: null;

	if (innerRow) innerRow.classList.add('gst-url-inner');
	if (faviconWrap) faviconWrap.classList.add('gst-favicon');
	if (textCol) textCol.classList.add('gst-text-col');
	if (citeDiv) citeDiv.classList.add('gst-cite-wrap');
	if (siteDiv) siteDiv.classList.add('gst-site-wrap');

	const targetUrl = resolveTargetUrl(mainLink.href, location.origin);
	if (isCiteUrl(cite, targetUrl)) {
		simplifyUrlCite(cite);
		hdr.setAttribute('data-gst-kind', 'url');
	} else {
		enhanceForumMetaRow(cite, textCol, siteDiv, targetUrl);
		hdr.setAttribute('data-gst-kind', 'meta');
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
		menuRow.setAttribute('data-gst-ghost', '1');
	}

	hdr.setAttribute('data-gst-processed', '1');
}

export function processAllHeaders(): void {
	const headers = document.querySelectorAll(HEADER_SELECTOR);
	if (headers.length === 0) return;

	// Batch reads (including getComputedStyle for inline badges) before writes to avoid layout thrashing.
	const tasks: HeaderTask[] = [];
	for (const hdr of headers) {
		const task = collectHeaderTask(hdr);
		if (task) tasks.push(task);
	}
	for (const task of tasks) {
		applyHeaderTask(task);
	}
}
