import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildAllUserscripts } from './build-userscripts.ts';
import {
	discoverUserscripts,
	parseUserScriptBanner,
	renderUserScriptBanner,
	rewriteReadmeImageUrls
} from './userscripts-lib.ts';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'web-tweaks-test-'));
	tempDirs.push(dir);
	return dir;
}

afterEach(async () => {
	await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('parseUserScriptBanner', () => {
	it('parses single, repeated, and boolean directives', () => {
		const source = `// ==UserScript==
// @name         Example Script
// @version      1.2.3
// @description  Does something useful.
// @match        https://example.com/*
// @match        https://other.example.com/*
// @noframes
// @grant        none
// ==/UserScript==

console.log('hi');`;

		const meta = parseUserScriptBanner(source);
		expect(meta).toEqual({
			name: 'Example Script',
			version: '1.2.3',
			description: 'Does something useful.',
			match: ['https://example.com/*', 'https://other.example.com/*'],
			noframes: true,
			grant: ['none']
		});
	});
});

describe('renderUserScriptBanner', () => {
	it('renders ordered aligned metadata lines', () => {
		const banner = renderUserScriptBanner({
			name: 'Demo Tweaks',
			namespace: 'Leftium.com',
			author: 'Leftium',
			version: '0.1.0',
			description: 'Demo description',
			license: 'MIT',
			match: ['https://example.com/*'],
			noframes: true,
			'run-at': 'document-start',
			grant: 'none'
		});

		expect(banner).toBe(
			[
				'// ==UserScript==',
				'// @name         Demo Tweaks',
				'// @namespace    Leftium.com',
				'// @author       Leftium',
				'// @version      0.1.0',
				'// @description  Demo description',
				'// @license      MIT',
				'// @match        https://example.com/*',
				'// @noframes',
				'// @run-at       document-start',
				'// @grant        none',
				'// ==/UserScript=='
			].join('\n')
		);
	});

	it('rejects downloadURL and updateURL for GreasyFork compliance', () => {
		expect(() =>
			renderUserScriptBanner({
				name: 'Bad Script',
				version: '1.0.0',
				description: 'Test',
				downloadURL: 'https://example.com/script.user.js'
			})
		).toThrow(/Disallowed metadata key "@downloadURL"/);
	});

	it('rejects multiline metadata values and ignores false boolean flags for padding', () => {
		expect(() =>
			renderUserScriptBanner({
				name: 'Line1\nLine2',
				version: '1.0.0',
				description: 'Test'
			})
		).toThrow(/must not contain newlines/);

		const banner = renderUserScriptBanner({
			name: 'Demo',
			version: '1.0.0',
			description: 'Short',
			veryLongDisabledFlag: false
		});
		expect(banner).toContain('// @name         Demo');
		expect(banner).not.toContain('veryLongDisabledFlag');
	});
});

describe('rewriteReadmeImageUrls', () => {
	it('rewrites relative Markdown and HTML images while preserving absolute URLs and code fences', () => {
		const md = [
			'# Demo',
			'![Local](./preview.png)',
			'![Nested](images/shot.webp "Preview")',
			'![Remote](https://cdn.example.com/pic.png)',
			'![Escaping](../../../outside.png)',
			'<img src="./banner.jpg" alt="Banner" />',
			'<img src="data:image/svg+xml;base64,abc" alt="Inline" />',
			'Inline code: `![Inline](./ignored.png)`',
			'```md',
			'![Example](./example-in-code.png)',
			'<img src="./example-in-code.jpg" />',
			'```'
		].join('\n');

		const out = rewriteReadmeImageUrls(md, { slug: 'demo-script' });

		expect(out).toBe(
			[
				'# Demo',
				'![Local](https://raw.githubusercontent.com/Leftium/web-tweaks/main/userscripts/demo-script/preview.png)',
				'![Nested](https://raw.githubusercontent.com/Leftium/web-tweaks/main/userscripts/demo-script/images/shot.webp "Preview")',
				'![Remote](https://cdn.example.com/pic.png)',
				'![Escaping](../../../outside.png)',
				'<img src="https://raw.githubusercontent.com/Leftium/web-tweaks/main/userscripts/demo-script/banner.jpg" alt="Banner" />',
				'<img src="data:image/svg+xml;base64,abc" alt="Inline" />',
				'Inline code: `![Inline](./ignored.png)`',
				'```md',
				'![Example](./example-in-code.png)',
				'<img src="./example-in-code.jpg" />',
				'```'
			].join('\n')
		);
	});
});

describe('buildAllUserscripts', () => {
	it('bundles TS scripts (with raw CSS) and copies JS passthrough scripts + rewritten READMEs', async () => {
		const root = await makeTempDir();
		const userscriptsDir = path.join(root, 'userscripts');
		const outDir = path.join(root, 'out');

		// 1. TS userscript with CSS ?raw import and README
		const tsDir = path.join(userscriptsDir, 'alpha-ts');
		await fs.mkdir(path.join(tsDir, 'src'), { recursive: true });
		await fs.writeFile(
			path.join(tsDir, 'meta.ts'),
			`export default {
	name: 'Alpha TS',
	version: '1.0.0',
	description: 'TypeScript fixture',
	match: 'https://example.com/*',
	grant: 'none'
};\n`
		);
		await fs.writeFile(path.join(tsDir, 'src', 'styles.css'), 'body { color: red; }\n');
		await fs.writeFile(
			path.join(tsDir, 'src', 'index.ts'),
			`import css from './styles.css?raw';
const el = document.createElement('style');
el.textContent = css;
document.head.append(el);\n`
		);
		await fs.writeFile(path.join(tsDir, 'README.md'), '# Alpha\n\n![Shot](./shot.png)\n');

		// 2. Legacy JS passthrough userscript
		const jsDir = path.join(userscriptsDir, 'beta-js');
		await fs.mkdir(jsDir, { recursive: true });
		const legacySource = `// ==UserScript==
// @name         Beta JS
// @version      0.2.0
// @description  Legacy fixture
// @match        https://example.org/*
// @grant        none
// ==/UserScript==

(function () {
	'use strict';
	console.log('beta');
})();
`;
		await fs.writeFile(path.join(jsDir, 'beta-js.user.js'), legacySource);

		// 3. Shared directory should be ignored
		await fs.mkdir(path.join(userscriptsDir, 'shared'), { recursive: true });
		await fs.writeFile(path.join(userscriptsDir, 'shared', 'helper.ts'), 'export const x = 1;\n');

		const discovered = await discoverUserscripts(userscriptsDir);
		expect(discovered.map((s) => `${s.slug}:${s.mode}`)).toEqual(['alpha-ts:ts', 'beta-js:js']);

		const result = await buildAllUserscripts({ userscriptsDir, outDir });
		expect(result.scripts).toHaveLength(2);

		const tsBuilt = await fs.readFile(path.join(outDir, 'alpha-ts.user.js'), 'utf8');
		expect(tsBuilt).toContain('// ==UserScript==');
		expect(tsBuilt).toContain('// @name         Alpha TS');
		expect(tsBuilt).toContain('body { color: red; }');
		expect(tsBuilt).toContain('(function()');
		expect(tsBuilt).toMatch(/['"]use strict['"];/);

		const tsReadme = await fs.readFile(path.join(outDir, 'alpha-ts.md'), 'utf8');
		expect(tsReadme).toContain(
			'https://raw.githubusercontent.com/Leftium/web-tweaks/main/userscripts/alpha-ts/shot.png'
		);

		const jsBuilt = await fs.readFile(path.join(outDir, 'beta-js.user.js'), 'utf8');
		expect(jsBuilt).toBe(legacySource);

		// Verify stale files are pruned on subsequent builds and previous output stays intact on failure
		await fs.writeFile(path.join(outDir, 'stale.user.js'), 'stale');
		await buildAllUserscripts({ userscriptsDir, outDir });
		await expect(fs.access(path.join(outDir, 'stale.user.js'))).rejects.toThrow();

		await fs.writeFile(path.join(tsDir, 'src', 'index.ts'), 'const broken = ;\n');
		await expect(buildAllUserscripts({ userscriptsDir, outDir })).rejects.toThrow();
		// Previous good build remains untouched after failed rebuild
		expect(await fs.readFile(path.join(outDir, 'beta-js.user.js'), 'utf8')).toBe(legacySource);
		// Reject dual src/index.ts + legacy .user.js in the same folder
		await fs.writeFile(path.join(tsDir, 'alpha-ts.user.js'), legacySource);
		await expect(discoverUserscripts(userscriptsDir)).rejects.toThrow(
			/has both src\/index\.ts and legacy alpha-ts\.user\.js/
		);
	});
});
