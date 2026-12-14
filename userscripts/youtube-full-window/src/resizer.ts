export interface ResizerCallbacks {
	getWidth: () => number;
	setWidth: (width: number) => void;
	clampWidth: (width: number) => number;
	saveWidth: (width: number) => void;
	onResize: (delay: number) => void;
}

export function initResizer(callbacks: ResizerCallbacks): void {
	if (!document.body) return;
	const resizer = document.createElement('div');
	resizer.id = 'ytfw-resizer';
	resizer.title = 'Drag to resize panel';
	document.body.appendChild(resizer);

	let isDragging = false;
	let dragRaf = 0;
	let dragOffset = 0;
	let pendingClientX = 0;

	const applyDragWidth = (): void => {
		const nextWidth = callbacks.clampWidth(Math.round(pendingClientX - dragOffset));
		callbacks.setWidth(nextWidth);
	};

	resizer.addEventListener('pointerdown', (e) => {
		if (e.button !== 0) return;
		e.preventDefault();
		isDragging = true;
		dragOffset = e.clientX - callbacks.clampWidth(callbacks.getWidth());
		resizer.setPointerCapture(e.pointerId);
		resizer.classList.add('dragging');
		document.body.style.userSelect = 'none';
	});

	resizer.addEventListener('pointermove', (e) => {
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

	const finishDrag = (e: PointerEvent): void => {
		if (!isDragging) return;
		isDragging = false;
		if (dragRaf) {
			cancelAnimationFrame(dragRaf);
			dragRaf = 0;
			applyDragWidth();
		}
		if (resizer.hasPointerCapture(e.pointerId)) resizer.releasePointerCapture(e.pointerId);
		resizer.classList.remove('dragging');
		if (document.body) document.body.style.userSelect = '';
		callbacks.saveWidth(callbacks.getWidth());
		callbacks.onResize(0);
	};

	resizer.addEventListener('pointerup', finishDrag);
	resizer.addEventListener('pointercancel', finishDrag);
	resizer.addEventListener('lostpointercapture', finishDrag);
}
