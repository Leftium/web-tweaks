import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PAIRS = [
	{
		cssPath: path.join(rootDir, 'userstyles/google-search-tweaks/google-search-tweaks.user.css'),
		jsPath: path.join(rootDir, 'userscripts/google-search-tweaks/google-search-tweaks.user.js')
	},
	{
		cssPath: path.join(rootDir, 'userstyles/google-tools-sidebar/google-tools-sidebar.user.css'),
		jsPath: path.join(rootDir, 'userscripts/google-tools-sidebar/google-tools-sidebar.user.js')
	}
];

const BEGIN_MARKER = '// BEGIN:SYNCED_CSS';
const END_MARKER = '// END:SYNCED_CSS';

/**
 * Extract the CSS body inside the top-level `@-moz-document ... { ... }` block
 * and dedent one leading tab per line so it embeds cleanly inside a JS template literal.
 * @param {string} userCss
 */
function extractInnerCss(userCss) {
	const headerMatch = /^[ \t]*@-moz-document[^\n{]*\s*\{/m.exec(userCss);
	if (!headerMatch) {
		throw new Error('Could not locate @-moz-document block in UserStyle.');
	}

	const startIdx = headerMatch.index + headerMatch[0].length;
	let depth = 1;
	let endIdx = -1;
	let inComment = false;
	let quote = '';
	for (let i = startIdx; i < userCss.length; i += 1) {
		const ch = userCss[i];
		if (inComment) {
			if (ch === '*' && userCss[i + 1] === '/') {
				inComment = false;
				i += 1;
			}
			continue;
		}
		if (quote) {
			if (ch === '\\') {
				i += 1;
			} else if (ch === quote) {
				quote = '';
			}
			continue;
		}
		if (ch === '/' && userCss[i + 1] === '*') {
			inComment = true;
			i += 1;
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			continue;
		}
		if (ch === '{') depth += 1;
		else if (ch === '}') {
			depth -= 1;
			if (depth === 0) {
				endIdx = i;
				break;
			}
		}
	}
	if (endIdx === -1) {
		throw new Error('Unclosed @-moz-document block in UserStyle.');
	}

	const rawBody = userCss
		.slice(startIdx, endIdx)
		.replace(/^\r?\n/, '')
		.replace(/\r?\n\s*$/, '');
	const dedented = rawBody
		.split(/\r?\n/)
		.map((line) => (line.startsWith('\t') ? line.slice(1) : line))
		.join('\n');

	return dedented;
}

/**
 * Escape characters that would break a JS template literal.
 * @param {string} css
 */
function escapeTemplateLiteral(css) {
	return css.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}

const checkOnly = process.argv.includes('--check');
let outOfSync = false;

for (const { cssPath, jsPath } of PAIRS) {
	const [userCss, userJs] = await Promise.all([
		readFile(cssPath, 'utf8'),
		readFile(jsPath, 'utf8')
	]);

	const beginIdx = userJs.indexOf(BEGIN_MARKER);
	const endIdx = userJs.indexOf(END_MARKER);
	if (beginIdx === -1 || endIdx === -1 || endIdx < beginIdx) {
		throw new Error(`Missing ${BEGIN_MARKER} / ${END_MARKER} markers in ${jsPath}`);
	}

	const lineStart = userJs.lastIndexOf('\n', beginIdx) + 1;
	const indent = userJs.slice(lineStart, beginIdx);
	const innerCss = extractInnerCss(userCss);
	const escapedCss = escapeTemplateLiteral(innerCss);

	const replacement = `${BEGIN_MARKER}\n${indent}const BASE_CSS = \`\n${escapedCss}\n\`;\n${indent}${END_MARKER}`;
	const nextJs = userJs.slice(0, beginIdx) + replacement + userJs.slice(endIdx + END_MARKER.length);

	if (nextJs !== userJs) {
		if (checkOnly) {
			console.error(`Out of sync: ${path.relative(rootDir, jsPath)}`);
			outOfSync = true;
		} else {
			await writeFile(jsPath, nextJs, 'utf8');
			console.log(`Synced CSS into ${path.relative(rootDir, jsPath)}`);
		}
	} else {
		console.log(`Up to date: ${path.relative(rootDir, jsPath)}`);
	}
}

if (outOfSync) {
	process.exitCode = 1;
}
