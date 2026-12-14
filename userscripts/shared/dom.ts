/**
 * Inject or update a `<style>` element with a deterministic ID.
 * Safe at `document-start` when `document.head` may not exist yet.
 */
export function injectStyle(id: string, css: string): boolean {
	const existing = document.getElementById(id);
	if (existing) {
		if (existing.textContent !== css) existing.textContent = css;
		return true;
	}
	const mount = document.head || document.documentElement;
	if (!mount) return false;
	const style = document.createElement('style');
	style.id = id;
	style.textContent = css;
	mount.appendChild(style);
	return true;
}

/**
 * Update the visible label text inside an element without using `innerHTML`,
 * preserving inner wrapper markup when non-empty text nodes already exist.
 */
export function setElementTextLabel(root: Element, label: string): void {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const textNodes: Text[] = [];
	let node: Node | null;
	while ((node = walker.nextNode())) {
		if ((node.nodeValue ?? '').trim()) {
			textNodes.push(node as Text);
		}
	}
	if (textNodes.length > 0) {
		textNodes[0].nodeValue = label;
		for (let i = 1; i < textNodes.length; i += 1) {
			textNodes[i].nodeValue = '';
		}
	} else {
		root.textContent = label;
	}
}

/**
 * Strip a list of attributes from an element and all of its descendants.
 */
export function stripAttributes(root: Element, attrs: readonly string[]): void {
	const stack: Element[] = [root];
	while (stack.length > 0) {
		const el = stack.pop();
		if (!el) continue;
		for (const attr of attrs) {
			if (el.hasAttribute(attr)) el.removeAttribute(attr);
		}
		for (let i = 0; i < el.children.length; i += 1) {
			stack.push(el.children[i]);
		}
	}
}

/**
 * Run a callback as soon as `document.documentElement` exists (immediately if already present).
 */
export function onDocumentElementReady(callback: () => void): void {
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
