/* Agent Viewer client.js - routing, search, theme, live reload */
(() => {
	const details = window.__AGENT_VIEWER_DETAILS__ || {};
	const searchItems = window.__AGENT_VIEWER_SEARCH__ || [];
	const staticMode = window.__AGENT_VIEWER_STATIC__ === true || location.protocol === "file:";
	const VIEW_IDS = {
		overview: "overview-view",
		project: "project-view",
		plans: "plans-view",
		activity: "activity-view",
		catalog: "catalog-view",
	};
	const TYPE_LABELS = {
		project: "Projects",
		report: "Reports",
		plan: "Plans",
		unit: "Plan units",
		agent: "Agents",
		skill: "Skills",
		workflow: "Workflows",
	};

	function escapeText(str) {
		const div = document.createElement("div");
		div.textContent = str == null ? "" : String(str);
		return div.innerHTML;
	}

	function escapeAttr(str) {
		return escapeText(str).replace(/"/g, "&quot;");
	}

	function parseHash() {
		const raw = (location.hash || "").replace(/^#\/?/, "");
		if (!raw) return { view: "overview", parts: [] };
		const rawParts = raw.split("/");
		const parts = rawParts.map((part) => {
			try {
				return decodeURIComponent(part);
			} catch {
				return part;
			}
		});
		return { view: parts[0] || "overview", parts: parts.slice(1) };
	}

	function setVisible(id, visible) {
		const el = document.getElementById(id);
		if (el) el.hidden = !visible;
	}

	function renderDetail(container, key, missingText) {
		if (!container) return;
		const html = details[key];
		if (!html) {
			container.innerHTML = `<div class="empty-state"><h2>No data yet</h2><p>${escapeText(missingText)}</p></div>`;
			return;
		}
		container.innerHTML = html;
	}

	function onHashChange() {
		const route = parseHash();
		const view = VIEW_IDS[route.view] ? route.view : "overview";

		for (const key of Object.keys(VIEW_IDS)) {
			setVisible(VIEW_IDS[key], key === view);
		}

		for (const tab of document.querySelectorAll(".lens-tabs__tab")) {
			const active = tab.dataset.tab === view;
			tab.classList.toggle("lens-tabs__tab--active", active);
			tab.setAttribute("aria-selected", String(active));
		}

		if (view === "project") {
			const projectId = route.parts[0];
			const index = document.getElementById("project-index");
			const detail = document.getElementById("project-dashboard");
			if (projectId) {
				if (index) index.hidden = true;
				if (detail) {
					detail.hidden = false;
					renderDetail(
						detail,
						`project:${projectId}`,
						"This project was not found in the workspace.",
					);
				}
				const docKey = route.parts[1];
				if (docKey) {
					setTimeout(() => {
						const target = document.getElementById(`doc-${docKey}`);
						if (target?.scrollIntoView) {
							target.scrollIntoView({ behavior: "smooth", block: "start" });
						}
					}, 30);
				}
			} else {
				if (index) index.hidden = false;
				if (detail) {
					detail.hidden = true;
					detail.innerHTML = "";
				}
			}
		}

		if (view === "plans") {
			const planBox = document.getElementById("plan-detail");
			if (planBox) {
				let key = null;
				if (route.parts.length >= 3) {
					if (route.parts[1] === "file") {
						key = `planfile:${route.parts[0]}:${route.parts[2]}`;
					} else {
						key = `plan:${route.parts[0]}:${route.parts[1]}:${route.parts[2]}`;
					}
				}
				if (key) {
					planBox.hidden = false;
					renderDetail(planBox, key, "This plan item was not found.");
				} else {
					planBox.hidden = true;
					planBox.innerHTML = "";
				}
			}
		}

		if (view === "catalog") {
			const catalogBox = document.getElementById("catalog-detail");
			const catalogId = route.parts[0];
			if (catalogBox) {
				if (catalogId) {
					catalogBox.hidden = false;
					renderDetail(catalogBox, `catalog:${catalogId}`, "This catalog item was not found.");
				} else {
					catalogBox.hidden = true;
					catalogBox.innerHTML = "";
				}
			}
		}
	}

	function toggleTheme() {
		const current = document.documentElement.dataset.theme;
		const next = current === "dark" ? "light" : "dark";
		document.documentElement.dataset.theme = next;
		try {
			localStorage.setItem("agent-viewer-theme", next);
		} catch {
			/* ignore storage errors */
		}
	}

	function openSearch() {
		const modal = document.getElementById("search-modal");
		const input = document.getElementById("search-input");
		if (modal) modal.hidden = false;
		if (input) {
			input.value = "";
			input.focus();
		}
		const results = document.getElementById("search-results");
		if (results) results.innerHTML = "";
	}

	function closeSearch() {
		const modal = document.getElementById("search-modal");
		if (modal) modal.hidden = true;
	}

	function fuzzyScore(query, text) {
		const q = String(query || "").toLowerCase();
		const t = String(text || "").toLowerCase();
		if (!q) return 0;
		if (!t) return -1;
		const direct = t.indexOf(q);
		if (direct !== -1) {
			return 100 + (t.indexOf(q) === 0 ? 20 : 0) - Math.min(direct, 80) * 0.2;
		}
		let qi = 0;
		let last = -1;
		let gaps = 0;
		for (let i = 0; i < t.length && qi < q.length; i++) {
			if (t.charAt(i) === q.charAt(qi)) {
				if (last !== -1) gaps += i - last - 1;
				last = i;
				qi++;
			}
		}
		if (qi < q.length) return -1;
		return 40 - gaps * 0.5 - Math.min(t.length, 400) * 0.01;
	}

	function handleSearch(query) {
		const results = document.getElementById("search-results");
		if (!results) return;
		if (!query || query.length < 2) {
			results.innerHTML = "";
			return;
		}

		const matches = [];
		for (const item of searchItems) {
			const score = Math.max(
				fuzzyScore(query, item.title) * 2,
				fuzzyScore(query, item.subtitle || ""),
				fuzzyScore(query, item.text || "") * 0.7,
			);
			if (score >= 0) matches.push({ item, score });
		}

		matches.sort((a, b) => b.score - a.score);

		if (matches.length === 0) {
			results.innerHTML = `<div class="search-modal__no-results">No results found for "${escapeText(query)}"</div>`;
			return;
		}

		const grouped = {};
		const order = [];
		for (const match of matches.slice(0, 30)) {
			const type = match.item.type || "other";
			if (!grouped[type]) {
				grouped[type] = [];
				order.push(type);
			}
			grouped[type].push(match.item);
		}

		let html = "";
		for (const type of order) {
			html += `<div class="search-modal__group-label">${escapeText(TYPE_LABELS[type] || type)}</div>`;
			for (const item of grouped[type]) {
				html += `<a class="search-modal__result" href="${escapeAttr(item.route)}"><span class="search-modal__result-title">${escapeText(item.title)}</span><span class="search-modal__result-type">${escapeText(item.subtitle || "")}</span></a>`;
			}
		}
		results.innerHTML = html;
	}

	function initPlanFilter() {
		const input = document.getElementById("plan-filter");
		if (!input) return;
		input.addEventListener("input", function () {
			const query = this.value.trim().toLowerCase();
			for (const row of document.querySelectorAll(".unit-table tbody tr[data-unit-search]")) {
				const text = row.getAttribute("data-unit-search") || "";
				row.hidden = query !== "" && text.indexOf(query) === -1;
			}
		});
	}

	function initWebSocket() {
		if (staticMode) return;
		if (location.protocol === "file:") return;
		const protocol = location.protocol === "https:" ? "wss:" : "ws:";
		const wsUrl = `${protocol}//${location.host}`;

		function connect() {
			let ws;
			try {
				ws = new WebSocket(wsUrl);
			} catch {
				return;
			}

			ws.onmessage = (event) => {
				try {
					const data = JSON.parse(event.data);
					if (data.type === "file-changed") location.reload();
				} catch {
					/* ignore parse errors */
				}
			};

			ws.onclose = () => {
				setTimeout(connect, 2000);
			};

			ws.onerror = () => {
				ws.close();
			};
		}

		connect();
	}

	document.addEventListener("DOMContentLoaded", () => {
		if (!location.hash) location.hash = "#overview";
		onHashChange();
		window.addEventListener("hashchange", onHashChange);

		for (const tab of document.querySelectorAll(".lens-tabs__tab")) {
			tab.addEventListener("click", function () {
				location.hash = `#${this.dataset.tab}`;
			});
		}

		const themeBtn = document.getElementById("theme-toggle");
		if (themeBtn) themeBtn.addEventListener("click", toggleTheme);

		const searchTrigger = document.getElementById("search-trigger");
		if (searchTrigger) searchTrigger.addEventListener("click", openSearch);

		const searchInput = document.getElementById("search-input");
		if (searchInput) {
			searchInput.addEventListener("input", function () {
				handleSearch(this.value);
			});
			searchInput.addEventListener("keydown", (event) => {
				if (event.key === "Enter") {
					const first = document.querySelector("#search-results .search-modal__result");
					if (first) {
						event.preventDefault();
						first.click();
					}
				}
			});
		}

		const backdrop = document.querySelector(".search-modal__backdrop");
		if (backdrop) backdrop.addEventListener("click", closeSearch);

		const searchResults = document.getElementById("search-results");
		if (searchResults) {
			searchResults.addEventListener("click", (event) => {
				const result = event.target.closest(".search-modal__result");
				if (!result) return;
				const href = result.getAttribute("href");
				closeSearch();
				if (href && location.hash === href) onHashChange();
			});
		}

		document.addEventListener("keydown", (event) => {
			if ((event.ctrlKey || event.metaKey) && event.key === "k") {
				event.preventDefault();
				openSearch();
			}
			if (event.key === "Escape") closeSearch();
		});

		initPlanFilter();
		initWebSocket();
	});
})();
