import { describe, expect, it } from 'vitest';
import {
	buildFallbackWebHref,
	extractUniqueSiteExtra,
	formatHrefParts,
	isAllParams,
	isCiteTextUrl,
	isWebParams,
	parseSearchParams,
	resolveTargetUrl,
	simplifyUrlText,
	stripWww
} from './url-format.ts';

describe('search tab param helpers', () => {
	it('parses /search URLs and rejects non-search URLs', () => {
		const params = parseSearchParams('/search?q=hello&udm=14', 'https://www.google.com');
		expect(params?.get('q')).toBe('hello');
		expect(isWebParams(params)).toBe(true);
		expect(isAllParams(params)).toBe(false);

		expect(parseSearchParams('https://example.com/other?q=1', 'https://www.google.com')).toBeNull();
		expect(parseSearchParams(null, 'https://www.google.com')).toBeNull();
	});

	it('identifies All vs Web params', () => {
		expect(isAllParams(new URLSearchParams('q=test'))).toBe(true);
		expect(isAllParams(new URLSearchParams('q=test&tbm=isch'))).toBe(false);
		expect(isAllParams(new URLSearchParams('q=test&udm=50'))).toBe(false);
		expect(isWebParams(new URLSearchParams('q=test&udm=web'))).toBe(true);
		expect(isWebParams(new URLSearchParams('q=test&udm=14'))).toBe(true);
		expect(isWebParams(new URLSearchParams('q=test&udm=2'))).toBe(false);
	});

	it('builds fallback Web href preserving query and clearing tbm/start', () => {
		expect(
			buildFallbackWebHref('https://www.google.com/search?q=vitest&tbm=nws&start=20&hl=en')
		).toBe('/search?q=vitest&hl=en&udm=14');
	});
});

describe('URL resolution and formatting', () => {
	it('unwraps Google /url redirects and rejects non-http protocols', () => {
		const wrapped = resolveTargetUrl(
			'https://www.google.co.uk/url?url=https%3A%2F%2Fdocs.example.com%2Fguide',
			'https://www.google.co.uk'
		);
		expect(wrapped?.href).toBe('https://docs.example.com/guide');

		const qWrapped = resolveTargetUrl(
			'/url?q=https%3A%2F%2Fexample.org%2Fpage',
			'https://www.google.com'
		);
		expect(qWrapped?.href).toBe('https://example.org/page');

		expect(resolveTargetUrl('javascript:void(0)', 'https://www.google.com')).toBeNull();
	});

	it('strips leading www. only when a full domain remains', () => {
		expect(stripWww('www.example.com')).toBe('example.com');
		expect(stripWww('WWW.sub.example.com')).toBe('sub.example.com');
		expect(stripWww('www.com')).toBe('www.com');
		expect(stripWww('docs.example.com')).toBe('docs.example.com');
	});

	it('simplifies cite URL text and strips trailing slashes when no breadcrumb span exists', () => {
		expect(simplifyUrlText('https://www.example.com/', false)).toBe('example.com');
		expect(simplifyUrlText('  http://www.example.com/ ', false)).toBe('  example.com ');
		expect(simplifyUrlText('https://www.example.com/', true)).toBe('example.com/');
	});

	it('detects URL cites vs forum/social metadata cites', () => {
		const url = new URL('https://www.reddit.com/r/typescript/comments/abc/title');
		expect(isCiteTextUrl('https://www.reddit.com › r › typescript', false, url)).toBe(true);
		expect(isCiteTextUrl('reddit.com/r/typescript', false, url)).toBe(true);
		expect(isCiteTextUrl('120+ comments · 2 years ago', false, url)).toBe(false);
		expect(isCiteTextUrl('Example', true, url)).toBe(true);

		let called = false;
		expect(
			isCiteTextUrl(
				'https://www.reddit.com/r/typescript',
				() => {
					called = true;
					return false;
				},
				url
			)
		).toBe(true);
		expect(called).toBe(false);
	});

	it('formats href parts with decoded segments capped at 6 and handles malformed encoding', () => {
		const url = new URL('https://www.example.com/a/b%20c/d/e/f/g/h');
		expect(formatHrefParts(url)).toEqual({
			host: 'example.com',
			pathText: ' › a › b c › d › e › f › g',
			normalizedPath: 'a/b c/d/e/f/g'
		});

		expect(formatHrefParts(new URL('https://example.com/'))).toEqual({
			host: 'example.com',
			pathText: '',
			normalizedPath: ''
		});

		expect(formatHrefParts(new URL('https://example.com/%E0%A4%A'))).toEqual({
			host: 'example.com',
			pathText: ' › %E0%A4%A',
			normalizedPath: '%e0%a4%a'
		});
	});

	it('extracts unique forum/channel extra context while filtering duplicates', () => {
		expect(extractUniqueSiteExtra('YouTube · Fireship', 'watch', 'youtube.com')).toBe('Fireship');
		expect(
			extractUniqueSiteExtra('Reddit · r/typescript', 'r/typescript/comments', 'reddit.com')
		).toBe('');
		expect(extractUniqueSiteExtra('GitHub', 'leftium/web-tweaks', 'github.com')).toBe('');
	});
});
