import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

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

export interface DiscoveredUserscript {
	slug: string;
	dir: string;
	mode: 'ts' | 'js';
	entryPath: string;
	metaPath?: string;
	readmePath?: string;
	meta: UserScriptMeta;
}

export const DEFAULT_REPO = 'Leftium/web-tweaks';
export const DEFAULT_BRANCH = 'main';

const DISALLOWED_META_KEYS = new Set(['downloadURL', 'updateURL', 'installURL']);

const ORDERED_META_KEYS = [
	'name',
	'namespace',
	'author',
	'version',
	'description',
	'license',
	'homepageURL',
	'supportURL',
	'icon',
	'match',
	'include',
	'exclude',
	'noframes',
	'run-at',
	'grant',
	'require',
	'resource',
	'connect'
] as const;

const MULTI_VALUE_KEYS = new Set([
	'match',
	'include',
	'exclude',
	'grant',
	'require',
	'resource',
	'connect'
]);

export function toArray(value: string | string[] | undefined): string[] {
	if (value === undefined) return [];
	return Array.isArray(value) ? value : [value];
}

export function parseUserScriptBanner(source: string): UserScriptMeta {
	const match = /\/\/ ==UserScript==\r?\n([\s\S]*?)\r?\n\/\/ ==\/UserScript==/.exec(source);
	if (!match) {
		throw new Error('Missing // ==UserScript== metadata block');
	}

	const raw: Record<string, MetaValue> = {};
	const lines = match[1].split(/\r?\n/);

	for (const line of lines) {
		const entry = /^\/\/\s+@([^\s]+)(?:\s+(.*))?$/.exec(line.trim());
		if (!entry) continue;

		const [, key, rawVal] = entry;
		const value = rawVal?.trim() ?? '';

		if (value === '') {
			raw[key] = true;
			continue;
		}

		const existing = raw[key];
		if (existing === undefined) {
			raw[key] = MULTI_VALUE_KEYS.has(key) ? [value] : value;
		} else if (Array.isArray(existing)) {
			existing.push(value);
		} else if (typeof existing === 'string') {
			raw[key] = [existing, value];
		}
	}

	const name = typeof raw.name === 'string' ? raw.name : '';
	const version = typeof raw.version === 'string' ? raw.version : '';
	const description = typeof raw.description === 'string' ? raw.description : '';

	if (!name || !version) {
		throw new Error('UserScript metadata block must define @name and @version');
	}

	return {
		...raw,
		name,
		version,
		description
	};
}

export function renderUserScriptBanner(meta: UserScriptMeta): string {
	for (const forbidden of DISALLOWED_META_KEYS) {
		if (meta[forbidden] !== undefined) {
			throw new Error(
				`Disallowed metadata key "@${forbidden}" in "${meta.name}". ` +
					'Omit update/download URLs so GreasyFork can manage them and direct installs track their source URL.'
			);
		}
	}

	const keys: string[] = [];
	const seen = new Set<string>();

	const isRenderable = (value: MetaValue): boolean => value !== undefined && value !== false;

	for (const key of ORDERED_META_KEYS) {
		if (isRenderable(meta[key])) {
			keys.push(key);
			seen.add(key);
		}
	}

	for (const key of Object.keys(meta)) {
		if (!seen.has(key) && isRenderable(meta[key])) {
			keys.push(key);
		}
	}

	if (!meta.name.trim() || !meta.version.trim()) {
		throw new Error('UserScript metadata must define non-empty @name and @version');
	}

	const assertSingleLine = (key: string, value: string): void => {
		if (/[\r\n]/.test(value)) {
			throw new Error(`Metadata key "@${key}" in "${meta.name}" must not contain newlines`);
		}
	};

	const padWidth = Math.max(12, ...keys.map((k) => k.length + 1));
	const lines: string[] = ['// ==UserScript=='];

	for (const key of keys) {
		const value = meta[key];
		if (!isRenderable(value)) continue;

		if (value === true) {
			lines.push(`// @${key}`);
		} else if (typeof value === 'string') {
			assertSingleLine(key, value);
			lines.push(`// @${key.padEnd(padWidth)} ${value}`);
		} else if (Array.isArray(value)) {
			for (const item of value) {
				assertSingleLine(key, item);
				lines.push(`// @${key.padEnd(padWidth)} ${item}`);
			}
		} else if (value !== undefined) {
			for (const [resName, resUrl] of Object.entries(value)) {
				assertSingleLine(key, `${resName} ${resUrl}`);
				lines.push(`// @${key.padEnd(padWidth)} ${resName} ${resUrl}`);
			}
		}
	}

	lines.push('// ==/UserScript==');
	return lines.join('\n');
}

function isRelativeAssetUrl(url: string): boolean {
	const trimmed = url.trim();
	if (!trimmed) return false;
	if (trimmed.startsWith('#') || trimmed.startsWith('/')) return false;
	if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(trimmed)) return false;
	return true;
}

function toRawGithubUrl(
	relativePath: string,
	slug: string,
	repo: string,
	branch: string
): string | null {
	const normalized = path.posix.normalize(relativePath.replace(/\\/g, '/')).replace(/^\/+/, '');
	const targetPath = path.posix.normalize(`userscripts/${slug}/${normalized}`);
	if (targetPath === '..' || targetPath.startsWith('../')) {
		return null;
	}
	return `https://raw.githubusercontent.com/${repo}/${branch}/${targetPath}`;
}

function rewriteSegmentImageUrls(
	segment: string,
	slug: string,
	repo: string,
	branch: string
): string {
	// Rewrite Markdown image links: ![alt](url) or ![alt](<url> "title")
	const rewrittenMd = segment.replace(
		/(!\[[^\]]*\]\(\s*)(<[^>]+>|[^\s)]+)((?:\s+[^)]*)?\))/g,
		(full, prefix: string, rawTarget: string, suffix: string) => {
			const isAngle = rawTarget.startsWith('<') && rawTarget.endsWith('>');
			const inner = isAngle ? rawTarget.slice(1, -1) : rawTarget;
			if (!isRelativeAssetUrl(inner)) return full;
			const resolved = toRawGithubUrl(inner, slug, repo, branch);
			if (!resolved) return full;
			return `${prefix}${isAngle ? `<${resolved}>` : resolved}${suffix}`;
		}
	);

	// Rewrite HTML <img ... src="..."> attributes
	return rewrittenMd.replace(
		/(<img\b[^>]*?\bsrc=)(["'])([^"']+)\2/gi,
		(full, prefix: string, quote: string, src: string) => {
			if (!isRelativeAssetUrl(src)) return full;
			const resolved = toRawGithubUrl(src, slug, repo, branch);
			if (!resolved) return full;
			return `${prefix}${quote}${resolved}${quote}`;
		}
	);
}

export function rewriteReadmeImageUrls(
	markdown: string,
	options: { slug: string; repo?: string; branch?: string }
): string {
	const repo = options.repo ?? DEFAULT_REPO;
	const branch = options.branch ?? DEFAULT_BRANCH;

	// Skip fenced code blocks (``` or ~~~) so documentation examples stay intact
	const lines = markdown.split(/\r?\n/);
	const lineEnding = markdown.includes('\r\n') ? '\r\n' : '\n';
	let activeFence: { char: string; length: number } | null = null;

	const output = lines.map((line) => {
		const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
		if (fenceMatch) {
			const marker = fenceMatch[1];
			if (!activeFence) {
				activeFence = { char: marker[0], length: marker.length };
				return line;
			}
			if (
				marker[0] === activeFence.char &&
				marker.length >= activeFence.length &&
				/^\s*(`{3,}|~{3,})\s*$/.test(line)
			) {
				activeFence = null;
				return line;
			}
		}

		if (activeFence) return line;
		// Preserve inline code spans (`...`) while rewriting surrounding Markdown/HTML
		return line
			.split(/(`[^`]*`)/)
			.map((part, idx) =>
				idx % 2 === 1 ? part : rewriteSegmentImageUrls(part, options.slug, repo, branch)
			)
			.join('');
	});

	return output.join(lineEnding);
}

async function fileExists(filePath: string): Promise<boolean> {
	try {
		await fs.access(filePath);
		return true;
	} catch {
		return false;
	}
}

async function loadTsMeta(metaPath: string): Promise<UserScriptMeta> {
	const stat = await fs.stat(metaPath);
	const url = `${pathToFileURL(metaPath).href}?v=${stat.mtimeMs}-${stat.size}`;
	const mod = (await import(url)) as { default?: UserScriptMeta; meta?: UserScriptMeta };
	const meta = mod.default ?? mod.meta;
	if (!meta || typeof meta !== 'object' || !meta.name || !meta.version) {
		throw new Error(`Invalid userscript metadata export in ${metaPath}`);
	}
	return meta;
}

export async function discoverUserscripts(userscriptsDir: string): Promise<DiscoveredUserscript[]> {
	if (!(await fileExists(userscriptsDir))) {
		return [];
	}

	const entries = await fs.readdir(userscriptsDir, { withFileTypes: true });
	const candidateDirs = entries.filter(
		(entry) => entry.isDirectory() && entry.name !== 'shared' && !entry.name.startsWith('.')
	);

	const results = await Promise.all(
		candidateDirs.map(async (entry): Promise<DiscoveredUserscript | null> => {
			const slug = entry.name;
			const dir = path.join(userscriptsDir, slug);
			const tsEntry = path.join(dir, 'src', 'index.ts');
			const metaPath = path.join(dir, 'meta.ts');
			const jsEntry = path.join(dir, `${slug}.user.js`);
			const readmeCandidate = path.join(dir, 'README.md');

			const [hasTs, hasMeta, hasJs, hasReadme] = await Promise.all([
				fileExists(tsEntry),
				fileExists(metaPath),
				fileExists(jsEntry),
				fileExists(readmeCandidate)
			]);
			const readmePath = hasReadme ? readmeCandidate : undefined;

			if (hasTs) {
				if (hasJs) {
					throw new Error(
						`Userscript "${slug}" has both src/index.ts and legacy ${slug}.user.js; remove the legacy file after porting.`
					);
				}
				if (!hasMeta) {
					throw new Error(`Userscript "${slug}" has src/index.ts but is missing meta.ts`);
				}
				const meta = await loadTsMeta(metaPath);
				return {
					slug,
					dir,
					mode: 'ts',
					entryPath: tsEntry,
					metaPath,
					readmePath,
					meta
				};
			}

			if (hasJs) {
				const source = await fs.readFile(jsEntry, 'utf8');
				const meta = parseUserScriptBanner(source);
				return {
					slug,
					dir,
					mode: 'js',
					entryPath: jsEntry,
					readmePath,
					meta
				};
			}

			return null;
		})
	);

	return results
		.filter((item): item is DiscoveredUserscript => item !== null)
		.sort((a, b) => a.slug.localeCompare(b.slug));
}
