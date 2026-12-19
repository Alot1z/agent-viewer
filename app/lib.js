export function clampPaneSize(value, min, max, fallback) {
	const n = Number(value);
	if (!Number.isFinite(n)) return fallback;
	return Math.min(max, Math.max(min, n));
}

export function formatJson(value) {
	try {
		return JSON.stringify(value, null, 2);
	} catch {
		return String(value);
	}
}

export function buildTimelineItems(model) {
	const items = [];
	const projects = (model?.projects || []);
	for (const p of projects) {
		for (const a of (p.agents || [])) {
			items.push({
				id: `${p.id}:agent:${a.name}`,
				kind: "agent",
				title: a.name || "Agent",
				subtitle: `${p.name} · ${a.state || "unknown"}`,
				detail: a.task || "",
				time: a.updatedAt || a.startedAt || p.lastActivity?.at || "",
				raw: { project: p.name, projectId: p.id, ...a },
			});
		}
		for (const t of (p.tasks || [])) {
			if (t.status === "in-progress" || t.status === "blocked" || t.done === false) {
				items.push({
					id: `${p.id}:task:${t.id || t.text}`,
					kind: "task",
					title: t.text || "Task",
					subtitle: `${p.name} · ${t.status || (t.done ? "done" : "todo")}`,
					detail: t.text || "",
					time: p.lastActivity?.at || "",
					raw: { project: p.name, projectId: p.id, ...t },
				});
			}
		}
	}
	items.sort((a, b) => String(b.time).localeCompare(String(a.time)));
	return items.slice(0, 60);
}

export function parseComposerInput(text) {
	const raw = String(text || "");
	const mentions = [];
	const re = /@([a-zA-Z0-9._-]+)/g;
	let m = re.exec(raw);
	while (m !== null) {
		mentions.push(m[1]);
		m = re.exec(raw);
	}
	return { text: raw.trim(), mentions, hasHandoff: /\/handoff\b/i.test(raw) };
}

export function suggestMentions(query, options) {
	const q = String(query || "").toLowerCase().replace(/^@/, "");
	const list = (options || []).map((o) => (typeof o === "string" ? o : o?.name || o?.id || "")).filter(Boolean);
	if (!q) return list.slice(0, 8);
	return list.filter((name) => name.toLowerCase().includes(q)).slice(0, 8);
}

export function filterProjects(projects, { state = "all", query = "" } = {}) {
	const q = String(query || "").trim().toLowerCase();
	return (projects || []).filter((p) => {
		if (state && state !== "all" && p.status !== state) return false;
		if (q) {
			const haystack = `${p.name || ""} ${p.summary || ""} ${p.status || ""}`.toLowerCase();
			if (!haystack.includes(q)) return false;
		}
		return true;
	});
}

export function filterTasks(tasks, { state = "all", query = "" } = {}) {
	const q = String(query || "").trim().toLowerCase();
	return (tasks || []).filter((t) => {
		const status = t.status || (t.done ? "done" : "todo");
		if (state && state !== "all" && status !== state) return false;
		if (q) {
			const haystack = `${t.text || ""} ${t.project || ""} ${status}`.toLowerCase();
			if (!haystack.includes(q)) return false;
		}
		return true;
	});
}

export function pinProject(pinned, id) {
	const set = new Set(pinned || []);
	set.add(id);
	return [...set];
}

export function unpinProject(pinned, id) {
	return (pinned || []).filter((x) => x !== id);
}

export function isPinned(pinned, id) {
	return (pinned || []).includes(id);
}

export function sortWithPinned(projects, pinned) {
	const pinSet = new Set(pinned || []);
	return [...(projects || [])].sort((a, b) => {
		const ap = pinSet.has(a.id) ? 0 : 1;
		const bp = pinSet.has(b.id) ? 0 : 1;
		if (ap !== bp) return ap - bp;
		return String(a.name || "").localeCompare(String(b.name || ""));
	});
}

export function savedViewsKey(scope = "overview") {
	return `agent-viewer-saved-views-${scope}`;
}

export function loadSavedViews(storage, scope = "overview") {
	try {
		const raw = storage?.getItem?.(savedViewsKey(scope));
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

export function saveSavedViews(storage, views, scope = "overview") {
	try {
		storage?.setItem?.(savedViewsKey(scope), JSON.stringify(views || []));
		return true;
	} catch {
		return false;
	}
}

export function pinnedOnlyStorageKey() {
	return "agent-viewer-pinned-only";
}

export function loadPinnedOnly(storage) {
	try {
		return storage?.getItem?.(pinnedOnlyStorageKey()) === "1";
	} catch {
		return false;
	}
}

export function savePinnedOnly(storage, value) {
	try {
		storage?.setItem?.(pinnedOnlyStorageKey(), value ? "1" : "0");
		return true;
	} catch {
		return false;
	}
}

export function filterPinnedOnly(projects, pinned, enabled) {
	const list = projects || [];
	if (!enabled) return list;
	const set = new Set(pinned || []);
	return list.filter((p) => set.has(p.id));
}

export function addSavedView(views, name, state) {
	const v = { name: String(name || "").trim(), state: state || {}, createdAt: new Date().toISOString() };
	if (!v.name) return views || [];
	const next = (views || []).filter((x) => x.name !== v.name);
	next.push(v);
	return next;
}

export function removeSavedView(views, name) {
	return (views || []).filter((x) => x.name !== name);
}

export function findSavedView(views, name) {
	return (views || []).find((x) => x.name === name) || null;
}
