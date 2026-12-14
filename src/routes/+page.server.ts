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
	sourceUrl: string;
}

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
		sourceUrl: `https://github.com/${DEFAULT_REPO}/tree/main/userscripts/${slug}`
	}));

	return {
		repoUrl: `https://github.com/${DEFAULT_REPO}`,
		scripts
	};
};
