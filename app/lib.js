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
