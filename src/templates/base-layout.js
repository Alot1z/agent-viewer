import { escapeHtml } from "../utils/html-escape.js";

function inlineThemeScript() {
	return `<script>
(function(){var t=null;try{t=localStorage.getItem('agent-viewer-theme')}catch(e){}if(!t){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'}document.documentElement.dataset.theme=t})();
</script>`;
}

/**
 * Render the full HTML page layout.
 * @param {{
 *   title: string,
 *   workspaceName: string,
 *   activeTab: string,
 *   contentHtml: string,
 *   warningsHtml?: string,
 *   dataScript?: string,
 *   assetPrefix?: string
 * }} props
 * @returns {string} Complete HTML document
 */
export function BaseLayout({
	title,
	workspaceName,
	activeTab = "overview",
	contentHtml,
	warningsHtml = "",
	dataScript = "",
	assetPrefix = "/",
}) {
	const tabs = [
		{ key: "overview", label: "Overview" },
		{ key: "project", label: "Projects" },
		{ key: "plans", label: "Plans" },
		{ key: "activity", label: "Activity" },
		{ key: "catalog", label: "Catalog" },
	];
	const tabHtml = tabs
		.map(
			(tab) =>
				`<button class="lens-tabs__tab${activeTab === tab.key ? " lens-tabs__tab--active" : ""}" role="tab" aria-selected="${activeTab === tab.key}" data-tab="${tab.key}">${tab.label}</button>`,
		)
		.join("\n");

	return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>${escapeHtml(title || "Agent Viewer")}</title>
	${inlineThemeScript()}
	<link rel="stylesheet" href="${assetPrefix}styles.css">
</head>
<body>
	<div class="sticky-top">
		<header class="header-bar" role="banner">
			<a href="#overview" class="header-bar__logo" id="home-link" title="Overview">
				<span class="header-bar__icon" aria-hidden="true">&#9635;</span>
				<span class="header-bar__title">Agent Viewer</span>
				<span class="header-bar__workspace">${escapeHtml(workspaceName || "")}</span>
			</a>
			<button class="header-bar__search" id="search-trigger" aria-label="Search (Ctrl+K)" title="Search (Ctrl+K)">
				<svg class="header-bar__search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
				<span class="header-bar__search-text">Search projects, plans, units...</span>
				<kbd class="header-bar__shortcut">Ctrl+K</kbd>
			</button>
			<button class="header-bar__theme" id="theme-toggle" aria-label="Toggle theme" title="Toggle theme">
				<svg class="header-bar__theme-icon header-bar__theme-icon--sun" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
				<svg class="header-bar__theme-icon header-bar__theme-icon--moon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
			</button>
		</header>
		<nav class="lens-tabs" role="tablist" aria-label="Views">
			${tabHtml}
		</nav>
	</div>
	${warningsHtml}
	<div class="app-layout">
		<main class="app-layout__main" id="main">
			${contentHtml}
		</main>
	</div>
	<div class="search-modal" id="search-modal" role="dialog" aria-modal="true" aria-label="Search" hidden>
		<div class="search-modal__backdrop"></div>
		<div class="search-modal__content">
			<input class="search-modal__input" id="search-input" type="text" placeholder="Search projects, reports, plans, units, agents, skills..." autocomplete="off" />
			<div class="search-modal__results" id="search-results" role="listbox"></div>
			<div class="search-modal__footer">
				<span>ESC to close</span>
				<span>Enter to open the first match</span>
			</div>
		</div>
	</div>
	${dataScript}
	<script src="${assetPrefix}client.js"></script>
</body>
</html>`;
}
