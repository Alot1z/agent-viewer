import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import {
	buildWorkspaceModel,
	extractBlockers,
	extractTasks,
	loadWorkspaceConfig,
	parseUnitsIndex,
	readProject,
	resolveWorkspaceTarget,
} from "../../src/data/project-reader.js";

function makeTempDir() {
	return mkdtempSync(join(tmpdir(), "agent-viewer-"));
}

function write(path, content) {
	mkdirSync(join(path, ".."), { recursive: true });
	writeFileSync(path, content, "utf8");
}

describe("extractTasks", () => {
	it("parses checkboxes with open, done, in-progress and blocked marks", async () => {
		const tasks = extractTasks(
			"- [x] First task\n- [ ] Second task\n- [~] Third task\n- [!] Fourth task\nnot a task",
		);
		assert.equal(tasks.length, 4);
		assert.deepEqual(
			tasks.map((task) => task.status),
			["done", "open", "in-progress", "blocked"],
		);
		assert.equal(tasks[0].done, true);
	});
});

describe("extractBlockers", () => {
	it("parses list items and checkboxes and skips headings", async () => {
		const blockers = extractBlockers(
			"# Blockers\n\n- [ ] Waiting for review\n- Done blocker\n- [x] Closed blocker\n1. Numbered item\nsome text",
		);
		assert.equal(blockers.length, 4);
		assert.equal(blockers[0].text, "Waiting for review");
		assert.equal(blockers[0].done, false);
		assert.equal(blockers[2].done, true);
		assert.equal(blockers[3].text, "Numbered item");
	});
});

describe("parseUnitsIndex", () => {
	it("parses TSV rows with header and status", async () => {
		const tsv = [
			"unit_id\tarea\tsource_file\tline\tkind\ttext\tpixels_needed\tstatus\tfile",
			"U1\tplan\tPLAN.md\t1\theading\tGoal\t2000\tdone\tunits/U1.md",
			"U2\tplan\tPLAN.md\t5\titem\tNext step\t1500\tin-progress\tunits/U2.md",
			"U3\tplan\tPLAN.md\t9\titem\tLater step\tdone?",
		].join("\n");
		const { headers, rows } = parseUnitsIndex(tsv);
		assert.equal(headers.length, 9);
		assert.equal(rows.length, 3);
		assert.equal(rows[0].id, "U1");
		assert.equal(rows[0].done, true);
		assert.equal(rows[0].pixels, 2000);
		assert.equal(rows[1].done, false);
		assert.equal(rows[2].pixels, null);
	});

	it("returns empty data for empty content", async () => {
		assert.deepEqual(parseUnitsIndex(""), { headers: [], rows: [] });
	});
});

describe("workspace config", () => {
	it("loads a config file and resolves workspace and project folders", async () => {
		const root = makeTempDir();
		try {
			write(
				join(root, ".agent-viewer.json"),
				JSON.stringify({ name: "Config Workspace", projects: ["alpha", "beta"] }),
			);
			write(join(root, "alpha", "REPORT.md"), "# Alpha report\n");

			const loaded = await loadWorkspaceConfig(root);
			assert.equal(loaded.config.name, "Config Workspace");
			assert.deepEqual(loaded.config.projects, ["alpha", "beta"]);
			assert.equal(loaded.warnings.length, 0);

			const target = await resolveWorkspaceTarget({ cwd: root });
			assert.equal(target.workspaceDir, root);
			assert.equal(target.configPath, join(root, ".agent-viewer.json"));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("resolves the workspace field relative to the config file", async () => {
		const root = makeTempDir();
		try {
			write(join(root, "configs", "viewer.json"), JSON.stringify({ workspace: ".." }));
			const target = await resolveWorkspaceTarget({
				config: join(root, "configs", "viewer.json"),
				cwd: root,
			});
			assert.equal(resolve(target.workspaceDir), resolve(root));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("warns on invalid JSON config", async () => {
		const root = makeTempDir();
		try {
			write(join(root, ".agent-viewer.json"), "{bad json");
			const loaded = await loadWorkspaceConfig(root);
			assert.equal(loaded.warnings.length, 1);
			assert.match(loaded.warnings[0], /not valid JSON/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("readProject", () => {
	it("reads reports, status, tasks, blockers, plans and units index", async () => {
		const root = makeTempDir();
		try {
			const projectDir = join(root, "alpha");
			write(
				join(projectDir, ".agent-status.json"),
				JSON.stringify({
					schema: "agent-viewer/status@1",
					project: "Alpha",
					summary: "Alpha summary",
					status: "active",
					percent: 60,
					updatedAt: "2026-12-18T09:00:00Z",
					agents: [{ name: "planner", state: "running", task: "Plan the work" }],
				}),
			);
			write(join(projectDir, "REPORT.md"), "# Alpha\n\nStatus is good.\n");
			write(join(projectDir, "TASKS.md"), "# Tasks\n- [x] One\n- [ ] Two\n");
			write(join(projectDir, "BLOCKERS.md"), "# Blockers\n- [ ] Waiting for access\n");
			write(join(projectDir, "EVIDENCE.md"), "# Evidence\n- Tests pass\n");
			write(join(projectDir, "plans", "phase-1.md"), "# Phase 1\n\nDo the thing.\n");
			write(
				join(projectDir, "UNITS-INDEX.tsv"),
				"unit_id\tarea\tkind\ttext\tpixels_needed\tstatus\tfile\nU1\ta\titem\tFirst\t2000\tdone\tunits/U1.md\nU2\ta\titem\tSecond\t2000\tplanned\tunits/U2.md\n",
			);
			write(join(projectDir, "units", "U1.md"), "# Unit U1\n\nUnit body.\n");

			const project = await readProject(projectDir, root);
			assert.equal(project.id, "alpha");
			assert.equal(project.name, "Alpha");
			assert.equal(project.status, "active");
			assert.equal(project.summary, "Alpha summary");
			assert.equal(project.percent, 60);
			assert.equal(project.percentSource, "status");
			assert.equal(project.reports.REPORT.present, true);
			assert.equal(project.reports.STATUS.present, false);
			assert.match(project.reports.REPORT.html, /Alpha/);
			assert.equal(project.tasks.length, 2);
			assert.equal(project.blockers.length, 1);
			assert.equal(project.planFiles.length, 1);
			assert.equal(project.unitsIndexes.length, 1);
			assert.equal(project.unitsIndexes[0].total, 2);
			assert.equal(project.unitsIndexes[0].done, 1);
			assert.equal(project.unitsIndexes[0].percent, 50);
			assert.equal(project.unitsIndexes[0].units[0].contentHtml.includes("Unit body"), true);
			assert.equal(project.agents.length, 1);
			assert.equal(project.git.available, false);
			assert.equal(project.hasData, true);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("uses unit index percent when the status file has no percent", async () => {
		const root = makeTempDir();
		try {
			const projectDir = join(root, "beta");
			write(
				join(projectDir, "agent-status.json"),
				JSON.stringify({ status: "paused", project: "Beta" }),
			);
			write(
				join(projectDir, "UNITS-INDEX.tsv"),
				"unit_id\tstatus\ttext\nU1\tdone\tOne\nU2\tdone\tTwo\nU3\tplanned\tThree\nU4\tplanned\tFour\n",
			);
			const project = await readProject(projectDir, root);
			assert.equal(project.percent, 50);
			assert.equal(project.percentSource, "units-index");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("reports invalid status JSON as a warning and keeps reading other files", async () => {
		const root = makeTempDir();
		try {
			const projectDir = join(root, "broken");
			write(join(projectDir, ".agent-status.json"), "{nope");
			write(join(projectDir, "REPORT.md"), "# Broken\n");
			const project = await readProject(projectDir, root);
			assert.equal(project.status, "unknown");
			assert.equal(project.reports.REPORT.present, true);
			assert.ok(project.warnings.some((warning) => /invalid JSON/.test(warning)));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("buildWorkspaceModel", () => {
	it("builds the bundled example workspace with projects, activity and catalog", async () => {
		const workspaceDir = resolve("example-data");
		const model = await buildWorkspaceModel(workspaceDir);

		assert.equal(model.name, "Example Workspace");
		assert.equal(model.projects.length, 3);
		const byName = Object.fromEntries(model.projects.map((project) => [project.name, project]));
		assert.equal(byName["Aurora Notes"].percent, 72);
		assert.equal(byName["Beacon Ledger"].percent, 25);
		assert.equal(byName["Cinder Queue"].percent, 50);
		assert.equal(byName["Cinder Queue"].unitsIndexes.length, 1);

		assert.ok(model.activity.some((agent) => agent.name === "builder"));
		assert.ok(model.catalog.skills.length >= 1);
		assert.ok(model.catalog.workflows.length >= 1);
		assert.equal(JSON.stringify(model).includes(workspaceDir), false);
	});

	it("shows an unknown status and no agents for a project with no status file", async () => {
		const workspaceDir = resolve("example-data");
		const model = await buildWorkspaceModel(workspaceDir);
		const project = model.projects.find((item) => item.name === "Cinder Queue");
		assert.equal(project.status, "unknown");
		assert.equal(project.statusFile, null);
		assert.equal(project.agents.length, 0);
	});

	it("discovers child project folders when no config projects list exists", async () => {
		const root = makeTempDir();
		try {
			write(join(root, "one", "REPORT.md"), "# One\n");
			write(join(root, "two", "UNITS-INDEX.tsv"), "unit_id\tstatus\nU1\tdone\n");
			write(join(root, "notes", "random.txt"), "not a project");
			const model = await buildWorkspaceModel(root);
			assert.deepEqual(model.projects.map((project) => project.id).sort(), ["one", "two"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("throws for a missing workspace path", async () => {
		await assert.rejects(
			() => buildWorkspaceModel(resolve("does-not-exist-agent-viewer")),
			/does not exist/,
		);
	});
});
