import type { UserScriptMeta } from '../shared/meta.ts';

export default {
	name: 'Google Search Tools Sidebar',
	namespace: 'Leftium.com',
	author: 'Leftium',
	version: '0.1.0',
	description:
		'Moves Google Search Tools filters into a compact left sidebar on desktop with zero layout jump, Past 3/6 months and Pre-AI presets, concise labels, active custom range display, and click-to-reset filters.',
	license: 'MIT',
	homepageURL: 'https://web-tweaks.leftium.com/',
	supportURL: 'https://github.com/Leftium/web-tweaks/issues',
	include: ['https://www.google.*/search?*', 'https://google.*/search?*'],
	noframes: true,
	'run-at': 'document-start',
	grant: 'none'
} satisfies UserScriptMeta;
