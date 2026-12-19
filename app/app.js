import { clampPaneSize, formatJson, buildTimelineItems, parseComposerInput, suggestMentions, filterProjects, filterTasks, pinProject, unpinProject, isPinned, sortWithPinned, addSavedView, removeSavedView, findSavedView, loadSavedViews, saveSavedViews, filterPinnedOnly, loadPinnedOnly, savePinnedOnly } from "./lib.js";
const invoke = window.__TAURI__?.core?.invoke;
const isTauri = !!invoke;

let model = null;
let view = "overview";
let selectedProjectId = null;
let overviewSort = { key: "name", dir: "asc" };
let overviewFilter = { state: "all", query: "" };
let taskFilter = { state: "all", query: "" };
let pinnedOnly = false;
let pinned = [];
try { pinnedOnly = loadPinnedOnly(localStorage); } catch {}
try { pinned = JSON.parse(localStorage.getItem("agent-viewer-pins") || "[]"); if (!Array.isArray(pinned)) pinned = []; } catch { pinned = []; }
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
	if (view === "overview") renderComposer(c);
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
function savePins() { try { localStorage.setItem("agent-viewer-pins", JSON.stringify(pinned)); } catch {} }
function renderOverview(root) {
  if (!model.projects.length) { root.innerHTML = '<div class="empty">No projects yet.</div>'; return; }
  const arrow = (k) => overviewSort.key === k ? (overviewSort.dir === "asc" ? " ↑" : " ↓") : "";
  const filtered = sortWithPinned(filterPinnedOnly(filterProjects(sortProjects(model.projects), overviewFilter), pinned, pinnedOnly), pinned);
  const views = loadSavedViews(localStorage, "overview");
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div class="section-head"><div><div class="section-title">Overview</div><div class="section-sub">${filtered.length}/${model.projects.length} projects in ${esc(model.name || "workspace")}</div></div></div>
    <div class="card" style="padding:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
      <select id="ov-state" class="icon-btn">
        <option value="all">All states</option>
        <option value="active">Active</option>
        <option value="blocked">Blocked</option>
        <option value="done">Done</option>
        <option value="unknown">Unknown</option>
      </select>
      <input id="ov-query" class="composer__input" style="max-width:260px" placeholder="Filter projects..." value="${esc(overviewFilter.query)}" />
      <button class="icon-btn" id="ov-reset">Reset</button>
      <label class="icon-btn" style="cursor:pointer"><input type="checkbox" id="ov-pinned-only" ${pinnedOnly ? "checked" : ""} /> Pinned only</label>
      <span class="muted">Matches: ${filtered.length}</span>
      <span style="flex:1"></span>
      <input id="ov-view-name" class="composer__input" style="max-width:160px" placeholder="View name" />
      <button class="icon-btn" id="ov-save-view">Save view</button>
      <select id="ov-load-view" class="icon-btn"><option value="">Saved views...</option>${views.map((v)=>`<option value="${esc(v.name)}">${esc(v.name)}</option>`).join("")}</select>
      <button class="icon-btn" id="ov-delete-view">Delete view</button>
    </div>
    <div class="card" style="padding:0;overflow:hidden">
      <table class="rows">
        <thead><tr>
          <th>Pin</th>
          <th data-sort="name" style="cursor:pointer">Project${arrow("name")}</th>
          <th data-sort="status" style="cursor:pointer">Status${arrow("status")}</th>
          <th data-sort="percent" style="cursor:pointer">Progress${arrow("percent")}</th>
          <th data-sort="tasks" style="cursor:pointer">Tasks${arrow("tasks")}</th>
          <th data-sort="reports" style="cursor:pointer">Reports${arrow("reports")}</th>
          <th data-sort="last" style="cursor:pointer">Last activity${arrow("last")}</th>
        </tr></thead>
        <tbody>
          ${filtered.length ? filtered.map((p) => {
            const pct = typeof p.percent === "number" ? p.percent : 0;
            const reports = Object.values(p.reports || {}).filter((r)=>r.present).length;
            const last = p.lastActivity?.at ? new Date(p.lastActivity.at).toLocaleString() : "—";
            const pin = isPinned(pinned, p.id);
            return `<tr class="row" data-project="${esc(p.id)}">
              <td><button class="icon-btn pin-btn" data-pin="${esc(p.id)}" title="Pin">${pin ? "★" : "☆"}</button></td>
              <td><div class="row__name">${esc(p.name)}</div><div class="muted">${esc(p.summary || "No summary yet.")}</div></td>
              <td><span class="status-pill status-pill--${esc(p.status || "unknown")}"><span class="dot ${p.status==="blocked"?"dot--blocked":p.status==="active"?"dot--active":"dot--muted"}"></span>${esc(p.status || "unknown")}</span></td>
              <td style="min-width:140px"><div class="bar"><div class="bar__fill" style="width:${pct}%"></div></div><div class="muted">${pct}%</div></td>
              <td>${(p.tasks||[]).length}</td>
              <td>${reports}/5</td>
              <td class="muted">${esc(last)}</td>
            </tr>`;
          }).join("") : `<tr><td colspan="7" class="muted" style="padding:16px">No projects match the filter.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  const stateSel = wrap.querySelector("#ov-state");
  stateSel.value = overviewFilter.state;
  stateSel.addEventListener("change", () => { overviewFilter.state = stateSel.value; render(); });
  wrap.querySelector("#ov-query").addEventListener("input", (e) => { overviewFilter.query = e.target.value; render(); $("ov-query")?.focus(); });
  wrap.querySelector("#ov-reset").addEventListener("click", () => { overviewFilter = { state: "all", query: "" }; render(); });
  wrap.querySelector("#ov-pinned-only").addEventListener("change", (e) => { pinnedOnly = e.target.checked; savePinnedOnly(localStorage, pinnedOnly); render(); });
  wrap.querySelector("#ov-save-view").addEventListener("click", () => {
    const name = wrap.querySelector("#ov-view-name").value.trim();
    if (!name) { toast("Enter a view name", "error"); return; }
    const next = addSavedView(loadSavedViews(localStorage, "overview"), name, { ...overviewFilter, sort: { ...overviewSort } });
    saveSavedViews(localStorage, next, "overview");
    toast("Saved view", "ok");
    render();
  });
  wrap.querySelector("#ov-load-view").addEventListener("change", (e) => {
    const v = findSavedView(loadSavedViews(localStorage, "overview"), e.target.value);
    if (!v) return;
    overviewFilter = { state: v.state.state || "all", query: v.state.query || "" };
    if (v.state.sort) overviewSort = v.state.sort;
    toast(`Loaded view: ${v.name}`, "ok");
    render();
  });
  wrap.querySelector("#ov-delete-view").addEventListener("click", () => {
    const name = wrap.querySelector("#ov-load-view").value;
    if (!name) return;
    saveSavedViews(localStorage, removeSavedView(loadSavedViews(localStorage, "overview"), name), "overview");
    toast("Deleted view", "ok");
    render();
  });
  wrap.querySelectorAll("[data-project]").forEach((n)=>n.addEventListener("click",(e)=>{
    if (e.target.closest(".pin-btn")) return;
    selectedProjectId=n.dataset.project; setView("project");
  }));
  wrap.querySelectorAll(".pin-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.dataset.pin;
      pinned = isPinned(pinned, id) ? unpinProject(pinned, id) : pinProject(pinned, id);
      savePins();
      render();
    });
  });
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
	const items = buildTimelineItems(model);
	if (items.length === 0) {
		root.innerHTML = '<div class="empty">No activity yet.</div>';
		return;
	}
	const wrap = document.createElement("div");
	wrap.className = "timeline";
	items.forEach((it) => {
		const el = document.createElement("div");
		el.className = "timeline__item";
		el.innerHTML = `
			<div class="timeline__head">
				<span class="dot ${it.kind === "agent" ? "dot--active" : "dot--muted"}"></span>
				<strong>${esc(it.title)}</strong>
				<span class="muted">${esc(it.subtitle)}</span>
				<span class="muted" style="margin-left:auto">${esc(it.time)}</span>
				<button class="icon-btn timeline__toggle" data-id="${esc(it.id)}" title="Expand">▸</button>
			</div>
			<div class="timeline__detail" id="detail-${esc(it.id)}" hidden>
				<div class="muted" style="margin-bottom:6px">${esc(it.detail)}</div>
				<pre class="json-block">${esc(formatJson(it.raw))}</pre>
				<button class="icon-btn copy-json" data-id="${esc(it.id)}">Copy JSON</button>
			</div>`;
		wrap.appendChild(el);
	});
	root.appendChild(wrap);
	wrap.querySelectorAll(".timeline__toggle").forEach((btn) => {
		btn.addEventListener("click", () => {
			const detail = btn.closest(".timeline__item").querySelector(".timeline__detail");
			detail.hidden = !detail.hidden;
			btn.textContent = detail.hidden ? "▸" : "▾";
		});
	});
	wrap.querySelectorAll(".copy-json").forEach((btn) => {
		btn.addEventListener("click", async () => {
			const item = items.find((x) => x.id === btn.dataset.id);
			const text = formatJson(item?.raw);
			try {
				await navigator.clipboard.writeText(text);
				toast("Copied JSON", "ok");
			} catch {
				toast("Copy failed", "error");
			}
		});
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
	const tasks = (p.tasks || []).slice(0, 20);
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
    <div class="muted">${tasks.length} tasks</div>
    <h3 style="margin-top:10px">Git</h3>
    <div class="muted">${p.git?.available ? esc(p.git.branch) + " " + esc(p.git.lastCommit?.subject || "") : "no git"}</div>
  `,
	);
	root.appendChild(el);
	const timeline = document.createElement("div");
	timeline.style.marginTop = "12px";
	root.appendChild(timeline);
	renderProjectTimeline(timeline, p);
	renderComposer(root);
	$("inspector-body").innerHTML =
		`<div><strong>${esc(p.name)}</strong></div><div class="muted">${esc(p.status)}</div>`;
}

function renderProjectTimeline(root, project) {
	const items = buildTimelineItems({ projects: [project] });
	root.innerHTML = `<div class="card__title" style="margin:8px 0">Timeline</div>`;
	if (items.length === 0) { root.innerHTML += '<div class="muted">No timeline items yet.</div>'; return; }
	const wrap = document.createElement("div");
	wrap.className = "timeline";
	items.forEach((it) => {
		const el = document.createElement("div");
		el.className = "timeline__item";
		el.innerHTML = `
			<div class="timeline__head">
				<span class="dot ${it.kind === "agent" ? "dot--active" : "dot--muted"}"></span>
				<strong>${esc(it.title)}</strong>
				<span class="muted">${esc(it.subtitle)}</span>
				<button class="icon-btn timeline__toggle" title="Expand">▸</button>
			</div>
			<div class="timeline__detail" hidden>
				<div class="muted" style="margin-bottom:6px">${esc(it.detail || "No detail")}</div>
				<pre class="json-block">${esc(formatJson(it.raw))}</pre>
				<button class="icon-btn copy-json">Copy JSON</button>
			</div>`;
		wrap.appendChild(el);
		el.querySelector(".timeline__toggle").addEventListener("click", () => {
			const d = el.querySelector(".timeline__detail");
			d.hidden = !d.hidden;
			el.querySelector(".timeline__toggle").textContent = d.hidden ? "▸" : "▾";
		});
		el.querySelector(".copy-json").addEventListener("click", async () => {
			try { await navigator.clipboard.writeText(formatJson(it.raw)); toast("Copied JSON", "ok"); }
			catch { toast("Copy failed", "error"); }
		});
	});
	root.appendChild(wrap);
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
	const allTasks = [];
	(model.projects || []).forEach((p) =>
		(p.tasks || []).forEach((t) => allTasks.push({ ...t, project: p.name })),
	);
	const filteredTasks = filterTasks(allTasks, taskFilter);
	const filterBar = document.createElement("div");
	filterBar.className = "card";
	filterBar.style.cssText = "padding:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px";
	filterBar.innerHTML = `
		<select id="tb-state" class="icon-btn">
			<option value="all">All states</option>
			<option value="todo">To do</option>
			<option value="in-progress">In progress</option>
			<option value="done">Done</option>
			<option value="blocked">Blocked</option>
		</select>
		<input id="tb-query" class="composer__input" style="max-width:260px" placeholder="Filter tasks..." value="${esc(taskFilter.query)}" />
		<button class="icon-btn" id="tb-reset">Reset</button>
		<span class="muted">Matches: ${filteredTasks.length}/${allTasks.length}</span>`;
	root.appendChild(filterBar);
	const tbViews = loadSavedViews(localStorage, "task");
	const viewBar = document.createElement("div");
	viewBar.className = "card";
	viewBar.style.cssText = "padding:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px";
	viewBar.innerHTML = `
		<input id="tb-view-name" class="composer__input" style="max-width:160px" placeholder="View name" />
		<button class="icon-btn" id="tb-save-view">Save view</button>
		<select id="tb-load-view" class="icon-btn"><option value="">Saved views...</option>${tbViews.map((v)=>`<option value="${esc(v.name)}">${esc(v.name)}</option>`).join("")}</select>
		<button class="icon-btn" id="tb-delete-view">Delete view</button>`;
	root.appendChild(viewBar);
	viewBar.querySelector("#tb-save-view").addEventListener("click", () => {
		const name = viewBar.querySelector("#tb-view-name").value.trim();
		if (!name) { toast("Enter a view name", "error"); return; }
		const next = addSavedView(loadSavedViews(localStorage, "task"), name, { ...taskFilter });
		saveSavedViews(localStorage, next, "task");
		toast("Saved view", "ok");
		render();
	});
	viewBar.querySelector("#tb-load-view").addEventListener("change", (e) => {
		const v = findSavedView(loadSavedViews(localStorage, "task"), e.target.value);
		if (!v) return;
		taskFilter = { state: v.state.state || "all", query: v.state.query || "" };
		toast(`Loaded view: ${v.name}`, "ok");
		render();
	});
	viewBar.querySelector("#tb-delete-view").addEventListener("click", () => {
		const name = viewBar.querySelector("#tb-load-view").value;
		if (!name) return;
		saveSavedViews(localStorage, removeSavedView(loadSavedViews(localStorage, "task"), name), "task");
		toast("Deleted view", "ok");
		render();
	});
	const stateSel = filterBar.querySelector("#tb-state");
	stateSel.value = taskFilter.state;
	stateSel.addEventListener("change", () => { taskFilter.state = stateSel.value; render(); });
	filterBar.querySelector("#tb-query").addEventListener("input", (e) => { taskFilter.query = e.target.value; render(); filterBar.querySelector("#tb-query")?.focus(); });
	filterBar.querySelector("#tb-reset").addEventListener("click", () => { taskFilter = { state: "all", query: "" }; render(); });
	const grid = document.createElement("div");
	grid.className = "grid-4";
	lanes.forEach((lane) => {
		const col = document.createElement("div");
		col.className = "lane";
		col.innerHTML = `<div class="lane__title">${esc(lane)} <span class="badge">0</span></div>`;
		const filtered = filteredTasks.filter((t) => {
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

// resizable panes
function initResizablePanes() {
	const sidebar = $("sidebar");
	const inspector = $("inspector");
	const handleS = $("handle-sidebar");
	const handleI = $("handle-inspector");
	const restore = (key, el, min, max, fallback) => {
		try {
			const v = clampPaneSize(localStorage.getItem(key), min, max, fallback);
			el.style.width = v + "px";
			el.style.flex = "0 0 auto";
		} catch {}
	};
	restore("agent-viewer-sidebar-width", sidebar, 180, 420, 260);
	restore("agent-viewer-inspector-width", inspector, 200, 480, 300);
	const startDrag = (handle, el, key, min, max) => {
		if (!handle || !el) return;
		handle.addEventListener("mousedown", (e) => {
			e.preventDefault();
			const startX = e.clientX;
			const startW = el.getBoundingClientRect().width;
			const onMove = (ev) => {
				const delta = ev.clientX - startX;
				const next = clampPaneSize(startW + (handle === handleS ? delta : -delta), min, max, startW);
				el.style.width = next + "px";
				el.style.flex = "0 0 auto";
			};
			const onUp = () => {
				document.removeEventListener("mousemove", onMove);
				document.removeEventListener("mouseup", onUp);
				try { localStorage.setItem(key, el.getBoundingClientRect().width); } catch {}
			};
			document.addEventListener("mousemove", onMove);
			document.addEventListener("mouseup", onUp);
		});
	};
	startDrag(handleS, sidebar, "agent-viewer-sidebar-width", 180, 420);
	startDrag(handleI, inspector, "agent-viewer-inspector-width", 200, 480);
}

// composer
function renderComposer(root) {
	const wrap = document.createElement("div");
	wrap.className = "composer";
	wrap.innerHTML = `
		<div class="composer__row">
			<input class="composer__input" id="composer-input" placeholder="Type a message, use @project or @agent, /handoff" />
			<select id="composer-model" class="icon-btn">
				<option value="default">Default model</option>
				<option value="fast">Fast model</option>
				<option value="deep">Deep model</option>
			</select>
			<button class="icon-btn" id="composer-handoff">Handoff</button>
			<button class="icon-btn" id="composer-send">Send</button>
		</div>
		<div class="composer__mentions" id="composer-mentions"></div>`;
	root.appendChild(wrap);
	const input = $("composer-input");
	const mentionsEl = $("composer-mentions");
	const modelSel = $("composer-model");
	const updateMentions = () => {
		const parsed = parseComposerInput(input.value);
		const last = (input.value.match(/@([a-zA-Z0-9._-]*)$/) || [])[1] || "";
		const opts = [];
		(model?.projects || []).forEach((p) => opts.push(p.name));
		(model?.catalog?.skills || []).forEach((s) => opts.push(s.name));
		const sugg = suggestMentions(last, opts);
		mentionsEl.textContent = parsed.mentions.length ? `Mentions: ${parsed.mentions.join(", ")}` : (sugg.length ? `Suggestions: ${sugg.join(", ")}` : "");
	};
	input.addEventListener("input", updateMentions);
	const send = () => {
		const parsed = parseComposerInput(input.value);
		const modelChoice = modelSel.value;
		const handoff = parsed.hasHandoff;
		toast(`Sent (${modelChoice}${handoff ? ", handoff" : ""})`, "ok");
		input.value = "";
		mentionsEl.textContent = "";
	};
	$("composer-send").addEventListener("click", send);
	input.addEventListener("keydown", (e) => { if (e.key === "Enter") send(); });
	$("composer-handoff").addEventListener("click", () => {
		input.value = (input.value + " /handoff").trim();
		updateMentions();
	});
}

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
  initResizablePanes();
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
