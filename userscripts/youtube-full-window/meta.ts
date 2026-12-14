import type { UserScriptMeta } from '../shared/meta.ts';

export default {
	name: 'YouTube Full Window',
	namespace: 'Leftium.com',
	author: 'Leftium',
	version: '0.1.1',
	description:
		'Resizes YouTube videos to full window size, hides redundant theater button, and adds a left-docked, dark-themed, resizable, zero-jump Transcript/Chapters side panel.',
	license: 'MIT',
	homepageURL: 'https://web-tweaks.leftium.com/',
	supportURL: 'https://github.com/Leftium/web-tweaks/issues',
	match: 'https://www.youtube.com/*',
	exclude: 'https://www.youtube.com/embed/*',
	noframes: true,
	'run-at': 'document-start',
	grant: 'none'
} satisfies UserScriptMeta;
