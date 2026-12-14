import { watch } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import {
	DEFAULT_BRANCH,
	DEFAULT_REPO,
	discoverUserscripts,
	renderUserScriptBanner,
	rewriteReadmeImageUrls,
	type DiscoveredUserscript
} from './userscripts-lib.ts';

export interface BuildUserscriptsOptions {
	userscriptsDir: string;
	outDir: string;
	repo?: string;
	branch?: string;
}

export interface BuildUserscriptsResult {
	scripts: DiscoveredUserscript[];
	writtenFiles: string[];
}

export async function buildUserscript(
	script: DiscoveredUserscript,
	options: { outDir: string; repo?: string; branch?: string }
): Promise<string[]> {
	const written: string[] = [];
	const outJsPath = path.join(options.outDir, `${script.slug}.user.js`);

	if (script.mode === 'ts') {
		const banner = `${renderUserScriptBanner(script.meta)}\n`;
		await build({
			configFile: false,
			root: script.dir,
			publicDir: false,
			logLevel: 'warn',
			build: {
				emptyOutDir: false,
				outDir: options.outDir,
				minify: false,
				sourcemap: false,
				target: 'esnext',
				rolldownOptions: {
					input: script.entryPath,
					output: {
						format: 'iife',
						entryFileNames: `${script.slug}.user.js`,
						banner,
						intro: "'use strict';"
					}
				}
			}
		});
		written.push(outJsPath);
	} else {
		await fs.copyFile(script.entryPath, outJsPath);
		written.push(outJsPath);
	}

	if (script.readmePath) {
		const rawReadme = await fs.readFile(script.readmePath, 'utf8');
		const rewritten = rewriteReadmeImageUrls(rawReadme, {
			slug: script.slug,
			repo: options.repo ?? DEFAULT_REPO,
			branch: options.branch ?? DEFAULT_BRANCH
		});
		const outMdPath = path.join(options.outDir, `${script.slug}.md`);
		await fs.writeFile(outMdPath, rewritten, 'utf8');
		written.push(outMdPath);
	}

	return written;
}

export async function buildAllUserscripts(
	options: BuildUserscriptsOptions
): Promise<BuildUserscriptsResult> {
	const scripts = await discoverUserscripts(options.userscriptsDir);
	const stageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'web-tweaks-build-'));

	try {
		const expectedNames = new Set<string>();
		for (const script of scripts) {
			const files = await buildUserscript(script, {
				outDir: stageDir,
				repo: options.repo,
				branch: options.branch
			});
			for (const file of files) {
				expectedNames.add(path.basename(file));
			}
		}

		// Catch accidental extra emissions (e.g. non-inlined assets)
		const emittedEntries = await fs.readdir(stageDir);
		const unexpected = emittedEntries.filter((name) => !expectedNames.has(name));
		if (unexpected.length > 0) {
			throw new Error(
				`Unexpected build artifacts emitted: ${unexpected.join(', ')}. ` +
					'Import assets inline (e.g. "?raw") so userscripts stay single-file.'
			);
		}

		await fs.mkdir(options.outDir, { recursive: true });

		// Copy freshly built files into outDir, then prune stale files
		const sortedNames = [...expectedNames].sort();
		const writtenFiles = await Promise.all(
			sortedNames.map(async (name) => {
				const destPath = path.join(options.outDir, name);
				await fs.copyFile(path.join(stageDir, name), destPath);
				return destPath;
			})
		);

		const existingEntries = await fs.readdir(options.outDir);
		await Promise.all(
			existingEntries
				.filter((name) => !expectedNames.has(name))
				.map((name) => fs.rm(path.join(options.outDir, name), { recursive: true, force: true }))
		);

		return { scripts, writtenFiles };
	} finally {
		await fs.rm(stageDir, { recursive: true, force: true });
	}
}

async function runCli(): Promise<void> {
	const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
	const userscriptsDir = path.join(rootDir, 'userscripts');
	const outDir = path.join(rootDir, 'static', 'userscripts');
	const watchMode = process.argv.includes('--watch');

	const runBuild = async (): Promise<void> => {
		const start = performance.now();
		const { scripts } = await buildAllUserscripts({ userscriptsDir, outDir });
		const elapsed = Math.round(performance.now() - start);
		const summary = scripts.map((s) => `${s.slug} (${s.mode})`).join(', ');
		console.log(`Built ${scripts.length} userscripts in ${elapsed}ms: ${summary}`);
	};

	await runBuild();

	if (!watchMode) return;

	console.log(`Watching ${path.relative(rootDir, userscriptsDir)} for changes...`);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let running = false;
	let pending = false;

	const trigger = (): void => {
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => {
			if (running) {
				pending = true;
				return;
			}
			running = true;
			void runBuild()
				.catch((err: unknown) => {
					console.error('Userscript build failed:', err);
				})
				.finally(() => {
					running = false;
					if (pending) {
						pending = false;
						trigger();
					}
				});
		}, 100);
	};

	const watcher = watch(userscriptsDir, { recursive: true }, (_event, filename) => {
		if (typeof filename === 'string') {
			const base = path.basename(filename);
			if (base === '.DS_Store' || /\.(?:test|spec)\.[jt]s$/.test(base)) {
				return;
			}
		}
		trigger();
	});

	const shutdown = (): void => {
		if (timer) clearTimeout(timer);
		watcher.close();
		process.exit(0);
	};

	process.on('SIGINT', shutdown);
	process.on('SIGTERM', shutdown);
}

const isMainModule =
	process.argv[1] !== undefined &&
	path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
	await runCli();
}
