import type { UserScriptMeta } from '../shared/meta.ts';

export default {
	name: 'Google Search Result Tweaks',
	namespace: 'Leftium.com',
	author: 'Leftium',
	version: '0.1.1',
	description:
		'Kagi-inspired Google Search result redesign: title above URL, simplified single-row URLs, unbadged 16px favicons, pinned Web tab after All, and inline three-dot menu.',
	license: 'MIT',
	homepageURL: 'https://web-tweaks.leftium.com/',
	supportURL: 'https://github.com/Leftium/web-tweaks/issues',
	include: ['https://www.google.*/search?*', 'https://google.*/search?*'],
	noframes: true,
	'run-at': 'document-start',
	grant: 'none'
} satisfies UserScriptMeta;
