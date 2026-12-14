import type { UserScriptMeta } from '../shared/meta.ts';

export default {
	name: 'Google Search Result Tweaks',
	namespace: 'Leftium.com',
	author: 'Leftium',
	version: '0.1.0',
	description:
		'Kagi-inspired Google Search result redesign: title above URL, simplified single-row URLs, unbadged 16px favicons, pinned Web tab after All, and inline three-dot menu.',
	license: 'MIT',
	include: '/^https:\\/\\/(?:www\\.)?google\\.[^/]+\\/search\\?.*/',
	noframes: true,
	'run-at': 'document-start',
	grant: 'none'
} satisfies UserScriptMeta;
