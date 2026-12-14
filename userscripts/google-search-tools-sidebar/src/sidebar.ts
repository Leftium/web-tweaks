import { setElementTextLabel, stripAttributes } from '../../shared/dom.ts';
import {
	buildTimeHref,
	classifyFilterLinks,
	EXTRA_TIME_PRESETS,
	formatCustomRangeFallback,
	formatResultStatsText,
	getPreAiPreset,
	isPreAiActive,
	LICENSE_LABELS,
	parseFilterLinkHref,
	type GroupClassification,
	type GroupKind,
	type LinkFilterParams,
	type PageState
} from './filters.ts';

export const ROOT_CLASS = 'gsb-js';
export const ACTIVE_CLASS = 'gsb-active';
export const READY_CLASS = 'gsb-ready';
export const IMAGES_CLASS = 'gsb-images';
export const NEWS_CLASS = 'gsb-news';
export const FILTERED_CLASS = 'gsb-filtered';
export const NAVIGATING_CLASS = 'gsb-navigating';

const STRIP_GOOGLE_ATTRS = [
	'jsaction',
	'jsname',
	'jscontroller',
	'jsdata',
	'data-ved',
	'id'
] as const;

export const DESKTOP_MEDIA = window.matchMedia('(width >= 1100px)');

/**
 * Apply Frame-0 classes on `<html>` before first paint so Google's grid and
 * `#center_col` lock into their sidebar-shifted positions immediately.
 */
export function applyRootState(state: PageState): void {
	const root = document.documentElement;
	if (!root) return;
	root.classList.add(ROOT_CLASS);
	root.classList.toggle(ACTIVE_CLASS, state.isEligible);
	root.classList.toggle(IMAGES_CLASS, state.isEligible && state.isImages);
	root.classList.toggle(NEWS_CLASS, state.isEligible && state.isNews);
	root.classList.toggle(FILTERED_CLASS, state.isEligible && state.hasActiveFilter);
}

function getListItems(innerList: Element): Element[] {
	return Array.from(innerList.children).filter((el) => el.getAttribute('role') === 'listitem');
}

function getLinkFilterParams(link: HTMLAnchorElement, state: PageState): LinkFilterParams | null {
	return parseFilterLinkHref(
		link.getAttribute('href') ?? '',
		window.location.origin,
		state,
		link.hasAttribute('data-gsb-reset-href')
	);
}

export function classifyGroup(groupEl: Element, state: PageState): GroupClassification {
	const innerList = groupEl.querySelector('[role="list"]');
	if (!innerList) {
		const hasAction = Boolean(groupEl.querySelector('a, [role="link"]'));
		const hasStats = Boolean(groupEl.querySelector('#result-stats'));
		if (!hasAction && hasStats) return { kind: 'stats', order: 100 };
		if (hasAction) return { kind: 'actions', order: 99 };
		return { kind: 'empty', order: 99 };
	}

	const links = innerList.querySelectorAll<HTMLAnchorElement>('a[href]');
	const parsedLinks: LinkFilterParams[] = [];
	for (const link of links) {
		const parsed = getLinkFilterParams(link, state);
		if (parsed) parsedLinks.push(parsed);
	}
	return classifyFilterLinks(parsedLinks, state);
}

interface PresetItemOptions {
	code: string;
	label: string;
	href: string;
	isActive: boolean;
	title?: string;
}

/**
 * Inject `Past 3 months` (`qdr:m3`), `Past 6 months` (`qdr:m6`), and the mode-aware
 * `Pre-AI` cutoff (`cdr:1,cd_max:...`) in chronological order, avoiding duplicates
 * when Google natively renders an active `qdr:m3` or `qdr:m6` item.
 */
export function injectExtraTimePresets(timeGroup: Element, state: PageState): void {
	const innerList = timeGroup.querySelector('[role="list"]');
	if (!innerList) return;

	const items = getListItems(innerList);
	if (items.length < 3) return;

	const activeQdr = state.tbs.get('qdr') ?? '';
	let pastMonthLi: Element | null = null;
	let pastYearLi: Element | null = null;
	let customRangeLi: Element | null = null;
	let activeLi: Element | null = null;
	let templateLi: Element | null = null;
	let templateHref = '';
	const existingByCode = new Map<string, Element>();

	for (const li of items) {
		const injected = li.getAttribute('data-gsb-preset');
		if (injected) {
			existingByCode.set(injected, li);
			continue;
		}
		if (!customRangeLi && li.querySelector(':scope > [role="button"]:not([aria-controls])')) {
			customRangeLi = li;
			continue;
		}
		const a = li.querySelector<HTMLAnchorElement>('a[href]');
		if (!a) continue;
		if (a.getAttribute('aria-current') === 'page') {
			activeLi = li;
			if (activeQdr && li !== items[0]) existingByCode.set(activeQdr, li);
			continue;
		}
		const href = a.getAttribute('href') ?? '';
		const parsed = getLinkFilterParams(a, state);
		const qdr = parsed ? (parsed.tbs.get('qdr') ?? '') : '';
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

	// When `qdr:m` or `qdr:y` is active, Google renders that item as `activeLi` (`href="#"`).
	if (!pastMonthLi && activeQdr === 'm' && activeLi && activeLi !== items[0]) {
		pastMonthLi = activeLi;
	}
	if (!pastYearLi && activeQdr === 'y' && activeLi && activeLi !== items[0]) {
		pastYearLi = activeLi;
	}
	if (!pastMonthLi && !pastYearLi) return;

	const baseTemplateLi = templateLi;

	const createPresetItem = ({
		code,
		label,
		href,
		isActive,
		title
	}: PresetItemOptions): Element | null => {
		const clone = baseTemplateLi.cloneNode(true);
		if (!(clone instanceof Element)) return null;
		stripAttributes(clone, STRIP_GOOGLE_ATTRS);
		clone.setAttribute('data-gsb-preset', code);

		const link = clone.querySelector('a');
		if (!link) return null;
		link.setAttribute('href', href);
		if (isActive) {
			link.setAttribute('aria-current', 'page');
		} else {
			link.removeAttribute('aria-current');
		}
		link.removeAttribute('data-gsb-reset-href');
		link.removeAttribute('data-gsb-direct-nav');
		link.removeAttribute('data-gsb-pending');
		link.removeAttribute('data-gsb-demoted');
		if (title) {
			link.setAttribute('title', title);
		} else {
			link.removeAttribute('title');
		}
		setElementTextLabel(link, label);
		return clone;
	};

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
			if (pastMonthLi && activeLi === pastMonthLi.nextElementSibling) {
				cursor = activeLi;
			}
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

	// Inject the mode-aware Pre-AI custom range cutoff after `Past year`.
	const preAi = getPreAiPreset(state);
	const preAiActive = isPreAiActive(state);
	if (!existingByCode.get(preAi.code)) {
		const preAiHref = buildTimeHref(
			templateHref,
			['cdr:1', `cd_max:${preAi.cdMax}`],
			window.location.origin
		);
		if (preAiHref) {
			const clone = createPresetItem({
				code: preAi.code,
				label: preAi.label,
				href: preAiHref,
				isActive: preAiActive,
				title: preAi.title
			});
			if (clone) {
				if (pastYearLi && pastYearLi.parentElement === innerList) {
					pastYearLi.after(clone);
				} else if (customRangeLi && customRangeLi.parentElement === innerList) {
					innerList.insertBefore(clone, customRangeLi);
				} else if (cursor && cursor.parentElement === innerList) {
					cursor.after(clone);
				} else {
					innerList.append(clone);
				}
			}
		}
	}

	// On modes without a native Custom Range or synthetic `qdr` option (e.g. Images),
	// Google can leave `Any time` marked active (`href="#"`) even when a time filter
	// is active; restore its reset URL so `Any time` and toggle-off work reliably.
	if (state.tbs.get('cdr') === '1' || activeQdr) {
		const defaultLink = items[0].querySelector('a');
		const rawDefaultHref = defaultLink ? (defaultLink.getAttribute('href') ?? '') : '';
		if (
			defaultLink &&
			(defaultLink.getAttribute('aria-current') === 'page' ||
				!rawDefaultHref ||
				rawDefaultHref === '#')
		) {
			const clearTimeHref = buildTimeHref(templateHref, [], window.location.origin);
			if (clearTimeHref) {
				defaultLink.removeAttribute('aria-current');
				defaultLink.setAttribute('href', clearTimeHref);
				defaultLink.setAttribute('data-gsb-direct-nav', '1');
			}
		}
	}
}

/**
 * Display the active custom date range (`cdr:1`) directly on the "Custom range..."
 * button while keeping `<g-dialog>` clickable to edit.
 */
export function enhanceCustomRangeLabel(timeGroup: Element, state: PageState): void {
	const innerList = timeGroup.querySelector('[role="list"]');
	if (!innerList) return;
	const customBtn = innerList.querySelector<HTMLElement>(
		'[role="listitem"] > [role="button"]:not([aria-controls])'
	);
	if (!customBtn) return;

	const isCustomActive = state.tbs.get('cdr') === '1' && !isPreAiActive(state);
	if (!isCustomActive && !customBtn.hasAttribute('data-gsb-custom-active')) {
		return;
	}

	// Locate the label <span> outside <g-dialog> so we never disturb the modal.
	const labelSpans = Array.from(customBtn.querySelectorAll('span')).filter(
		(span) => !span.closest('g-dialog') && span.textContent?.trim()
	);
	const labelSpan = labelSpans.find((span) => span.children.length === 0) || labelSpans[0] || null;

	if (!isCustomActive) {
		customBtn.removeAttribute('data-gsb-custom-active');
		const origLabel = labelSpan?.getAttribute('data-gsb-orig-label');
		if (labelSpan && origLabel && labelSpan.textContent !== origLabel) {
			labelSpan.textContent = origLabel;
		}
		if (origLabel) customBtn.removeAttribute('title');
		return;
	}

	const trigger = timeGroup.querySelector('[role="button"][aria-controls]');
	let rangeText = trigger ? (trigger.textContent?.trim() ?? '') : '';
	if (!rangeText) {
		rangeText = formatCustomRangeFallback(state.tbs);
	}
	if (!rangeText) return;

	if (labelSpan) {
		if (!labelSpan.getAttribute('data-gsb-orig-label')) {
			labelSpan.setAttribute('data-gsb-orig-label', labelSpan.textContent?.trim() ?? '');
		}
		if (labelSpan.textContent !== rangeText) {
			labelSpan.textContent = rangeText;
		}
	}

	if (customBtn.getAttribute('data-gsb-custom-active') !== '1') {
		customBtn.setAttribute('data-gsb-custom-active', '1');
	}
	const customTitle = `Custom range: ${rangeText} (click to edit)`;
	if (customBtn.getAttribute('title') !== customTitle) {
		customBtn.setAttribute('title', customTitle);
	}
}

/**
 * Shorten verbose Images Usage Rights labels ("Creative Commons licenses",
 * "Commercial & other licenses", "All") so they fit cleanly in the 156px sidebar.
 */
export function enhanceLicenseLabels(rightsGroup: Element, state: PageState): void {
	const innerList = rightsGroup.querySelector('[role="list"]');
	if (!innerList) return;

	const items = getListItems(innerList);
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
			setElementTextLabel(link, label);
		}
	}
}

/**
 * Format `#result-stats` compactly for the narrow sidebar, preserving raw text in `title`.
 */
export function enhanceResultStats(hdtb: HTMLElement): void {
	const statsEl = hdtb.querySelector('#result-stats');
	if (!(statsEl instanceof HTMLElement)) return;

	const rawText = statsEl.textContent ?? '';
	if (!rawText.trim()) return;
	if (statsEl.getAttribute('data-gsb-formatted-stats') === rawText) return;

	const normalizedRaw = rawText.replace(/\s+/g, ' ').trim();
	const walker = document.createTreeWalker(statsEl, NodeFilter.SHOW_TEXT);
	const textNodes: Text[] = [];
	let node: Node | null;
	while ((node = walker.nextNode())) {
		textNodes.push(node as Text);
	}

	let changed = false;
	for (const textNode of textNodes) {
		const orig = textNode.nodeValue ?? '';
		const next = formatResultStatsText(orig);
		if (next !== orig) {
			textNode.nodeValue = next;
			changed = true;
		}
	}

	if (changed) {
		statsEl.setAttribute('title', normalizedRaw);
	}
	statsEl.setAttribute('data-gsb-formatted-stats', statsEl.textContent ?? '');
}

/**
 * Wire click-to-toggle-off on active non-default filters, stamp swatch grid hooks,
 * and apply URL-verified highlighting on active Images color swatches.
 */
export function enhanceGroupActiveStates(
	groupEl: Element,
	kind: GroupKind,
	state: PageState
): void {
	const innerList = groupEl.querySelector('[role="list"]');
	if (!innerList) return;

	const items = getListItems(innerList);
	if (items.length < 2) return;

	const defaultLink = items[0].querySelector('a[href]');
	const rawDefaultHref = defaultLink ? (defaultLink.getAttribute('href') ?? '') : '';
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

	// Images Color swatches: stamp 6-col grid container, highlight from `tbs=isc:<color>`, allow click-to-clear.
	if (kind === 'color') {
		const activeIsc = state.tbs.get('isc') ?? '';
		for (let i = 1; i < items.length; i += 1) {
			const swatchLinks = items[i].querySelectorAll<HTMLAnchorElement>('a[href]');
			if (swatchLinks.length < 6) continue;

			if (items[i].getAttribute('data-gsb-swatch-item') !== '1') {
				items[i].setAttribute('data-gsb-swatch-item', '1');
			}
			let grid: Element | null = swatchLinks[0].parentElement;
			const lastSwatch = swatchLinks[swatchLinks.length - 1];
			while (grid && grid !== items[i] && !grid.contains(lastSwatch)) {
				grid = grid.parentElement;
			}
			if (grid && grid.getAttribute('data-gsb-swatch-grid') !== '1') {
				grid.setAttribute('data-gsb-swatch-grid', '1');
			}

			for (const swatch of swatchLinks) {
				let swatchIsc = swatch.getAttribute('data-gsb-isc') ?? '';
				if (!swatchIsc) {
					const parsed = getLinkFilterParams(swatch, state);
					swatchIsc = parsed ? (parsed.tbs.get('isc') ?? '') : '';
					if (swatchIsc) swatch.setAttribute('data-gsb-isc', swatchIsc);
				}
				const isSelected = Boolean(activeIsc && swatchIsc === activeIsc);
				if (isSelected) {
					if (swatch.getAttribute('data-gsb-swatch-active') !== '1') {
						swatch.setAttribute('data-gsb-swatch-active', '1');
					}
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
 */
export function syncSidebarTop(hdtb: HTMLElement, state: PageState): void {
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
export function clearPendingState(): void {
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
 */
export function attachClickHandler(hdtb: HTMLElement): void {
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

			const href = link.getAttribute('href') ?? '';
			if (!href || href === '#') return;

			// Immediate pending feedback so filter selection feels crisp with zero flicker.
			document.documentElement.classList.add(NAVIGATING_CLASS);
			const groupList = link.closest('[role="list"]');
			const isInnerFilterList = Boolean(
				groupList && groupList.getAttribute('data-gsb-outer-list') !== '1'
			);
			const isSwatch = link.hasAttribute('data-gsb-isc');
			const resetHref = link.getAttribute('data-gsb-reset-href');
			if (isInnerFilterList && groupList) {
				for (const el of groupList.querySelectorAll(
					'[data-gsb-pending], [data-gsb-swatch-pending]'
				)) {
					if (el !== link) {
						el.removeAttribute('data-gsb-pending');
						el.removeAttribute('data-gsb-swatch-pending');
					}
				}
				const prevActive = groupList.querySelector(
					'a[aria-current="page"], [data-gsb-custom-active="1"]'
				);
				if (prevActive instanceof HTMLElement && prevActive !== link) {
					prevActive.setAttribute('data-gsb-demoted', '1');
				}
				const prevSwatch = groupList.querySelector('a[data-gsb-swatch-active="1"]');
				if (prevSwatch instanceof HTMLElement && prevSwatch !== link) {
					prevSwatch.setAttribute('data-gsb-swatch-demoted', '1');
				}
			}
			const promoteDefault = (): void => {
				if (!isInnerFilterList || !groupList) return;
				const defaultLink = groupList.querySelector('[role="listitem"] a[href]');
				if (defaultLink instanceof HTMLElement && defaultLink !== link) {
					defaultLink.removeAttribute('data-gsb-demoted');
					defaultLink.setAttribute('data-gsb-pending', '1');
				}
			};
			if (isSwatch) {
				if (link.hasAttribute('data-gsb-swatch-active')) {
					link.removeAttribute('data-gsb-swatch-pending');
					link.setAttribute('data-gsb-swatch-demoted', '1');
					if (resetHref) promoteDefault();
				} else {
					link.removeAttribute('data-gsb-swatch-demoted');
					link.setAttribute('data-gsb-swatch-pending', '1');
				}
			} else if (resetHref) {
				link.removeAttribute('data-gsb-pending');
				link.setAttribute('data-gsb-demoted', '1');
				promoteDefault();
			} else {
				link.removeAttribute('data-gsb-demoted');
				link.setAttribute('data-gsb-pending', '1');
			}

			// For active-filter toggle-off or restored default links, navigate directly
			// so Google's legacy `href="#"` jsaction cannot swallow the click.
			const directHref = resetHref || (link.hasAttribute('data-gsb-direct-nav') ? href : '');
			if (directHref) {
				event.preventDefault();
				event.stopPropagation();
				window.location.assign(directHref);
			}
		},
		true
	);
}
