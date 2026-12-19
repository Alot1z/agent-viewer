const invoke = window.__TAURI__?.core?.invoke;
const isTauri = !!invoke;

let model = null;
let view = "overview";
let selectedProjectId = null;
let overviewSort = { key: "name", dir: "asc" };
let theme =
	localStorage.getItem("agent-viewer-theme") ||
	(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
document.documentElement.dataset.theme = theme;

function $(id) {
	return document.getElementById(id);
}
function toast(message, kind = "info") {
	let root = $("toast-root");
	if (!root) {
		root = document.createElement("div");
		root.id = "toast-root";
		root.className = "toast-root";
		document.body.appendChild(root);
	}
	const el = document.createElement("div");
	el.className = `toast toast--${kind}`;
	el.textContent = message;
	root.appendChild(el);
	setTimeout(() => {
		el.classList.add("toast--hide");
		setTimeout(() => el.remove(), 200);
	}, 2600);
}
function esc(v) {
	const d = document.createElement("div");
	d.textContent = v == null ? "" : String(v);
	return d.innerHTML;
}

async function loadModel(workspace) {
	if (isTauri) {
		const json = await invoke("load_model", { workspace });
		return JSON.parse(json);
	}
	const res = await fetch("/api/model");
	return await res.json();
}

function setView(next) {
	view = next;
	document
		.querySelectorAll(".nav-item")
		.forEach((b) => b.classList.toggle("active", b.dataset.view === next));
	render();
}

function render() {
	if (!model) return;
	$("workspace-name").textContent = model.name || "Workspace";
	$("crumbs").textContent = view.charAt(0).toUpperCase() + view.slice(1);
	$("status-left").textContent = `${model.projects.length} projects`;
	$("status-right").textContent = new Date().toLocaleTimeString();
	renderSidebar();
	const c = $("content");
	c.innerHTML = "";
	const fn =
		{
			overview: renderOverview,
			activity: renderActivity,
			plans: renderPlans,
			project: renderProject,
			catalog: renderCatalog,
			search: renderSearch,
			tasks: renderTaskBoard,
			computers: renderComputers,
		}[view] || renderOverview;
	fn(c);
}

function renderSidebar() {
	const groups = $("sidebar-groups");
	const needs = model.projects.filter((p) => p.status === "blocked" || (p.percent || 0) < 50);
	const working = model.projects.filter((p) => p.status === "active");
	const done = model.projects.filter((p) => p.status === "done");
	const makeGroup = (title, items, dotClass) => {
		const el = document.createElement("div");
		el.className = "group";
		el.innerHTML =
			`<div class="group__title">${esc(title)} <span class="badge">${items.length}</span></div>` +
			items
				.map(
					(p) =>
						`<div class="group__item" data-project="${esc(p.id)}"><span class="dot ${dotClass}"></span> ${esc(p.name)}</div>`,
				)
				.join("");
		el.querySelectorAll("[data-project]").forEach((n) =>
			n.addEventListener("click", () => {
				selectedProjectId = n.dataset.project;
				setView("project");
			}),
		);
		return el;
	};
	groups.innerHTML = "";
	groups.appendChild(makeGroup("Needs me", needs, "dot--blocked"));
	groups.appendChild(makeGroup("Working", working, "dot--active"));
	groups.appendChild(makeGroup("Done", done, "dot--active"));
}

function card(title, body) {
	const d = document.createElement("div");
	d.className = "card";
	d.innerHTML = `<div class="card__title">${esc(title)}</div>${body}`;
	return d;
}

function sortProjects(list) {
  const { key, dir } = overviewSort;
  const factor = dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    let va, vb;
    if (key === "name") { va = (a.name || "").toLowerCase(); vb = (b.name || "").toLowerCase(); }
    else if (key === "status") { va = a.status || ""; vb = b.status || ""; }
    else if (key === "percent") { va = typeof a.percent === "number" ? a.percent : 0; vb = typeof b.percent === "number" ? b.percent : 0; }
    else if (key === "tasks") { va = (a.tasks || []).length; vb = (b.tasks || []).length; }
    else if (key === "reports") { va = Object.values(a.reports || {}).filter((r)=>r.present).length; vb = Object.values(b.reports || {}).filter((r)=>r.present).length; }
    else if (key === "last") { va = a.lastActivity?.at || ""; vb = b.lastActivity?.at || ""; }
    if (va < vb) return -1 * factor;
    if (va > vb) return 1 * factor;
    return 0;
  });
}
function renderOverview(root) {
  if (!model.projects.length) { root.innerHTML = '<div class="empty">No projects yet.</div>'; return; }
  const arrow = (k) => overviewSort.key === k ? (overviewSort.dir === "asc" ? " ↑" : " ↓") : "";
  const projects = sortProjects(model.projects);
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div class="section-head"><div><div class="section-title">Overview</div><div class="section-sub">${model.projects.length} projects in ${esc(model.name || "workspace")}</div></div></div>
    <div class="card" style="padding:0;overflow:hidden">
      <table class="rows">
        <thead><tr>
          <th data-sort="name" style="cursor:pointer">Project${arrow("name")}</th>
          <th data-sort="status" style="cursor:pointer">Status${arrow("status")}</th>
          <th data-sort="percent" style="cursor:pointer">Progress${arrow("percent")}</th>
          <th data-sort="tasks" style="cursor:pointer">Tasks${arrow("tasks")}</th>
          <th data-sort="reports" style="cursor:pointer">Reports${arrow("reports")}</th>
          <th data-sort="last" style="cursor:pointer">Last activity${arrow("last")}</th>
        </tr></thead>
        <tbody>
          ${projects.map((p) => {
            const pct = typeof p.percent === "number" ? p.percent : 0;
            const reports = Object.values(p.reports || {}).filter((r)=>r.present).length;
            const last = p.lastActivity?.at ? new Date(p.lastActivity.at).toLocaleString() : "—";
            return `<tr class="row" data-project="${esc(p.id)}">
              <td><div class="row__name">${esc(p.name)}</div><div class="muted">${esc(p.summary || "No summary yet.")}</div></td>
              <td><span class="status-pill status-pill--${esc(p.status || "unknown")}"><span class="dot ${p.status==="blocked"?"dot--blocked":p.status==="active"?"dot--active":"dot--muted"}"></span>${esc(p.status || "unknown")}</span></td>
              <td style="min-width:140px"><div class="bar"><div class="bar__fill" style="width:${pct}%"></div></div><div class="muted">${pct}%</div></td>
              <td>${(p.tasks||[]).length}</td>
              <td>${reports}/5</td>
              <td class="muted">${esc(last)}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>`;
  wrap.querySelectorAll("[data-project]").forEach((n)=>n.addEventListener("click",()=>{ selectedProjectId=n.dataset.project; setView("project"); }));
  wrap.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (overviewSort.key === key) overviewSort.dir = overviewSort.dir === "asc" ? "desc" : "asc";
      else overviewSort = { key, dir: "asc" };
      render();
    });
  });
  root.appendChild(wrap);
  // default inspector content
  const p = model.projects[0];
  if (p) $("inspector").innerHTML = `<div class="card__title">Workspace</div><div class="muted" style="margin-top:6px">${esc(model.name || "Workspace")}</div><div style="margin-top:10px"><span class="badge">${model.projects.length} projects</span></div><div class="muted" style="margin-top:10px">Select a project row to inspect it.</div>`;
}

function renderActivity(root) {
	const items = model.activity || [];
	if (items.length === 0) {
		root.innerHTML = '<div class="empty">No activity yet.</div>';
		return;
	}
	items.slice(0, 50).forEach((a) => {
		const el = card(
			a.name || "Agent",
			`<div class="muted">${esc(a.projectName)} · ${esc(a.state)}</div><div>${esc(a.task)}</div>`,
		);
		root.appendChild(el);
	});
}

function renderPlans(root) {
	const projects = selectedProjectId
		? model.projects.filter((p) => p.id === selectedProjectId)
		: model.projects;
	let any = false;
	projects.forEach((p) => {
		(p.plans || []).forEach((plan) => {
			any = true;
			const el = card(plan.title || plan.file, `<div class="muted">${esc(plan.file)}</div>`);
			root.appendChild(el);
		});
		(p.unitsIndexes || []).forEach((idx) => {
			any = true;
			const el = card(
				idx.file || "Units",
				`<div class="muted">${idx.done || 0}/${idx.total || 0} done</div>`,
			);
			root.appendChild(el);
		});
	});
	if (!any) root.innerHTML = '<div class="empty">No plans yet.</div>';
}

function renderProject(root) {
	const p = model.projects.find((x) => x.id === selectedProjectId) || model.projects[0];
	if (!p) {
		root.innerHTML = '<div class="empty">No project.</div>';
		return;
	}
	selectedProjectId = p.id;
	const el = card(
		p.name,
		`
    <div class="muted">${esc(p.summary || "")}</div>
    <div style="margin-top:6px"><span class="badge">${esc(p.status)}</span></div>
    <h3 style="margin-top:10px">Reports</h3>
    ${Object.entries(p.reports || {})
			.map(([k, r]) => `<div>${esc(k)}: ${r.present ? "present" : "missing"}</div>`)
			.join("")}
    <h3 style="margin-top:10px">Tasks</h3>
    <div class="muted">${(p.tasks || []).length} tasks</div>
    <h3 style="margin-top:10px">Git</h3>
    <div class="muted">${p.git?.available ? esc(p.git.branch) + " " + esc(p.git.lastCommit?.subject || "") : "no git"}</div>
  `,
	);
	root.appendChild(el);
	// inspector
	$("inspector-body").innerHTML =
		`<div><strong>${esc(p.name)}</strong></div><div class="muted">${esc(p.status)}</div>`;
}

function renderCatalog(root) {
	const items = [...(model.catalog?.skills || []), ...(model.catalog?.workflows || [])];
	if (items.length === 0) {
		root.innerHTML = '<div class="empty">No catalog items.</div>';
		return;
	}
	items.forEach((it) => {
		const el = card(
			it.name,
			`<div class="muted">${esc(it.type)} · ${esc(it.file)}</div><div>${esc(it.description)}</div>`,
		);
		root.appendChild(el);
	});
}

function renderSearch(root) {
	const wrap = document.createElement("div");
	wrap.innerHTML = `<input id="search-input" placeholder="Search..." style="width:100%;padding:10px;border-radius:8px;border:1px solid var(--border);background:var(--panel);color:var(--ink)" />`;
	const results = document.createElement("div");
	results.id = "search-results";
	wrap.appendChild(results);
	root.appendChild(wrap);
	const input = $("search-input");
	const doSearch = () => {
		const q = input.value.trim().toLowerCase();
		results.innerHTML = "";
		if (q.length < 2) return;
		const items = model.searchItems || buildSearchItems(model);
		items
			.filter((i) => (i.text || "").toLowerCase().includes(q))
			.slice(0, 40)
			.forEach((i) => {
				const el = document.createElement("div");
				el.className = "card";
				el.innerHTML = `<div class="card__title">${esc(i.title)}</div><div class="muted">${esc(i.subtitle)}</div>`;
				results.appendChild(el);
			});
	};
	input.addEventListener("input", doSearch);
}

function buildSearchItems(m) {
	const items = [];
	(m.projects || []).forEach((p) =>
		items.push({ title: p.name, subtitle: "Project", text: p.name + " " + (p.summary || "") }),
	);
	(m.catalog?.skills || []).forEach((s) =>
		items.push({ title: s.name, subtitle: "Skill", text: s.name + " " + s.description }),
	);
	(m.catalog?.workflows || []).forEach((w) =>
		items.push({ title: w.name, subtitle: "Workflow", text: w.name + " " + w.description }),
	);
	return items;
}

function renderTaskBoard(root) {
	const lanes = ["To do", "In progress", "In review", "Blocked"];
	const grid = document.createElement("div");
	grid.className = "grid-4";
	lanes.forEach((lane) => {
		const col = document.createElement("div");
		col.className = "lane";
		col.innerHTML = `<div class="lane__title">${esc(lane)} <span class="badge">0</span></div>`;
		// derive tasks from projects
		const tasks = [];
		(model.projects || []).forEach((p) =>
			(p.tasks || []).forEach((t) => tasks.push({ ...t, project: p.name })),
		);
		const filtered = tasks.filter((t) => {
			if (lane === "To do") return !t.done && t.status !== "in-progress" && t.status !== "blocked";
			if (lane === "In progress") return t.status === "in-progress";
			if (lane === "In review") return t.done && t.status !== "blocked";
			if (lane === "Blocked") return t.status === "blocked";
			return false;
		});
		col.querySelector(".badge").textContent = filtered.length;
		filtered.slice(0, 12).forEach((t) => {
			const tc = document.createElement("div");
			tc.className = "taskcard";
			tc.innerHTML = `<div style="font-weight:600">${esc(t.text)}</div><div class="muted">${esc(t.project)}</div>`;
			col.appendChild(tc);
		});
		grid.appendChild(col);
	});
	root.appendChild(grid);
}

function renderComputers(root) {
	const projects = model.projects || [];
	const el = card(
		"Computers",
		`<div class="muted">Local computer</div><div style="margin-top:6px"><span class="dot dot--active"></span> Online</div>`,
	);
	root.appendChild(el);
	projects.forEach((p) => {
		const c = card(p.name, `<div class="muted">${esc(p.status)}</div>`);
		root.appendChild(c);
	});
}

function toast(msg) {
	const t = document.createElement("div");
	t.className = "toast";
	t.textContent = msg;
	document.body.appendChild(t);
	setTimeout(() => t.remove(), 2200);
}

// palette
function openPalette() {
	$("palette").hidden = false;
	$("palette-input").value = "";
	$("palette-input").focus();
	renderPalette("");
}
function closePalette() {
	$("palette").hidden = true;
}
function renderPalette(q) {
	const res = $("palette-results");
	res.innerHTML = "";
	const cmds = [
		{ label: "Overview", action: () => setView("overview") },
		{ label: "Live Activity", action: () => setView("activity") },
		{ label: "Plan", action: () => setView("plans") },
		{ label: "Project", action: () => setView("project") },
		{ label: "Catalog", action: () => setView("catalog") },
		{ label: "Search", action: () => setView("search") },
		{ label: "Task Board", action: () => setView("tasks") },
		{ label: "Computers", action: () => setView("computers") },
		{ label: "Toggle theme", action: toggleTheme },
	];
	cmds
		.filter((c) => c.label.toLowerCase().includes(q.toLowerCase()))
		.forEach((c) => {
			const item = document.createElement("div");
			item.className = "palette__item";
			item.textContent = c.label;
			item.addEventListener("click", () => {
				c.action();
				closePalette();
			});
			res.appendChild(item);
		});
}

function toggleTheme() {
	theme = theme === "dark" ? "light" : "dark";
	document.documentElement.dataset.theme = theme;
	try {
		localStorage.setItem("agent-viewer-theme", theme);
	} catch {}
}

// events
document
	.querySelectorAll(".nav-item")
	.forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
$("theme-toggle").addEventListener("click", toggleTheme);
$("palette-btn").addEventListener("click", openPalette);
$("palette").querySelector(".palette__backdrop").addEventListener("click", closePalette);
$("palette-input").addEventListener("input", (e) => renderPalette(e.target.value));
$("palette-input").addEventListener("keydown", (e) => {
	if (e.key === "Enter") {
		const first = $("palette-results").querySelector(".palette__item");
		if (first) first.click();
	}
});
document.addEventListener("keydown", (e) => {
	if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
		e.preventDefault();
		openPalette();
	}
	if (e.key === "Escape") closePalette();
});
$("sidebar-collapse").addEventListener("click", () => {
	const s = $("sidebar");
	s.style.display = s.style.display === "none" ? "" : "none";
});

// tauri events
if (window.__TAURI__?.event?.listen) {
	window.__TAURI__.event.listen("workspace-changed", () => {
		const ws = $("workspace-input")?.value || "";
		if (ws)
			loadModel(ws)
				.then((m) => {
					model = m;
					render();
				})
				.catch(() => {});
	});
}

async function loadWorkspace(path) {
  path = (path || "").trim();
  if (!path) { $("content").innerHTML = '<div class="empty">Set a workspace path and click Load.</div>'; return; }
  $("content").innerHTML = '<div class="skeleton">Loading workspace...</div>';
  $("status-left").textContent = "Loading...";
  try {
    model = await loadModel(path);
    window.__WS__ = path;
    const inp = $("ws-input");
    if (inp) inp.value = path;
    render();
    toast(`Loaded ${model.projects?.length || 0} projects`, "ok");
  } catch (e) {
    $("content").innerHTML = `<div class="empty">Error: ${esc(e && e.message ? e.message : e)}</div>`;
    $("status-left").textContent = "Error";
    toast("Could not load workspace", "error");
  }
}

$("ws-load").addEventListener("click", () => loadWorkspace($("ws-input").value));
$("ws-input").addEventListener("keydown", (e) => { if (e.key === "Enter") loadWorkspace($("ws-input").value); });

// init
(async () => {
  let workspace = "";
  if (isTauri) {
    try { workspace = await invoke("default_workspace"); } catch {}
  }
  if (workspace) {
    await loadWorkspace(workspace);
  } else {
    $("content").innerHTML = '<div class="empty">Set a workspace path and click Load.</div>';
  }
})();
