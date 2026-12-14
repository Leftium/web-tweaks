import { computePanelScrollTarget } from './logic.ts';

interface ElementWithLegacyScroll extends Element {
	scrollIntoViewIfNeeded?: (centerIfNeeded?: boolean) => void;
}

type ScrollMethodName = 'scrollTo' | 'scroll' | 'scrollBy';

export function isEditableTarget(target: EventTarget | null): boolean {
	return (
		target instanceof Element &&
		Boolean(
			(target instanceof HTMLElement && target.isContentEditable) ||
			target.closest('input, textarea, select, [role="textbox"]')
		)
	);
}

function getParentCrossingShadow(node: Node): Element | null {
	if (node.parentElement) return node.parentElement;
	const rootNode = node.getRootNode?.();
	return rootNode instanceof ShadowRoot ? rootNode.host : null;
}

export interface ScrollGuard {
	isActive: () => boolean;
	arm: (duration?: number, lockCurrentScroll?: boolean) => void;
	cancel: () => void;
	scrollToTopSmooth: () => void;
	interceptWindowScroll: () => boolean;
}

export function createScrollGuard(
	root: HTMLElement,
	getActivePanel: () => HTMLElement | null
): ScrollGuard {
	let scrollGuardActive = false;
	let scrollGuardTimer: ReturnType<typeof setTimeout> | undefined;
	let scrollGuardLockedY = 0;
	const panelScrollerCache = new WeakMap<HTMLElement, Element>();

	function isInsideActivePanel(node: unknown): boolean {
		const activePanel = getActivePanel();
		if (!activePanel || !(node instanceof Node)) return false;
		for (let curr: Node | null = node; curr;) {
			if (activePanel.contains(curr)) return true;
			const rootNode = curr.getRootNode?.();
			curr = rootNode instanceof ShadowRoot ? rootNode.host : null;
		}
		return false;
	}

	const origWindowScrollTo: (options?: ScrollToOptions) => void = window.scrollTo.bind(window);
	// Intentional prototype method extraction; all captured methods are invoked with explicit `this` via .call/.apply.
	/* eslint-disable @typescript-eslint/unbound-method */
	const origElScrollTo = Element.prototype.scrollTo as (
		this: Element,
		options?: ScrollToOptions
	) => void;
	/* eslint-enable @typescript-eslint/unbound-method */

	function scrollElementWithinPanelOnly(el: Element, arg?: boolean | ScrollIntoViewOptions): void {
		const activePanel = getActivePanel();
		if (!activePanel || el === activePanel) return;
		const elRect = el.getBoundingClientRect();
		if (elRect.height === 0 && elRect.width === 0) return;

		let scroller = panelScrollerCache.get(activePanel) ?? null;
		if (
			!scroller ||
			!scroller.isConnected ||
			!scroller.contains(el) ||
			scroller.scrollHeight <= scroller.clientHeight + 2
		) {
			scroller = null;
			for (
				let curr = getParentCrossingShadow(el);
				curr && curr !== activePanel;
				curr = getParentCrossingShadow(curr)
			) {
				if (
					curr.scrollHeight > curr.clientHeight + 2 &&
					/^(auto|scroll|overlay)$/.test(getComputedStyle(curr).overflowY)
				) {
					scroller = curr;
					panelScrollerCache.set(activePanel, scroller);
					break;
				}
			}
		}
		if (!scroller) return;

		const block: ScrollLogicalPosition =
			arg === false ? 'end' : arg && typeof arg === 'object' && arg.block ? arg.block : 'start';
		const behavior: ScrollBehavior =
			arg && typeof arg === 'object' && arg.behavior === 'smooth' ? 'smooth' : 'auto';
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

		origElScrollTo.call(scroller, { top: targetTop, behavior });
	}

	const scrollMethods: readonly ScrollMethodName[] = ['scrollTo', 'scroll', 'scrollBy'];

	// Intentional prototype method interception; each saved method is invoked with explicit `this`.
	/* eslint-disable @typescript-eslint/unbound-method */
	for (const fn of scrollMethods) {
		const orig = window[fn] as ((...args: unknown[]) => void) | undefined;
		if (typeof orig === 'function') {
			const patched = (...args: unknown[]): void => {
				if (scrollGuardActive) return;
				orig.apply(window, args);
			};
			(window as unknown as Record<ScrollMethodName, (...args: unknown[]) => void>)[fn] = patched;
		}
	}

	for (const fn of scrollMethods) {
		const orig = Element.prototype[fn] as ((...args: unknown[]) => void) | undefined;
		if (typeof orig === 'function') {
			const patched = function (this: Element, ...args: unknown[]): void {
				if (scrollGuardActive && (this === root || this === document.body)) return;
				orig.apply(this, args);
			};
			(Element.prototype as unknown as Record<ScrollMethodName, (...args: unknown[]) => void>)[fn] =
				patched;
		}
	}

	const scrollTopDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
	if (scrollTopDesc?.set) {
		const origSet = scrollTopDesc.set;
		Object.defineProperty(Element.prototype, 'scrollTop', {
			configurable: true,
			enumerable: scrollTopDesc.enumerable,
			get: scrollTopDesc.get,
			set(this: Element, val: number) {
				if (scrollGuardActive && (this === root || this === document.body)) return;
				origSet.call(this, val);
			}
		});
	}

	const origScrollIntoView = Element.prototype.scrollIntoView;
	if (typeof origScrollIntoView === 'function') {
		Element.prototype.scrollIntoView = function (
			this: Element,
			...args: [arg?: boolean | ScrollIntoViewOptions]
		): void {
			if (scrollGuardActive) return;
			const activePanel = getActivePanel();
			if (activePanel && this instanceof Node && this.contains(activePanel)) return;
			if (isInsideActivePanel(this)) {
				scrollElementWithinPanelOnly(this, args[0]);
				return;
			}
			origScrollIntoView.apply(this, args);
		};
	}

	const legacyProto = Element.prototype as ElementWithLegacyScroll;
	const origScrollIntoViewIfNeeded = legacyProto.scrollIntoViewIfNeeded;
	if (typeof origScrollIntoViewIfNeeded === 'function') {
		legacyProto.scrollIntoViewIfNeeded = function (
			this: Element,
			...args: [centerIfNeeded?: boolean]
		): void {
			if (scrollGuardActive) return;
			const activePanel = getActivePanel();
			if (activePanel && this instanceof Node && this.contains(activePanel)) return;
			if (isInsideActivePanel(this)) {
				const centerIfNeeded = args[0] ?? true;
				scrollElementWithinPanelOnly(this, {
					block: centerIfNeeded ? 'center' : 'nearest',
					behavior: 'auto'
				});
				return;
			}
			origScrollIntoViewIfNeeded.apply(this, args);
		};
	}

	// Block programmatic focus during panel open and for non-editable elements in the docked panel
	const origFocus = HTMLElement.prototype.focus;
	HTMLElement.prototype.focus = function (
		this: HTMLElement,
		...args: [options?: FocusOptions]
	): void {
		if (scrollGuardActive) return;
		if (isInsideActivePanel(this)) {
			if (!isEditableTarget(this)) return;
			const options = args[0];
			const safeOptions: FocusOptions =
				options && typeof options === 'object'
					? { ...options, preventScroll: true }
					: { preventScroll: true };
			origFocus.call(this, safeOptions);
			return;
		}
		origFocus.apply(this, args);
	};
	/* eslint-enable @typescript-eslint/unbound-method */

	function cancel(): void {
		scrollGuardActive = false;
		clearTimeout(scrollGuardTimer);
		root.classList.remove('ytfw-scroll-lock');
	}

	function arm(duration = 1400, lockCurrentScroll = true): void {
		if (lockCurrentScroll) scrollGuardLockedY = window.scrollY;
		scrollGuardActive = true;
		if (scrollGuardLockedY <= 1) root.classList.add('ytfw-scroll-lock');
		clearTimeout(scrollGuardTimer);
		scrollGuardTimer = setTimeout(cancel, duration);
	}

	function scrollToTopSmooth(): void {
		cancel();
		if (window.scrollY > 0) {
			origWindowScrollTo({ left: 0, top: 0, behavior: 'smooth' });
		}
	}

	function interceptWindowScroll(): boolean {
		if (scrollGuardActive && Math.abs(window.scrollY - scrollGuardLockedY) > 1) {
			origWindowScrollTo({
				left: 0,
				top: scrollGuardLockedY,
				behavior: 'instant'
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
