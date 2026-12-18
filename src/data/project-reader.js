import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { sep } from "node:path";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { marked } from "marked";
import { normalizeStatusData } from "./status-schema.js";

marked.setOptions({ gfm: true, breaks: false });

function extractFrontmatter(content) {
	const match = String(content || "").match(/^---\s*\n([\s\S]*?)\n---(?:\s*\n|$)/);
	if (!match) return null;
	const result = {};
	for (const line of match[1].split(/\r?\n/)) {
		const item = line.match(/^\s*([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
		if (item) result[item[1]] = item[2].trim();
	}
	return result;
}

function convertMarkdown(content) {
	const frontmatter = extractFrontmatter(content);
	let body = String(content || "");
	if (frontmatter !== null) {
		body = body.replace(/^---\s*\n[\s\S]*?\n---(?:\s*\n|$)/, "");
	}
	const html = marked.parse(body);
	return { html: typeof html === "string" ? html : "", frontmatter };
}

export const REPORT_FILES = [
	{ key: "REPORT", file: "REPORT.md" },
	{ key: "TASKS", file: "TASKS.md" },
	{ key: "BLOCKERS", file: "BLOCKERS.md" },
	{ key: "EVIDENCE", file: "EVIDENCE.md" },
	{ key: "STATUS", file: "STATUS.md" },
];

export const STATUS_FILE_NAMES = [".agent-status.json", "agent-status.json"];
export const CONFIG_FILE_NAME = ".agent-viewer.json";

const SKIP_DIRS = new Set([
	"node_modules",
	".git",
	".hg",
	".svn",
	"dist",
	"build",
	"coverage",
	".next",
	".cache",
	"vendor",
	"target",
]);

const PLAN_DIRS = ["plans", "plan", "planning", join("docs", "plans"), join("docs", "plan")];
const MAX_UNITS_WITH_CONTENT = 1000;
const MAX_CATALOG_ITEMS = 200;
const MAX_FILE_BYTES = 512 * 1024;

const FILE_CACHE = new Map();
const MARKDOWN_CACHE = new Map();
const MAX_MARKDOWN_BYTES = 64 * 1024;

async function readFileSafe(filePath, baseDir = null) {
	let stats;
	try {
		stats = await stat(filePath);
	} catch {
		return null;
	}
	if (!stats.isFile() || stats.size > MAX_FILE_BYTES) return null;

	let realPath;
	try {
		realPath = await realpath(filePath);
	} catch {
		return null;
	}

	if (baseDir) {
		let realBase;
		try {
			realBase = await realpath(baseDir);
		} catch {
			return null;
		}
		if (realPath !== realBase && !realPath.startsWith(realBase + sep)) return null;
	}

	const key = `${realPath}:${stats.mtimeMs}:${stats.size}`;
	if (FILE_CACHE.has(key)) return FILE_CACHE.get(key);

	const content = await readFile(filePath, "utf8");
	if (FILE_CACHE.size > 10000) FILE_CACHE.clear();
	FILE_CACHE.set(key, content);
	return content;
}

async function mapWithLimit(items, limit, fn) {
	const results = new Array(items.length);
	let index = 0;
	const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (index < items.length) {
			const current = index++;
			results[current] = await fn(items[current], current);
		}
	});
	await Promise.all(workers);
	return results;
}

function toPosix(path) {
	return path.replace(/\\/g, "/");
}

function slugify(value) {
	return (
		String(value || "")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "") || "item"
	);
}

function formatName(value) {
	return String(value || "")
		.replace(/[-_]+/g, " ")
		.replace(/\b\w/g, (char) => char.toUpperCase());
}

async function readTextSafe(filePath, baseDir = null) {
	return readFileSafe(filePath, baseDir);
}

function firstHeading(markdown, fallback) {
	const match = String(markdown || "").match(/^\s*#\s+(.+)$/m);
	return match ? match[1].trim() : fallback;
}

async function readMarkdownFile(filePath, baseDir = null) {
	const raw = await readFileSafe(filePath, baseDir);
	if (raw === null) return null;

	let stats;
	try {
		stats = await stat(filePath);
	} catch {
		stats = null;
	}
	let realPath = filePath;
	try {
		realPath = await realpath(filePath);
	} catch {
		// Keep the original path as the cache key.
	}
	const key = `${realPath}:${stats ? stats.mtimeMs : 0}:${stats ? stats.size : raw.length}`;
	let converted = MARKDOWN_CACHE.get(key);
	if (!converted) {
		const source =
			raw.length > MAX_MARKDOWN_BYTES
				? `${raw.slice(0, MAX_MARKDOWN_BYTES)}

... (truncated)
`
				: raw;
		converted = convertMarkdown(source);
		if (MARKDOWN_CACHE.size > 5000) MARKDOWN_CACHE.clear();
		MARKDOWN_CACHE.set(key, converted);
	}

	return {
		raw,
		html: converted.html || "",
		frontmatter: converted.frontmatter || null,
		title: firstHeading(raw, basename(filePath, extname(filePath))),
	};
}

/**
 * Extract checkbox tasks from a markdown file.
 * @param {string} markdown
 * @returns {{text: string, done: boolean, status: string}[]}
 */
export function extractTasks(markdown) {
	const tasks = [];
	const lines = String(markdown || "").split(/\r?\n/);
	for (const line of lines) {
		const match = line.match(/^\s*[-*+]\s+\[([ xX~!])\]\s+(.+?)\s*$/);
		if (!match) continue;
		const mark = match[1];
		const done = mark === "x" || mark === "X";
		const status = done ? "done" : mark === "~" ? "in-progress" : mark === "!" ? "blocked" : "open";
		tasks.push({ text: match[2].replace(/\s+/g, " ").trim(), done, status });
	}
	return tasks;
}

/**
 * Extract blockers from a BLOCKERS.md style markdown file.
 * @param {string} markdown
 * @returns {{text: string, done: boolean}[]}
 */
export function extractBlockers(markdown) {
	const blockers = [];
	const lines = String(markdown || "").split(/\r?\n/);
	for (const line of lines) {
		if (/^\s*#/.test(line)) continue;
		const checkbox = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.+?)\s*$/);
		if (checkbox) {
			blockers.push({
				text: checkbox[2].replace(/\s+/g, " ").trim(),
				done: checkbox[1].toLowerCase() === "x",
			});
			continue;
		}
		const item = line.match(/^\s*(?:[-*+]|\d+\.)\s+(.+?)\s*$/);
		if (item) {
			const text = item[1].replace(/\s+/g, " ").trim();
			if (text) blockers.push({ text, done: false });
		}
	}
	return blockers;
}

/**
 * Parse a UNITS-INDEX.tsv style task index.
 * First row is the header. Supported columns include unit_id/id, status, text,
 * file, area, source_file, line, kind and pixels_needed.
 *
 * @param {string} content
 * @returns {{headers: string[], rows: object[]}}
 */
export function parseUnitsIndex(content) {
	const lines = String(content || "")
		.split(/\r?\n/)
		.filter((line) => line.trim() !== "");
	if (lines.length === 0) return { headers: [], rows: [] };

	const headers = lines[0].split("\t").map((header) => header.trim());
	const rows = [];
	for (let i = 1; i < lines.length; i++) {
		const cells = lines[i].split("\t");
		const raw = {};
		for (let j = 0; j < headers.length; j++) {
			raw[headers[j]] = (cells[j] ?? "").trim();
		}
		const id = raw.unit_id || raw.id || raw.unit || `row-${i}`;
		const status = (raw.status || "").toLowerCase();
		const done = ["done", "complete", "completed", "x"].includes(status);
		const pixelsRaw = raw.pixels_needed ?? raw.pixels ?? "";
		const pixels =
			pixelsRaw !== "" && Number.isFinite(Number(pixelsRaw)) ? Number(pixelsRaw) : null;
		rows.push({
			id,
			area: raw.area || "",
			sourceFile: raw.source_file || raw.source || "",
			line: raw.line || "",
			kind: raw.kind || "",
			text: raw.text || raw.title || "",
			pixels,
			status: status || "unknown",
			done,
			file: raw.file || "",
			extra: raw,
		});
	}
	return { headers, rows };
}

async function readStatusFile(projectDir, warnings, projectName) {
	for (const fileName of STATUS_FILE_NAMES) {
		const filePath = join(projectDir, fileName);
		if (!existsSync(filePath)) continue;
		const raw = await readTextSafe(filePath, projectDir);
		if (raw === null) {
			warnings.push(`${projectName}: could not read ${fileName}`);
			return { data: null, file: fileName };
		}
		try {
			const parsed = JSON.parse(raw);
			const result = normalizeStatusData(parsed);
			for (const error of result.errors) warnings.push(`${projectName}: ${fileName}: ${error}`);
			return { data: result.value, file: fileName };
		} catch (error) {
			warnings.push(`${projectName}: ${fileName}: invalid JSON (${error.message})`);
			return { data: null, file: fileName };
		}
	}
	return { data: null, file: null };
}

async function findUnitsIndexes(projectDir) {
	const found = [];
	const walk = async (dir, depth) => {
		if (depth > 2) return;
		let entries = [];
		try {
			entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
				a.name.localeCompare(b.name),
			);
		} catch {
			return;
		}
		for (const entry of entries) {
			if (entry.isSymbolicLink()) continue;
			if (entry.isFile() && entry.name === "UNITS-INDEX.tsv") {
				found.push(join(dir, entry.name));
			} else if (entry.isDirectory() && !SKIP_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
				await walk(join(dir, entry.name), depth + 1);
			}
		}
	};
	await walk(projectDir, 0);
	return found;
}

async function readUnitsIndexes(projectDir, projectRel, warnings, projectName) {
	const indexes = [];
	for (const indexPath of await findUnitsIndexes(projectDir)) {
		const content = await readTextSafe(indexPath, projectDir);
		if (content === null) {
			warnings.push(`${projectName}: could not read ${toPosix(relative(projectDir, indexPath))}`);
			continue;
		}
		const parsed = parseUnitsIndex(content);
		if (parsed.headers.length === 0) continue;
		const indexDir = dirname(indexPath);
		const indexRel = toPosix(relative(projectDir, indexPath));
		const indexId = slugify(indexRel.replace(/\.tsv$/i, ""));
		const includeContent = parsed.rows.length <= MAX_UNITS_WITH_CONTENT;
		let mtime = null;
		try {
			mtime = (await stat(indexPath)).mtime.toISOString();
		} catch {
			mtime = null;
		}
		const units = await Promise.all(
			parsed.rows.map(async (row) => {
				let contentHtml = "";
				if (includeContent && row.file) {
					const unitPath = join(indexDir, row.file);
					if (existsSync(unitPath) && extname(unitPath).toLowerCase() === ".md") {
						const md = await readMarkdownFile(unitPath, projectDir);
						if (md) contentHtml = md.html;
					}
				}
				return {
					...row,
					indexId,
					indexFile: indexRel,
					contentHtml,
				};
			}),
		);
		const done = units.filter((unit) => unit.done).length;
		const total = units.length;
		indexes.push({
			id: indexId,
			file: indexRel,
			projectRel,
			mtime,
			headers: parsed.headers,
			total,
			done,
			percent: total > 0 ? Math.round((done / total) * 100) : null,
			units,
		});
	}
	return indexes;
}

async function collectPlanFiles(projectDir) {
	const files = [];
	const seen = new Set();
	const add = async (filePath) => {
		const rel = toPosix(relative(projectDir, filePath));
		if (seen.has(rel)) return;
		seen.add(rel);
		const md = await readMarkdownFile(filePath, projectDir);
		if (!md) return;
		files.push({
			id: slugify(rel.replace(/\.md$/i, "")),
			file: rel,
			title: md.title,
			html: md.html,
			mtime: (await stat(filePath)).mtime.toISOString(),
		});
	};

	for (const name of ["PLAN.md", "ROADMAP.md"]) {
		const filePath = join(projectDir, name);
		if (existsSync(filePath)) await add(filePath);
	}

	const walk = async (dir, depth) => {
		if (depth > 3) return;
		let entries = [];
		try {
			entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
				a.name.localeCompare(b.name),
			);
		} catch {
			return;
		}
		for (const entry of entries) {
			if (entry.isSymbolicLink()) continue;
			const fullPath = join(dir, entry.name);
			if (entry.isDirectory()) {
				if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith("."))
					await walk(fullPath, depth + 1);
			} else if (entry.isFile() && extname(entry.name).toLowerCase() === ".md") {
				await add(fullPath);
			}
		}
	};
	for (const dir of PLAN_DIRS) {
		const fullDir = join(projectDir, dir);
		if (existsSync(fullDir) && (await stat(fullDir)).isDirectory()) await walk(fullDir, 0);
	}
	return files.sort((a, b) => a.file.localeCompare(b.file));
}

async function readReports(projectDir, warnings, projectName) {
	const reports = {};
	for (const { key, file } of REPORT_FILES) {
		const filePath = join(projectDir, file);
		if (!existsSync(filePath)) {
			reports[key] = { key, file, present: false, html: "", mtime: null };
			continue;
		}
		const md = await readMarkdownFile(filePath, projectDir);
		if (!md) {
			warnings.push(`${projectName}: could not read ${file}`);
			reports[key] = { key, file, present: false, html: "", mtime: null };
			continue;
		}
		reports[key] = {
			key,
			file,
			present: true,
			html: md.html,
			mtime: (await stat(filePath)).mtime.toISOString(),
		};
	}
	return reports;
}

/**
 * Read git branch, last commit and dirty count for a directory.
 * Returns available:false when git data is not available.
 *
 * @param {string} dir
 * @returns {{available: boolean, branch: string|null, lastCommit: {hash: string, date: string, subject: string}|null, dirtyCount: number}}
 */
export function readGitState(dir) {
	const runGit = (args) =>
		execFileSync("git", ["-C", dir, ...args], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 3000,
		}).trim();

	try {
		const branch = runGit(["rev-parse", "--abbrev-ref", "HEAD"]);
		const logLine = runGit(["log", "-1", "--format=%h%x1f%cI%x1f%s"]);
		const parts = logLine.split("\x1f");
		const status = runGit(["status", "--porcelain"]);
		const dirtyCount = status === "" ? 0 : status.split(/\r?\n/).filter(Boolean).length;
		return {
			available: true,
			branch,
			lastCommit: {
				hash: parts[0] || "",
				date: parts[1] || "",
				subject: parts.slice(2).join("\x1f") || "",
			},
			dirtyCount,
		};
	} catch {
		return { available: false, branch: null, lastCommit: null, dirtyCount: 0 };
	}
}

async function hasProjectMarkers(dir) {
	if (!existsSync(dir)) return false;
	let st;
	try {
		st = await stat(dir);
	} catch {
		return false;
	}
	if (!st.isDirectory()) return false;
	for (const { file } of REPORT_FILES) {
		if (existsSync(join(dir, file))) return true;
	}
	for (const name of STATUS_FILE_NAMES) {
		if (existsSync(join(dir, name))) return true;
	}
	if (existsSync(join(dir, "UNITS-INDEX.tsv"))) return true;
	if (existsSync(join(dir, "PLAN.md")) || existsSync(join(dir, "ROADMAP.md"))) return true;
	for (const planDir of PLAN_DIRS) {
		if (existsSync(join(dir, planDir))) return true;
	}
	if (existsSync(join(dir, ".git"))) return true;
	return false;
}

/**
 * Load workspace config from an explicit file or from .agent-viewer.json.
 * @param {string} workspaceDir
 * @param {string|null} configPath
 * @returns {{config: object, configPath: string|null, warnings: string[]}}
 */
export async function loadWorkspaceConfig(workspaceDir, configPath = null) {
	const warnings = [];
	const candidates = [];
	if (configPath) {
		candidates.push(resolve(configPath));
	} else {
		candidates.push(join(workspaceDir, CONFIG_FILE_NAME));
		candidates.push(join(process.cwd(), CONFIG_FILE_NAME));
	}
	const seen = new Set();
	for (const candidate of candidates) {
		if (seen.has(candidate)) continue;
		seen.add(candidate);
		if (!existsSync(candidate)) continue;
		const raw = await readTextSafe(candidate);
		if (raw === null) {
			warnings.push(`Could not read config file ${basename(candidate)}`);
			return { config: {}, configPath: candidate, warnings };
		}
		try {
			const parsed = JSON.parse(raw);
			if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
				warnings.push(`Config file ${basename(candidate)} must contain a JSON object`);
				return { config: {}, configPath: candidate, warnings };
			}
			return { config: parsed, configPath: candidate, warnings };
		} catch (error) {
			warnings.push(`Config file ${basename(candidate)} is not valid JSON: ${error.message}`);
			return { config: {}, configPath: candidate, warnings };
		}
	}
	if (configPath) warnings.push(`Config file not found: ${configPath}`);
	return { config: {}, configPath: null, warnings };
}

/**
 * Resolve the workspace directory and config file from CLI options.
 * @param {{path?: string|null, config?: string|null, cwd?: string}} options
 * @returns {{workspaceDir: string, configPath: string|null, config: object, warnings: string[]}}
 */
export async function resolveWorkspaceTarget({
	path = null,
	config = null,
	cwd = process.cwd(),
} = {}) {
	const warnings = [];
	if (path) {
		const workspaceDir = resolve(cwd, path);
		const loaded = await loadWorkspaceConfig(workspaceDir, config);
		warnings.push(...loaded.warnings);
		return {
			workspaceDir,
			configPath: loaded.configPath,
			config: loaded.config,
			warnings,
		};
	}

	let configPath = config ? resolve(cwd, config) : null;
	if (!configPath) {
		for (const candidate of [
			join(resolve(cwd), CONFIG_FILE_NAME),
			join(resolve(cwd), "example-data", CONFIG_FILE_NAME),
		]) {
			if (existsSync(candidate)) {
				configPath = candidate;
				break;
			}
		}
	}

	if (configPath && existsSync(configPath)) {
		const loaded = await loadWorkspaceConfig(dirname(configPath), configPath);
		warnings.push(...loaded.warnings);
		const base = dirname(configPath);
		const workspaceDir = loaded.config.workspace ? resolve(base, loaded.config.workspace) : base;
		return {
			workspaceDir,
			configPath: loaded.configPath,
			config: loaded.config,
			warnings,
		};
	}
	if (config) warnings.push(`Config file not found: ${config}`);
	return {
		workspaceDir: resolve(cwd),
		configPath: null,
		config: {},
		warnings,
	};
}

async function findProjectDirs(workspaceDir, config) {
	if (Array.isArray(config.projects) && config.projects.length > 0) {
		const dirs = [];
		for (const entry of config.projects) {
			const rel = typeof entry === "string" ? entry : entry?.path;
			if (typeof rel !== "string" || rel.trim() === "") continue;
			const full = resolve(workspaceDir, rel);
			if (existsSync(full) && (await stat(full)).isDirectory()) {
				dirs.push({
					dir: full,
					displayName: typeof entry === "object" && entry?.name ? String(entry.name) : null,
				});
			}
		}
		return dirs;
	}

	if (await hasProjectMarkers(workspaceDir)) {
		return [{ dir: workspaceDir, displayName: null }];
	}

	const dirs = [];
	let entries = [];
	try {
		entries = (await readdir(workspaceDir, { withFileTypes: true })).sort((a, b) =>
			a.name.localeCompare(b.name),
		);
	} catch {
		return dirs;
	}
	for (const entry of entries) {
		if (entry.isSymbolicLink()) continue;
		if (!entry.isDirectory()) continue;
		if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
		const full = join(workspaceDir, entry.name);
		if (await hasProjectMarkers(full)) dirs.push({ dir: full, displayName: null });
	}
	return dirs;
}

/**
 * Read one project folder.
 * @param {string} projectDir
 * @param {string} workspaceRoot
 * @param {{displayName?: string|null, id?: string}} [options]
 * @returns {object}
 */
export async function readProject(projectDir, workspaceRoot, options = {}) {
	const warnings = [];
	const relPath = toPosix(relative(workspaceRoot, projectDir)) || basename(projectDir);
	const fallbackName = formatName(basename(projectDir));
	const id = options.id || slugify(relPath);

	const statusFile = await readStatusFile(projectDir, warnings, relPath);
	const statusData = statusFile.data;
	const name = options.displayName || statusData?.project || fallbackName;

	const reports = await readReports(projectDir, warnings, relPath);
	const tasksRaw = reports.TASKS.present
		? (await readTextSafe(join(projectDir, "TASKS.md"), projectDir)) || ""
		: "";
	const tasksFromRaw = extractTasks(tasksRaw);
	const blockersRaw = reports.BLOCKERS.present
		? (await readTextSafe(join(projectDir, "BLOCKERS.md"), projectDir)) || ""
		: "";
	const blockers = extractBlockers(blockersRaw);
	const planFiles = await collectPlanFiles(projectDir);
	const unitsIndexes = await readUnitsIndexes(projectDir, relPath, warnings, relPath);
	const git = readGitState(projectDir);

	let percent = null;
	let percentSource = null;
	if (typeof statusData?.percent === "number") {
		percent = statusData.percent;
		percentSource = "status";
	} else if (statusData?.tasks && statusData.tasks.total > 0) {
		percent = Math.round((statusData.tasks.done / statusData.tasks.total) * 100);
		percentSource = "status-tasks";
	} else {
		const indexWithUnits = unitsIndexes.find((index) => index.percent !== null);
		if (indexWithUnits) {
			percent = indexWithUnits.percent;
			percentSource = "units-index";
		} else if (tasksFromRaw.length > 0) {
			const done = tasksFromRaw.filter((task) => task.done).length;
			percent = Math.round((done / tasksFromRaw.length) * 100);
			percentSource = "tasks";
		}
	}

	const activityDates = [];
	if (statusData?.updatedAt) {
		activityDates.push({ at: statusData.updatedAt, source: "status" });
	}
	if (git.available && git.lastCommit?.date) {
		activityDates.push({ at: git.lastCommit.date, source: "git" });
	}
	for (const report of Object.values(reports)) {
		if (report.present && report.mtime) activityDates.push({ at: report.mtime, source: "file" });
	}
	for (const index of unitsIndexes) {
		if (index.mtime) activityDates.push({ at: index.mtime, source: "file" });
	}
	for (const planFile of planFiles) {
		if (planFile.mtime) activityDates.push({ at: planFile.mtime, source: "file" });
	}
	activityDates.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
	const lastActivity = activityDates[0] || { at: null, source: null };

	const agents = (statusData?.agents || []).map((agent) => ({
		...agent,
		projectId: id,
		projectName: name,
	}));

	const hasData = Boolean(
		statusData ||
			Object.values(reports).some((report) => report.present) ||
			planFiles.length > 0 ||
			unitsIndexes.some((index) => index.total > 0) ||
			git.available,
	);

	return {
		id,
		name,
		path: relPath,
		summary: statusData?.summary || "",
		status: statusData?.status || "unknown",
		statusFile: statusFile.file,
		statusData,
		reports,
		tasks: tasksFromRaw,
		blockers,
		planFiles,
		unitsIndexes,
		git,
		percent,
		percentSource,
		lastActivity,
		agents,
		hasData,
		warnings,
	};
}

async function readCatalog(workspaceDir, warnings) {
	const skills = [];
	const workflows = [];
	const seen = new Set();

	const walk = async (dir, depth) => {
		if (depth > 5 || skills.length + workflows.length >= MAX_CATALOG_ITEMS) return;
		let entries = [];
		try {
			entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
				a.name.localeCompare(b.name),
			);
		} catch {
			return;
		}
		for (const entry of entries) {
			if (entry.isSymbolicLink()) continue;
			if (skills.length + workflows.length >= MAX_CATALOG_ITEMS) return;
			const fullPath = join(dir, entry.name);
			if (entry.isDirectory()) {
				if (SKIP_DIRS.has(entry.name)) continue;
				if (entry.name === "example-data" && dir === workspaceDir) continue;
				await walk(fullPath, depth + 1);
				continue;
			}
			if (!entry.isFile()) continue;
			const lower = entry.name.toLowerCase();
			const isSkill = lower === "skill.md";
			const rel = toPosix(relative(workspaceDir, fullPath));
			if (seen.has(rel)) continue;
			const parentName = basename(dir);
			const isWorkflow =
				lower === "workflow.md" ||
				lower.endsWith(".workflow.md") ||
				(lower.endsWith(".md") && parentName.toLowerCase() === "workflows");
			if (!isSkill && !isWorkflow) continue;
			if (isSkill || isWorkflow) {
				const md = await readMarkdownFile(fullPath, workspaceDir);
				if (!md) continue;
				seen.add(rel);
				const fm = md.frontmatter || {};
				const item = {
					id: `${isSkill ? "skill" : "workflow"}-${slugify(rel)}`,
					type: isSkill ? "skill" : "workflow",
					name:
						(typeof fm.name === "string" && fm.name.trim()) ||
						formatName(isSkill ? parentName : basename(entry.name, extname(entry.name))),
					description:
						(typeof fm.description === "string" && fm.description.trim()) || md.title || "",
					file: rel,
					html: md.html,
				};
				if (isSkill) skills.push(item);
				else workflows.push(item);
			}
		}
	};

	await walk(workspaceDir, 0);
	return { skills, workflows };
}

/**
 * Build the complete workspace model.
 * @param {string} workspaceDir
 * @param {{configPath?: string|null, config?: object|null, warnings?: string[]}} [options]
 * @returns {object}
 */
export async function buildWorkspaceModel(workspaceDir, options = {}) {
	const root = resolve(workspaceDir);
	if (!existsSync(root) || !(await stat(root)).isDirectory()) {
		throw new Error(`Workspace path does not exist or is not a directory: ${workspaceDir}`);
	}

	const warnings = [...(options.warnings || [])];
	let config = options.config || null;
	if (!config) {
		const loaded = await loadWorkspaceConfig(root, options.configPath || null);
		config = loaded.config;
		warnings.push(...loaded.warnings);
	}

	const dirs = await findProjectDirs(root, config);
	const usedIds = new Map();
	const prepared = dirs.map(({ dir, displayName }) => {
		let id = slugify(toPosix(relative(root, dir)) || basename(dir));
		if (usedIds.has(id)) {
			usedIds.set(id, usedIds.get(id) + 1);
			id = `${id}-${usedIds.get(id)}`;
		} else {
			usedIds.set(id, 1);
		}
		return { dir, displayName: displayName || null, id };
	});
	const projects = await mapWithLimit(prepared, 8, async ({ dir, displayName, id }) => {
		const project = await readProject(dir, root, { displayName, id });
		warnings.push(...project.warnings);
		return project;
	});

	const activity = [];
	for (const project of projects) {
		for (const agent of project.agents) activity.push(agent);
	}

	const catalog = await readCatalog(root, warnings);

	return {
		name:
			typeof config.name === "string" && config.name.trim()
				? config.name.trim()
				: formatName(basename(root)),
		generatedAt: new Date().toISOString(),
		projects,
		activity,
		catalog,
		warnings,
	};
}
