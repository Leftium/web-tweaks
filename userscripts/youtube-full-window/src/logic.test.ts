import { describe, expect, it } from 'vitest';
import {
	clampWidth,
	classifyTargetId,
	computePanelScrollTarget,
	CONFIG,
	extractTargetUrlFromNavDetail,
	parseSavedWidth,
	parseWatchRoute
} from './logic.ts';

describe('parseWatchRoute', () => {
	it('recognizes /watch, /live/:id, and channel /live routes', () => {
		expect(parseWatchRoute('/watch', '?v=dQw4w9WgXcQ')).toEqual({
			isWatch: true,
			videoId: 'dQw4w9WgXcQ'
		});
		expect(parseWatchRoute('/live/abc123', '')).toEqual({
			isWatch: true,
			videoId: 'abc123'
		});
		expect(parseWatchRoute('/@LofiGirl/live', '')).toEqual({
			isWatch: true,
			videoId: '/@LofiGirl/live'
		});
		expect(parseWatchRoute('/channel/UC123/live/', '')).toEqual({
			isWatch: true,
			videoId: '/channel/UC123/live/'
		});
	});

	it('rejects non-watch routes and watch pages without v param', () => {
		expect(parseWatchRoute('/', '')).toEqual({ isWatch: false, videoId: null });
		expect(parseWatchRoute('/watch', '')).toEqual({ isWatch: false, videoId: null });
		expect(parseWatchRoute('/results', '?search_query=test')).toEqual({
			isWatch: false,
			videoId: null
		});
		expect(parseWatchRoute('/shorts/abc', '')).toEqual({ isWatch: false, videoId: null });
	});
});

describe('extractTargetUrlFromNavDetail', () => {
	it('extracts URL from detail.url or nested webCommandMetadata', () => {
		expect(
			extractTargetUrlFromNavDetail({ url: '/watch?v=123' }, 'https://www.youtube.com')?.href
		).toBe('https://www.youtube.com/watch?v=123');

		expect(
			extractTargetUrlFromNavDetail(
				{ endpoint: { commandMetadata: { webCommandMetadata: { url: '/live/xyz' } } } },
				'https://www.youtube.com'
			)?.href
		).toBe('https://www.youtube.com/live/xyz');

		expect(extractTargetUrlFromNavDetail(null, 'https://www.youtube.com')).toBeNull();
		expect(extractTargetUrlFromNavDetail({}, 'https://www.youtube.com')).toBeNull();
	});
});

describe('width helpers and panel target classification', () => {
	it('parses and clamps panel width safely', () => {
		expect(parseSavedWidth(null)).toBe(CONFIG.defaultWidth);
		expect(parseSavedWidth('invalid')).toBe(CONFIG.defaultWidth);
		expect(parseSavedWidth('120')).toBe(CONFIG.minWidth);
		expect(parseSavedWidth('520')).toBe(520);

		expect(clampWidth(100, 1200)).toBe(CONFIG.minWidth);
		expect(clampWidth(900, 1000)).toBe(600);
		expect(clampWidth(420, 1000)).toBe(420);
		expect(clampWidth(300, 0)).toBe(300);
	});

	it('classifies dockable vs non-dockable panel target IDs', () => {
		expect(classifyTargetId('engagement-panel-searchable-transcript')).toBe('dockable');
		expect(classifyTargetId('engagement-panel-macro-markers-description-chapters')).toBe(
			'dockable'
		);
		expect(classifyTargetId('engagement-panel-comments-section')).toBe('non-dockable');
		expect(classifyTargetId('engagement-panel-structured-description')).toBe('non-dockable');
		expect(classifyTargetId('engagement-panel-custom-unknown')).toBe('unknown');
	});
});

describe('computePanelScrollTarget', () => {
	const base = {
		elHeight: 40,
		scTop: 100,
		scBottom: 500,
		scScrollTop: 200,
		scClientHeight: 400
	};

	it('computes start, center, end, and nearest targets', () => {
		expect(computePanelScrollTarget({ ...base, elTop: 300, elBottom: 340, block: 'start' })).toBe(
			400
		);

		expect(computePanelScrollTarget({ ...base, elTop: 300, elBottom: 340, block: 'center' })).toBe(
			220
		);

		expect(computePanelScrollTarget({ ...base, elTop: 300, elBottom: 340, block: 'end' })).toBe(40);

		// Already inside viewport -> null for nearest
		expect(
			computePanelScrollTarget({ ...base, elTop: 200, elBottom: 240, block: 'nearest' })
		).toBeNull();

		// Above viewport -> aligns to top
		expect(computePanelScrollTarget({ ...base, elTop: 50, elBottom: 90, block: 'nearest' })).toBe(
			150
		);

		// Below viewport -> aligns to bottom
		expect(computePanelScrollTarget({ ...base, elTop: 520, elBottom: 560, block: 'nearest' })).toBe(
			260
		);

		// Clamps negative target to 0
		expect(
			computePanelScrollTarget({
				...base,
				scScrollTop: 0,
				elTop: 110,
				elBottom: 150,
				block: 'end'
			})
		).toBe(0);
	});
});
