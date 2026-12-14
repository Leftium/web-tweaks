import path from 'node:path';
import { DEFAULT_REPO, discoverUserscripts, toArray } from '../../scripts/userscripts-lib.ts';
import type { PageServerLoad } from './$types';

export interface UserscriptListing {
	slug: string;
	name: string;
	version: string;
	description: string;
	sites: string[];
	installUrl: string;
	greasyforkUrl?: string;
	sourceUrl: string;
}

const GREASYFORK_URLS: Record<string, string> = {
	'google-search-result-tweaks':
		'https://greasyfork.org/en/scripts/610919-google-search-result-tweaks',
	'google-search-tools-sidebar':
		'https://greasyfork.org/en/scripts/610920-google-search-tools-sidebar',
	'youtube-full-window': 'https://greasyfork.org/en/scripts/610921-youtube-full-window'
};

function summarizeSitePatterns(patterns: string[]): string[] {
	const sites = new Set<string>();
	for (const pattern of patterns) {
		if (/google\\?\./i.test(pattern)) {
			sites.add('Google Search');
		} else if (/youtube\\?\.com/i.test(pattern)) {
			sites.add('YouTube');
		} else {
			const hostMatch = /https?:\\?\/\\?\/([^/\\]+)/i.exec(pattern);
			const host = hostMatch ? hostMatch[1].replace(/^(?:\*\.|www\.)+/i, '') : pattern;
			sites.add(host);
		}
	}
	return [...sites];
}

export const load: PageServerLoad = async () => {
	const userscriptsDir = path.resolve('userscripts');
	const discovered = await discoverUserscripts(userscriptsDir);

	const scripts: UserscriptListing[] = discovered.map(({ slug, meta }) => ({
		slug,
		name: meta.name,
		version: meta.version,
		description: meta.description,
		sites: summarizeSitePatterns([...toArray(meta.match), ...toArray(meta.include)]),
		installUrl: `/userscripts/${slug}.user.js`,
		greasyforkUrl: GREASYFORK_URLS[slug],
		sourceUrl: `https://github.com/${DEFAULT_REPO}/tree/main/userscripts/${slug}`
	}));

	return {
		repoUrl: `https://github.com/${DEFAULT_REPO}`,
		scripts
	};
};
