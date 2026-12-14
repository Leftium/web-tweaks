export type MetaValue = string | string[] | boolean | Record<string, string> | undefined;

export interface UserScriptMeta {
	name: string;
	namespace?: string;
	author?: string;
	version: string;
	description: string;
	license?: string;
	homepageURL?: string;
	supportURL?: string;
	icon?: string;
	match?: string | string[];
	include?: string | string[];
	exclude?: string | string[];
	noframes?: boolean;
	'run-at'?: string;
	grant?: string | string[];
	require?: string | string[];
	resource?: Record<string, string> | string[];
	connect?: string | string[];
	[key: string]: MetaValue;
}
