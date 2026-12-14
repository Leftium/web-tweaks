import { describe, expect, it } from 'vitest';
import {
	buildTimeHref,
	classifyFilterLinks,
	formatCustomRangeFallback,
	formatResultStatsText,
	getPreAiPreset,
	isPreAiActive,
	parseFilterLinkHref,
	parsePageState,
	parseTbs
} from './filters.ts';

describe('parseTbs and parsePageState', () => {
	it('parses comma-separated tbs tokens', () => {
		const tbs = parseTbs('qdr:m3,li:1,cdr:1,cd_max:12/31/2022');
		expect(tbs.get('qdr')).toBe('m3');
		expect(tbs.get('li')).toBe('1');
		expect(tbs.get('cdr')).toBe('1');
		expect(tbs.get('cd_max')).toBe('12/31/2022');
	});

	it('detects eligible, Images, News, incompatible, and active-filter states', () => {
		expect(parsePageState('?q=cats')).toMatchObject({
			isEligible: true,
			isImages: false,
			isNews: false,
			hasActiveFilter: false
		});

		expect(parsePageState('?q=cats&udm=2&tbs=isz:l')).toMatchObject({
			isEligible: true,
			isImages: true,
			isNews: false,
			hasActiveFilter: true
		});

		expect(parsePageState('?q=cats&tbm=nws&lr=lang_en')).toMatchObject({
			isEligible: true,
			isImages: false,
			isNews: true,
			hasActiveFilter: true
		});

		expect(parsePageState('?q=cats&udm=50').isEligible).toBe(false);
		expect(parsePageState('?q=cats&tbm=shop').isEligible).toBe(false);
	});
});

describe('classifyFilterLinks', () => {
	it('classifies standard groups and News combined Time group', () => {
		const timeLinks = [
			{ tbs: parseTbs(''), lr: '' },
			{ tbs: parseTbs('qdr:d'), lr: '' },
			{ tbs: parseTbs('qdr:w'), lr: '' }
		];
		expect(classifyFilterLinks(timeLinks, { isImages: false, isNews: false })).toEqual({
			kind: 'time',
			order: 2
		});

		const newsCombinedTime = [...timeLinks, { tbs: parseTbs('ar:1'), lr: '' }];
		expect(classifyFilterLinks(newsCombinedTime, { isImages: false, isNews: true })).toEqual({
			kind: 'time',
			order: 1
		});

		const verbatimLinks = [
			{ tbs: parseTbs(''), lr: '' },
			{ tbs: parseTbs('li:1'), lr: '' }
		];
		expect(classifyFilterLinks(verbatimLinks, { isImages: false, isNews: false })).toEqual({
			kind: 'matching',
			order: 1
		});
	});

	it('classifies Images groups deterministically', () => {
		const colorLinks = [
			{ tbs: parseTbs(''), lr: '' },
			{ tbs: parseTbs('ic:color'), lr: '' },
			{ tbs: parseTbs('ic:gray'), lr: '' }
		];
		expect(classifyFilterLinks(colorLinks, { isImages: true, isNews: false })).toEqual({
			kind: 'color',
			order: 2
		});

		const rightsLinks = [
			{ tbs: parseTbs(''), lr: '' },
			{ tbs: parseTbs('il:cl'), lr: '' }
		];
		expect(classifyFilterLinks(rightsLinks, { isImages: true, isNews: false })).toEqual({
			kind: 'rights',
			order: 5
		});
	});

	it('classifies Videos, Sort, and Language groups', () => {
		expect(
			classifyFilterLinks(
				[
					{ tbs: parseTbs(''), lr: '' },
					{ tbs: parseTbs('dur:s'), lr: '' },
					{ tbs: parseTbs('dur:m'), lr: '' }
				],
				{ isImages: false, isNews: false }
			)
		).toEqual({ kind: 'duration', order: 4 });

		expect(
			classifyFilterLinks(
				[
					{ tbs: parseTbs(''), lr: '' },
					{ tbs: parseTbs('sbd:1'), lr: '' }
				],
				{ isImages: false, isNews: false }
			)
		).toEqual({ kind: 'sort', order: 3 });

		expect(
			classifyFilterLinks(
				[
					{ tbs: parseTbs(''), lr: '' },
					{ tbs: parseTbs(''), lr: 'lang_en' }
				],
				{ isImages: false, isNews: false }
			)
		).toEqual({ kind: 'language', order: 8 });
	});
});

describe('Pre-AI presets and buildTimeHref', () => {
	it('uses <2022 on Images and <2023 elsewhere', () => {
		expect(getPreAiPreset({ isImages: false }).cdMax).toBe('12/31/2022');
		expect(getPreAiPreset({ isImages: true }).cdMax).toBe('12/31/2021');

		expect(isPreAiActive({ isImages: false, tbs: parseTbs('cdr:1,cd_max:12/31/2022') })).toBe(true);
		expect(
			isPreAiActive({ isImages: false, tbs: parseTbs('cdr:1,cd_min:1/1/2020,cd_max:12/31/2022') })
		).toBe(false);
		expect(isPreAiActive({ isImages: true, tbs: parseTbs('cdr:1,cd_max:12/31/2021') })).toBe(true);
	});

	it('replaces time tokens while preserving other filters and removing ved', () => {
		const href = buildTimeHref(
			'/search?q=svelte&udm=14&tbs=qdr:m,li:1&ved=abc123',
			['cdr:1', 'cd_max:12/31/2022'],
			'https://www.google.com'
		);
		expect(href).toBe('/search?q=svelte&udm=14&tbs=li:1,cdr:1,cd_max:12/31/2022');

		const cleared = buildTimeHref(
			'/search?q=svelte&tbs=qdr:m&ved=abc123',
			[],
			'https://www.google.com'
		);
		expect(cleared).toBe('/search?q=svelte');
	});

	it('parses filter link hrefs and falls back to page state for #/reset links', () => {
		const state = parsePageState('?q=test&tbs=qdr:w&lr=lang_en');
		expect(parseFilterLinkHref('#', 'https://www.google.com', state)).toEqual({
			tbs: state.tbs,
			lr: 'lang_en'
		});
		expect(
			parseFilterLinkHref('/search?q=test&tbs=qdr:m', 'https://www.google.com', state)?.tbs.get(
				'qdr'
			)
		).toBe('m');
	});
});

describe('formatCustomRangeFallback and formatResultStatsText', () => {
	it('formats fallback custom date ranges', () => {
		expect(formatCustomRangeFallback(parseTbs('cd_min:1/1/2020,cd_max:12/31/2022'))).toBe(
			'1/1/2020 – 12/31/2022'
		);
		expect(formatCustomRangeFallback(parseTbs('cd_min:1/1/2020'))).toBe('From 1/1/2020');
		expect(formatCustomRangeFallback(parseTbs('cd_max:12/31/2022'))).toBe('Until 12/31/2022');
	});

	it('compacts large counts and converts sub-second durations to ms', () => {
		expect(formatResultStatsText('About 1,234,567 results (0.42 seconds)')).toBe(
			'About 1.2M results (420ms)'
		);
		expect(formatResultStatsText('About 34,500 results (1.25 seconds)')).toBe(
			'About 34.5K results (1.25s)'
		);
		expect(formatResultStatsText('500 results (0,999 s)')).toBe('500 results (999ms)');
		expect(formatResultStatsText('About 1.234.567 results (0.9999 seconds)')).toBe(
			'About 1.2M results (1s)'
		);
	});
});
