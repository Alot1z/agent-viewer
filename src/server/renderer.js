import { BaseLayout } from "../templates/base-layout.js";
import { escapeHtml } from "../utils/html-escape.js";

const STATUS_LABELS = {
	active: "Active",
	blocked: "Blocked",
	idle: "Idle",
	done: "Done",
	paused: "Paused",
	unknown: "Unknown",
};

const PERCENT_SOURCE_LABELS = {
	status: "from status file",
	"status-tasks": "from status file tasks",
	"units-index": "from units index",
	tasks: "from TASKS.md",
};

function statusLabel(status) {
	return STATUS_LABELS[status] || "Unknown";
}

function statusBadge(status) {
	const safe = escapeHtml(status || "unknown");
	return `<span class="badge badge--${safe}">${escapeHtml(statusLabel(status))}</span>`;
}

function formatWhen(iso) {
	if (!iso) return "No date yet";
	const ms = Date.parse(iso);
	if (!Number.isFinite(ms)) return String(iso);
	return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function formatCount(value) {
	return Number.isFinite(Number(value)) ? String(Number(value)) : "";
}

function stripHtml(html) {
	return String(html || "")
		.replace(/<script[\s\S]*?<\/script>/gi, " ")
		.replace(/<style[\s\S]*?<\/style>/gi, " ")
		.replace(/<[^>]+>/g, " ")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/\s+/g, " ")
		.trim();
}

function truncate(text, max = 160) {
	const value = String(text || "")
		.replace(/\s+/g, " ")
		.trim();
	return value.length > max ? `${value.slice(0, max - 1)}...` : value;
}

function encodeId(value) {
	return encodeURIComponent(String(value));
}

function renderProgress(percent, source) {
	if (typeof percent !== "number") {
		return '<p class="muted progress-none">No progress data yet</p>';
	}
	const pct = Math.max(0, Math.min(100, percent));
	const sourceLabel = PERCENT_SOURCE_LABELS[source] || "";
	return `<div class="progress-wrap">
		<div class="progress-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
			<div class="progress-bar__fill" style="width:${pct}%"></div>
		</div>
		<span class="progress-bar__value">${pct}%${sourceLabel ? ` <span class="muted">(${escapeHtml(sourceLabel)})</span>` : ""}</span>
	</div>`;
}

function renderGit(git) {
	if (!git?.available) {
		return '<p class="muted">No git data yet</p>';
	}
	const commit = git.lastCommit;
	return `<dl class="meta-grid">
		<div><dt>Branch</dt><dd><code>${escapeHtml(git.branch || "")}</code></dd></div>
		<div><dt>Last commit</dt><dd>${commit ? `<code>${escapeHtml(commit.hash)}</code> ${escapeHtml(truncate(commit.subject, 90))}` : "None yet"}</dd></div>
		<div><dt>Commit date</dt><dd>${commit ? escapeHtml(formatWhen(commit.date)) : "No date yet"}</dd></div>
		<div><dt>Dirty files</dt><dd>${git.dirtyCount}</dd></div>
	</dl>`;
}

function renderEmpty(title, text) {
	return `<div class="empty-state"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p></div>`;
}

function renderOverview(model) {
	if (model.projects.length === 0) {
		return renderEmpty(
			"No projects yet",
			"Add a project folder with REPORT.md, TASKS.md, BLOCKERS.md, EVIDENCE.md, STATUS.md, plans, a UNITS-INDEX.tsv file, or an .agent-status.json file. Start with the example data or a workspace config file.",
		);
	}
	const cards = model.projects
		.map((project) => {
			const reportCount = Object.values(project.reports).filter((report) => report.present).length;
			const unitCount = project.unitsIndexes.reduce((sum, index) => sum + index.total, 0);
			return `<article class="card project-card">
	<div class="card__head">
		<h3><a href="#project/${encodeId(project.id)}">${escapeHtml(project.name)}</a></h3>
		${statusBadge(project.status)}
	</div>
	<p class="muted project-card__summary">${escapeHtml(project.summary || "No summary yet.")}</p>
	${renderProgress(project.percent, project.percentSource)}
	<dl class="meta-grid meta-grid--compact">
		<div><dt>Last activity</dt><dd>${escapeHtml(formatWhen(project.lastActivity.at))}${project.lastActivity.source ? ` <span class="muted">(${escapeHtml(project.lastActivity.source)})</span>` : ""}</dd></div>
		<div><dt>Git</dt><dd>${project.git.available ? `<code>${escapeHtml(project.git.branch || "")}</code>${project.git.dirtyCount > 0 ? ` <span class="dirty-dot">${project.git.dirtyCount} dirty</span>` : ""}` : '<span class="muted">No git data yet</span>'}</dd></div>
		<div><dt>Reports</dt><dd>${reportCount}/5 present</dd></div>
		<div><dt>Plan units</dt><dd>${unitCount > 0 ? `${unitCount} units` : '<span class="muted">No units yet</span>'}</dd></div>
	</dl>
	<div class="card__links">
		<a href="#project/${encodeId(project.id)}">Open project</a>
		<a href="#plans/${encodeId(project.id)}">Plans</a>
	</div>
</article>`;
		})
		.join("\n");

	return `<section class="view-section" id="overview-view">
	<div class="section-head">
		<div>
			<h1>Overview</h1>
			<p class="muted">${model.projects.length} project${model.projects.length === 1 ? "" : "s"} in ${escapeHtml(model.name)}. Read from disk, no tokens spent.</p>
		</div>
	</div>
	<div class="card-grid">${cards}</div>
</section>`;
}

function renderProjectIndex(model) {
	if (model.projects.length === 0) {
		return renderEmpty("No projects yet", "No project folders were found in this workspace yet.");
	}
	const items = model.projects
		.map(
			(project) =>
				`<li class="index-row"><a href="#project/${encodeId(project.id)}">${escapeHtml(project.name)}</a> ${statusBadge(project.status)} <span class="muted">${escapeHtml(project.path)}</span></li>`,
		)
		.join("\n");
	return `<section class="view-section">
	<h1>Projects</h1>
	<p class="muted">Choose a project to read its reports, tasks and blockers.</p>
	<ul class="index-list">${items}</ul>
</section>`;
}

function renderTasksList(tasks) {
	if (!tasks || tasks.length === 0) return "";
	const items = tasks
		.map(
			(task) =>
				`<li class="task-item task-item--${escapeHtml(task.status)}"><span class="task-mark" aria-hidden="true">${task.done ? "&#10003;" : task.status === "blocked" ? "!" : task.status === "in-progress" ? "~" : "&#9675;"}</span> ${escapeHtml(task.text)}</li>`,
		)
		.join("\n");
	const done = tasks.filter((task) => task.done).length;
	return `<div class="task-list-wrap"><p class="muted">${done} of ${tasks.length} tasks done</p><ul class="task-list">${items}</ul></div>`;
}

function renderBlockers(project) {
	const report = project.reports.BLOCKERS;
	if (!report?.present) {
		return '<p class="empty-inline">No BLOCKERS.md yet</p>';
	}
	if (project.blockers.length === 0) {
		return '<p class="empty-inline">No blockers listed yet</p>';
	}
	const items = project.blockers
		.map(
			(blocker) =>
				`<li class="blocker-item${blocker.done ? " blocker-item--done" : ""}"><span class="task-mark" aria-hidden="true">${blocker.done ? "&#10003;" : "!"}</span> ${escapeHtml(blocker.text)}</li>`,
		)
		.join("\n");
	return `<ul class="blocker-list">${items}</ul>`;
}

function renderDocs(project) {
	const nav = [];
	const sections = [];
	for (const [key, report] of Object.entries(project.reports)) {
		nav.push(
			`<a class="doc-nav__link${report.present ? "" : " doc-nav__link--missing"}" href="#project/${encodeId(project.id)}/${key}">${escapeHtml(report.file)}</a>`,
		);
		let body;
		if (!report.present) {
			body = `<p class="empty-inline">No ${escapeHtml(report.file)} yet</p>`;
		} else {
			const tasksHtml = key === "TASKS" ? renderTasksList(project.tasks) : "";
			body = `${tasksHtml}<div class="markdown">${report.html}</div>`;
		}
		sections.push(
			`<section class="doc-card" id="doc-${key}"><h2>${escapeHtml(report.file)}</h2>${body}</section>`,
		);
	}
	return `<div class="doc-nav">${nav.join("")}</div>${sections.join("\n")}`;
}

function renderProjectDetail(project) {
	const planCount = project.planFiles.length;
	const unitCount = project.unitsIndexes.reduce((sum, index) => sum + index.total, 0);
	const planLinks =
		planCount > 0 || unitCount > 0
			? `<ul class="link-list">
				${project.planFiles.map((file) => `<li><a href="#plans/${encodeId(project.id)}/file/${encodeId(file.id)}">${escapeHtml(file.file)}</a> <span class="muted">${escapeHtml(file.title)}</span></li>`).join("")}
				${project.unitsIndexes.map((index) => `<li><a href="#plans/${encodeId(project.id)}">${escapeHtml(index.file)}</a> <span class="muted">${index.done}/${index.total} units${index.percent !== null ? ` (${index.percent}%)` : ""}</span></li>`).join("")}
			</ul>`
			: '<p class="empty-inline">No plan files or unit indexes yet</p>';

	return `<div class="project-detail">
	<p class="back-link"><a href="#overview">&larr; Overview</a></p>
	<div class="detail-head">
		<div>
			<h1>${escapeHtml(project.name)}</h1>
			<p class="muted"><code>${escapeHtml(project.path)}</code> ${statusBadge(project.status)}</p>
			<p>${escapeHtml(project.summary || "No summary yet.")}</p>
		</div>
	</div>
	<div class="detail-grid">
		<div class="panel"><h2>Progress</h2>${renderProgress(project.percent, project.percentSource)}</div>
		<div class="panel"><h2>Git state</h2>${renderGit(project.git)}</div>
	</div>
	<section class="detail-section"><h2>Blockers</h2>${renderBlockers(project)}</section>
	<section class="detail-section"><h2>Plans</h2>${planLinks}</section>
	<section class="detail-section"><h2>Reports</h2>${renderDocs(project)}</section>
</div>`;
}

function renderPlansView(model) {
	const blocks = [];
	for (const project of model.projects) {
		if (project.planFiles.length === 0 && project.unitsIndexes.length === 0) continue;
		const planList =
			project.planFiles.length > 0
				? `<ul class="link-list">${project.planFiles.map((file) => `<li><a href="#plans/${encodeId(project.id)}/file/${encodeId(file.id)}">${escapeHtml(file.file)}</a> <span class="muted">${escapeHtml(file.title)}</span></li>`).join("")}</ul>`
				: '<p class="empty-inline">No plan markdown yet</p>';

		const indexBlocks = project.unitsIndexes
			.map((index) => {
				const rows = index.units
					.map((unit) => {
						const search =
							`${unit.id} ${unit.area} ${unit.kind} ${unit.text} ${unit.sourceFile}`.toLowerCase();
						return `<tr data-unit-search="${escapeHtml(search)}">
	<td><a href="#plans/${encodeId(project.id)}/${encodeId(index.id)}/${encodeId(unit.id)}"><code>${escapeHtml(unit.id)}</code></a></td>
	<td>${escapeHtml(unit.area)}</td>
	<td>${escapeHtml(unit.kind)}</td>
	<td>${escapeHtml(truncate(unit.text, 140))}</td>
	<td>${unit.pixels !== null ? escapeHtml(formatCount(unit.pixels)) : ""}</td>
	<td><span class="badge badge--unit-${escapeHtml(unit.status)}">${escapeHtml(unit.status)}</span></td>
</tr>`;
					})
					.join("\n");
				return `<div class="index-block">
	<h3>${escapeHtml(index.file)}</h3>
	<p class="muted">${index.done} of ${index.total} units done${index.percent !== null ? ` (${index.percent}%)` : ""}</p>
	<div class="table-wrap"><table class="unit-table">
		<thead><tr><th>Unit</th><th>Area</th><th>Kind</th><th>Text</th><th>Pixels</th><th>Status</th></tr></thead>
		<tbody>${rows || '<tr><td colspan="6" class="muted">No units yet</td></tr>'}</tbody>
	</table></div>
</div>`;
			})
			.join("\n");

		blocks.push(`<section class="plan-project">
	<h2><a href="#project/${encodeId(project.id)}">${escapeHtml(project.name)}</a></h2>
	${planList}
	${indexBlocks || '<p class="empty-inline">No unit index yet</p>'}
</section>`);
	}

	if (blocks.length === 0) {
		return `<section class="view-section">
	<h1>Plans</h1>
	${renderEmpty("No plan data yet", "Add markdown files under plans/ or a UNITS-INDEX.tsv file in a project folder. Units can then be opened by id.")}
	<div id="plan-detail" class="detail-panel" hidden></div>
</section>`;
	}

	return `<section class="view-section">
	<h1>Plans and units</h1>
	<p class="muted">Open a plan file, or open a unit or pixel by id. Filter the unit tables below.</p>
	<input type="search" id="plan-filter" class="filter-input" placeholder="Filter units by id, area, kind or text..." autocomplete="off" />
	<div id="plan-detail" class="detail-panel" hidden></div>
	${blocks.join("\n")}
</section>`;
}

function renderUnitDetail(project, index, unit) {
	const fields = [
		["Project", `<a href="#project/${encodeId(project.id)}">${escapeHtml(project.name)}</a>`],
		["Index file", `<code>${escapeHtml(index.file)}</code>`],
		["Area", escapeHtml(unit.area || "Not set")],
		["Kind", escapeHtml(unit.kind || "Not set")],
		[
			"Source",
			unit.sourceFile
				? `<code>${escapeHtml(unit.sourceFile)}${unit.line ? `:${escapeHtml(unit.line)}` : ""}</code>`
				: "Not set",
		],
		["Pixels needed", unit.pixels !== null ? escapeHtml(formatCount(unit.pixels)) : "Not set"],
		[
			"Status",
			`<span class="badge badge--unit-${escapeHtml(unit.status)}">${escapeHtml(unit.status)}</span>`,
		],
		["Unit file", unit.file ? `<code>${escapeHtml(unit.file)}</code>` : "Not set"],
	];
	return `<div class="plan-detail">
	<p class="back-link"><a href="#plans/${encodeId(project.id)}">&larr; Back to units</a></p>
	<h2>Unit <code>${escapeHtml(unit.id)}</code></h2>
	<p class="unit-text">${escapeHtml(unit.text || "No unit text yet")}</p>
	<dl class="meta-grid">${fields.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${value}</dd></div>`).join("")}</dl>
	${unit.contentHtml ? `<div class="markdown">${unit.contentHtml}</div>` : '<p class="empty-inline">No unit file content yet</p>'}
</div>`;
}

function renderPlanFileDetail(project, file) {
	return `<div class="plan-detail">
	<p class="back-link"><a href="#plans/${encodeId(project.id)}">&larr; Back to plans</a></p>
	<h2>${escapeHtml(file.title)}</h2>
	<p class="muted"><code>${escapeHtml(file.file)}</code> in ${escapeHtml(project.name)}</p>
	<div class="markdown">${file.html}</div>
</div>`;
}

function renderActivityView(model) {
	if (model.activity.length === 0) {
		return `<section class="view-section">
	<h1>Agent activity</h1>
	${renderEmpty("No agent activity yet", 'Add an "agents" list to .agent-status.json in a project folder to show what each agent is doing now.')}
</section>`;
	}
	const rows = model.activity
		.map(
			(agent) => `<tr>
	<td><a href="#project/${encodeId(agent.projectId)}">${escapeHtml(agent.projectName)}</a></td>
	<td><strong>${escapeHtml(agent.name)}</strong>${agent.role ? `<br><span class="muted">${escapeHtml(agent.role)}</span>` : ""}</td>
	<td><span class="badge badge--agent-${escapeHtml(agent.state)}">${escapeHtml(agent.state)}</span></td>
	<td>${escapeHtml(agent.task || "No task reported yet")}</td>
	<td>${escapeHtml(formatWhen(agent.updatedAt))}</td>
</tr>`,
		)
		.join("\n");
	return `<section class="view-section">
	<h1>Agent activity</h1>
	<p class="muted">Read from the status files of all projects.</p>
	<div class="table-wrap"><table class="activity-table">
		<thead><tr><th>Project</th><th>Agent</th><th>State</th><th>Current task</th><th>Updated</th></tr></thead>
		<tbody>${rows}</tbody>
	</table></div>
</section>`;
}

function renderCatalogView(model) {
	const { skills, workflows } = model.catalog;
	if (skills.length === 0 && workflows.length === 0) {
		return `<section class="view-section">
	<h1>Catalog</h1>
	${renderEmpty("No skills or workflows yet", "Add SKILL.md files, workflow.md files, or markdown files under a workflows/ folder in the workspace.")}
	<div id="catalog-detail" class="detail-panel" hidden></div>
</section>`;
	}
	const card = (item) => `<article class="card catalog-card">
	<div class="card__head"><h3><a href="#catalog/${encodeId(item.id)}">${escapeHtml(item.name)}</a></h3><span class="badge badge--${escapeHtml(item.type)}">${escapeHtml(item.type)}</span></div>
	<p class="muted">${escapeHtml(truncate(item.description || "No description yet.", 180))}</p>
	<p class="catalog-card__path"><code>${escapeHtml(item.file)}</code></p>
</article>`;
	const all = [...skills, ...workflows];
	return `<section class="view-section">
	<h1>Catalog</h1>
	<p class="muted">${all.length} item${all.length === 1 ? "" : "s"} found in this workspace.</p>
	<div id="catalog-detail" class="detail-panel" hidden></div>
	<h2>Skills <span class="badge">${skills.length}</span></h2>
	${skills.length > 0 ? `<div class="card-grid">${skills.map(card).join("\n")}</div>` : '<p class="empty-inline">No skills yet</p>'}
	<h2>Workflows <span class="badge">${workflows.length}</span></h2>
	${workflows.length > 0 ? `<div class="card-grid">${workflows.map(card).join("\n")}</div>` : '<p class="empty-inline">No workflows yet</p>'}
</section>`;
}

function renderCatalogDetail(item) {
	return `<div class="catalog-detail">
	<p class="back-link"><a href="#catalog">&larr; Back to catalog</a></p>
	<h2>${escapeHtml(item.name)} <span class="badge badge--${escapeHtml(item.type)}">${escapeHtml(item.type)}</span></h2>
	<p class="muted"><code>${escapeHtml(item.file)}</code></p>
	${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}
	<div class="markdown">${item.html}</div>
</div>`;
}

function buildDetails(model) {
	const details = {};
	for (const project of model.projects) {
		details[`project:${project.id}`] = renderProjectDetail(project);
		for (const index of project.unitsIndexes) {
			for (const unit of index.units) {
				details[`plan:${project.id}:${index.id}:${unit.id}`] = renderUnitDetail(
					project,
					index,
					unit,
				);
			}
		}
		for (const file of project.planFiles) {
			details[`planfile:${project.id}:${file.id}`] = renderPlanFileDetail(project, file);
		}
	}
	for (const item of [...model.catalog.skills, ...model.catalog.workflows]) {
		details[`catalog:${item.id}`] = renderCatalogDetail(item);
	}
	return details;
}

function buildSearchItems(model) {
	const items = [];
	for (const project of model.projects) {
		items.push({
			id: `project:${project.id}`,
			type: "project",
			title: project.name,
			subtitle: `${statusLabel(project.status)}${project.percent !== null ? ` - ${project.percent}%` : ""}`,
			route: `#project/${encodeId(project.id)}`,
			text: `${project.name} ${project.summary} ${project.path}`,
		});
		for (const report of Object.values(project.reports)) {
			if (!report.present) continue;
			items.push({
				id: `report:${project.id}:${report.key}`,
				type: "report",
				title: `${project.name} - ${report.file}`,
				subtitle: "Report",
				route: `#project/${encodeId(project.id)}/${report.key}`,
				text: stripHtml(report.html),
			});
		}
		for (const file of project.planFiles) {
			items.push({
				id: `plan:${project.id}:${file.id}`,
				type: "plan",
				title: `${project.name} - ${file.title}`,
				subtitle: file.file,
				route: `#plans/${encodeId(project.id)}/file/${encodeId(file.id)}`,
				text: stripHtml(file.html),
			});
		}
		for (const index of project.unitsIndexes) {
			for (const unit of index.units) {
				items.push({
					id: `unit:${project.id}:${index.id}:${unit.id}`,
					type: "unit",
					title: `${unit.id} - ${truncate(unit.text, 70)}`,
					subtitle: `${project.name} - ${unit.area || index.file}${unit.pixels !== null ? ` - ${unit.pixels} pixels` : ""}`,
					route: `#plans/${encodeId(project.id)}/${encodeId(index.id)}/${encodeId(unit.id)}`,
					text: `${unit.id} ${unit.area} ${unit.kind} ${unit.text} ${unit.sourceFile} ${unit.status} ${stripHtml(unit.contentHtml)}`,
				});
			}
		}
	}
	for (const agent of model.activity) {
		items.push({
			id: `agent:${agent.projectId}:${agent.name}`,
			type: "agent",
			title: agent.name,
			subtitle: `${agent.projectName} - ${agent.state}`,
			route: "#activity",
			text: `${agent.name} ${agent.role} ${agent.state} ${agent.task} ${agent.projectName}`,
		});
	}
	for (const item of [...model.catalog.skills, ...model.catalog.workflows]) {
		items.push({
			id: `catalog:${item.id}`,
			type: item.type,
			title: item.name,
			subtitle: item.file,
			route: `#catalog/${encodeId(item.id)}`,
			text: `${item.name} ${item.description} ${item.file} ${stripHtml(item.html)}`,
		});
	}
	return items;
}

function jsonForScript(value) {
	return JSON.stringify(value)
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026");
}

/**
 * Render the complete dashboard HTML for a workspace model.
 * @param {object} model - Workspace model from buildWorkspaceModel
 * @param {{staticMode?: boolean}} [options]
 * @returns {string} Complete HTML
 */
export function renderDashboard(model, options = {}) {
	const staticMode = Boolean(options.staticMode);
	const warnings = model.warnings || [];
	const warningsHtml =
		warnings.length > 0
			? `<div class="warning-banner" role="alert">${warnings
					.map((warning) => `<p class="warning-banner__item">Warning: ${escapeHtml(warning)}</p>`)
					.join("\n")}</div>`
			: "";

	const contentHtml = [
		renderOverview(model),
		`<section class="view-section" id="project-view" hidden>
			<div id="project-index">${renderProjectIndex(model)}</div>
			<div id="project-dashboard" hidden></div>
		</section>`,
		`<section class="view-section" id="plans-view" hidden>${renderPlansView(model)}</section>`,
		`<section class="view-section" id="activity-view" hidden>${renderActivityView(model)}</section>`,
		`<section class="view-section" id="catalog-view" hidden>${renderCatalogView(model)}</section>`,
	].join("\n");

	const clientModel = {
		name: model.name,
		projects: model.projects.map((project) => ({
			id: project.id,
			name: project.name,
			status: project.status,
			percent: project.percent,
		})),
	};

	const dataScript = `<script>
window.__AGENT_VIEWER_MODEL__ = ${jsonForScript(clientModel)};
window.__AGENT_VIEWER_DETAILS__ = ${jsonForScript(buildDetails(model))};
window.__AGENT_VIEWER_SEARCH__ = ${jsonForScript(buildSearchItems(model))};
window.__AGENT_VIEWER_STATIC__ = ${staticMode ? "true" : "false"};
</script>`;

	return BaseLayout({
		title: `${model.name} - Agent Viewer`,
		workspaceName: model.name,
		activeTab: "overview",
		contentHtml,
		warningsHtml,
		dataScript,
		assetPrefix: staticMode ? "./" : "/",
	});
}
