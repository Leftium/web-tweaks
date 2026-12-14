<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Web Tweaks — Userscripts by Leftium</title>
	<meta
		name="description"
		content="Focused browser userscripts by Leftium for Google Search, YouTube, and the web."
	/>
</svelte:head>

<div class="page">
	<header class="hero">
		<div class="hero-top">
			<h1>Web Tweaks</h1>
			<a class="repo-link" href={data.repoUrl} target="_blank" rel="external noopener noreferrer">
				GitHub
			</a>
		</div>
		<p class="subtitle">
			Focused browser userscripts by Leftium. Install directly below using a userscript manager such
			as <a href="https://violentmonkey.github.io/">Violentmonkey</a> or
			<a href="https://www.tampermonkey.net/">Tampermonkey</a>.
		</p>
	</header>

	<main>
		<ul class="script-list">
			{#each data.scripts as script (script.slug)}
				<li class="card">
					<div class="card-header">
						<h2>{script.name}</h2>
						<div class="badges">
							{#each script.sites as site (site)}
								<span class="badge site">{site}</span>
							{/each}
							<span class="badge version">v{script.version}</span>
						</div>
					</div>

					<p class="description">{script.description}</p>

					<div class="actions">
						<a class="btn primary" href={script.installUrl} rel="external">Install userscript</a>
						{#if script.greasyforkUrl}
							<a
								class="btn secondary"
								href={script.greasyforkUrl}
								target="_blank"
								rel="external noopener noreferrer"
							>
								GreasyFork
							</a>
						{/if}
						<a
							class="btn secondary"
							href={script.sourceUrl}
							target="_blank"
							rel="external noopener noreferrer"
						>
							Source
						</a>
					</div>
				</li>
			{/each}
		</ul>
	</main>

	<footer>
		<p>
			<a href={data.repoUrl} target="_blank" rel="external noopener noreferrer">
				Leftium/web-tweaks
			</a>
			· MIT License
		</p>
	</footer>
</div>

<style>
	:global(:root) {
		--bg-light: #fafafa;
		--bg-dark: #111214;
		--surface-light: #ffffff;
		--surface-dark: #181a1f;
		--border-light: #e4e4e7;
		--border-dark: #2a2d35;
		--text-light: #18181b;
		--text-dark: #f4f4f5;
		--muted-light: #52525b;
		--muted-dark: #a1a1aa;
		--accent-light: #1d4ed8;
		--accent-dark: #60a5fa;
		--accent-hover-light: #1e40af;
		--accent-hover-dark: #93c5fd;
		--accent-text-light: #ffffff;
		--accent-text-dark: #0b1120;
		--badge-bg-light: #f4f4f5;
		--badge-bg-dark: #23262e;

		--bg: var(--bg-light);
		--surface: var(--surface-light);
		--border: var(--border-light);
		--text: var(--text-light);
		--muted: var(--muted-light);
		--accent: var(--accent-light);
		--accent-hover: var(--accent-hover-light);
		--accent-text: var(--accent-text-light);
		--badge-bg: var(--badge-bg-light);

		@media (prefers-color-scheme: dark) {
			--bg: var(--bg-dark);
			--surface: var(--surface-dark);
			--border: var(--border-dark);
			--text: var(--text-dark);
			--muted: var(--muted-dark);
			--accent: var(--accent-dark);
			--accent-hover: var(--accent-hover-dark);
			--accent-text: var(--accent-text-dark);
			--badge-bg: var(--badge-bg-dark);
		}

		@supports (color: light-dark(white, black)) {
			--bg: light-dark(var(--bg-light), var(--bg-dark));
			--surface: light-dark(var(--surface-light), var(--surface-dark));
			--border: light-dark(var(--border-light), var(--border-dark));
			--text: light-dark(var(--text-light), var(--text-dark));
			--muted: light-dark(var(--muted-light), var(--muted-dark));
			--accent: light-dark(var(--accent-light), var(--accent-dark));
			--accent-hover: light-dark(var(--accent-hover-light), var(--accent-hover-dark));
			--accent-text: light-dark(var(--accent-text-light), var(--accent-text-dark));
			--badge-bg: light-dark(var(--badge-bg-light), var(--badge-bg-dark));
		}

		color-scheme: light dark;
		accent-color: var(--accent);
	}

	:global(body) {
		margin: 0;
		background: var(--bg);
		color: var(--text);
		font-family:
			system-ui,
			-apple-system,
			BlinkMacSystemFont,
			'Segoe UI',
			Roboto,
			sans-serif;
		line-height: 1.55;
		-webkit-font-smoothing: antialiased;
	}

	.page {
		max-width: 46rem;
		margin: 0 auto;
		padding: 3rem 1.25rem 2.5rem;
	}

	.hero {
		margin-bottom: 2.25rem;
	}

	.hero-top {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
	}

	h1 {
		margin: 0;
		font-size: 1.85rem;
		font-weight: 700;
		letter-spacing: -0.02em;
	}

	.repo-link {
		color: var(--muted);
		font-size: 0.925rem;
		text-decoration: none;
	}

	.repo-link:hover {
		color: var(--text);
		text-decoration: underline;
	}

	.subtitle {
		margin: 0.65rem 0 0;
		color: var(--muted);
		font-size: 0.975rem;
	}

	.subtitle a {
		color: var(--accent);
		text-decoration: none;
	}

	.subtitle a:hover {
		text-decoration: underline;
	}

	.script-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 1rem;
	}

	.card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 10px;
		padding: 1.25rem 1.35rem;
	}

	.card-header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 0.75rem;
	}

	h2 {
		margin: 0;
		font-size: 1.125rem;
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.badges {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}

	.badge {
		background: var(--badge-bg);
		color: var(--muted);
		font-size: 0.78rem;
		font-weight: 500;
		padding: 0.15rem 0.5rem;
		border-radius: 999px;
		font-variant-numeric: tabular-nums;
	}

	.description {
		margin: 0.65rem 0 1rem;
		color: var(--muted);
		font-size: 0.94rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
	}

	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.45rem 0.9rem;
		border-radius: 7px;
		font-size: 0.875rem;
		font-weight: 500;
		text-decoration: none;
		transition:
			background-color 120ms ease,
			border-color 120ms ease;
	}

	.btn.primary {
		background: var(--accent);
		color: var(--accent-text);
	}

	.btn.primary:hover {
		background: var(--accent-hover);
	}

	.btn.secondary {
		border: 1px solid var(--border);
		color: var(--text);
		background: transparent;
	}

	.btn.secondary:hover {
		background: var(--badge-bg);
	}

	.btn:focus-visible,
	a:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	footer {
		margin-top: 2.75rem;
		padding-top: 1.25rem;
		border-top: 1px solid var(--border);
		color: var(--muted);
		font-size: 0.85rem;
	}

	footer p {
		margin: 0;
	}

	footer a {
		color: var(--muted);
		text-decoration: none;
	}

	footer a:hover {
		color: var(--text);
		text-decoration: underline;
	}
</style>
