export const STATUS_SCHEMA_ID = "agent-viewer/status@1";

export const PROJECT_STATUSES = ["active", "blocked", "idle", "done", "paused", "unknown"];
export const AGENT_STATES = ["running", "idle", "blocked", "done", "waiting", "unknown"];

function isPlainObject(value) {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isIsoDate(value) {
	if (typeof value !== "string" || value.trim() === "") return false;
	const time = Date.parse(value);
	return Number.isFinite(time);
}

export function normalizeProjectStatus(value) {
	if (typeof value !== "string") return null;
	const status = value.trim().toLowerCase();
	return PROJECT_STATUSES.includes(status) ? status : null;
}

export function normalizeAgentState(value) {
	if (typeof value !== "string") return null;
	const state = value.trim().toLowerCase();
	return AGENT_STATES.includes(state) ? state : null;
}

/**
 * Validate and normalize an agent-status file.
 * Unknown extra fields are kept as-is. Invalid values are reported in errors.
 *
 * @param {*} raw - Parsed JSON value
 * @returns {{valid: boolean, errors: string[], value: object|null}}
 */
export function normalizeStatusData(raw) {
	const errors = [];

	if (!isPlainObject(raw)) {
		return { valid: false, errors: ["Status file must be a JSON object"], value: null };
	}

	if (raw.schema !== undefined) {
		if (typeof raw.schema !== "string" || raw.schema !== STATUS_SCHEMA_ID) {
			errors.push(`Unsupported schema "${String(raw.schema)}". Expected "${STATUS_SCHEMA_ID}".`);
		}
	}

	const value = {
		schema: typeof raw.schema === "string" ? raw.schema : STATUS_SCHEMA_ID,
		project: null,
		summary: "",
		status: "unknown",
		percent: null,
		updatedAt: null,
		tasks: null,
		agents: [],
	};

	if (raw.project !== undefined) {
		if (typeof raw.project !== "string" || raw.project.trim() === "") {
			errors.push('Field "project" must be a non-empty string');
		} else {
			value.project = raw.project.trim();
		}
	}

	if (raw.summary !== undefined) {
		if (typeof raw.summary !== "string") {
			errors.push('Field "summary" must be a string');
		} else {
			value.summary = raw.summary.trim();
		}
	}

	if (raw.status !== undefined) {
		const status = normalizeProjectStatus(raw.status);
		if (!status) {
			errors.push(
				`Invalid status "${String(raw.status)}". Use one of: ${PROJECT_STATUSES.join(", ")}.`,
			);
		} else {
			value.status = status;
		}
	}

	if (raw.percent !== undefined && raw.percent !== null) {
		if (typeof raw.percent !== "number" || !Number.isFinite(raw.percent)) {
			errors.push('Field "percent" must be a number from 0 to 100');
		} else if (raw.percent < 0 || raw.percent > 100) {
			errors.push('Field "percent" must be from 0 to 100');
		} else {
			value.percent = Math.round(raw.percent * 10) / 10;
		}
	}

	if (raw.updatedAt !== undefined && raw.updatedAt !== null) {
		if (!isIsoDate(raw.updatedAt)) {
			errors.push('Field "updatedAt" must be an ISO date string');
		} else {
			value.updatedAt = raw.updatedAt;
		}
	}

	if (raw.tasks !== undefined && raw.tasks !== null) {
		if (!isPlainObject(raw.tasks)) {
			errors.push('Field "tasks" must be an object with "done" and "total"');
		} else {
			const done = raw.tasks.done;
			const total = raw.tasks.total;
			const taskErrors = [];
			if (!Number.isInteger(done) || done < 0) {
				taskErrors.push('Field "tasks.done" must be a non-negative integer');
			}
			if (!Number.isInteger(total) || total < 0) {
				taskErrors.push('Field "tasks.total" must be a non-negative integer');
			}
			if (Number.isInteger(done) && Number.isInteger(total) && done > total) {
				taskErrors.push('Field "tasks.done" cannot be greater than "tasks.total"');
			}
			errors.push(...taskErrors);
			if (taskErrors.length === 0) {
				value.tasks = { done, total };
			}
		}
	}

	if (raw.agents !== undefined && raw.agents !== null) {
		if (!Array.isArray(raw.agents)) {
			errors.push('Field "agents" must be an array');
		} else {
			for (let i = 0; i < raw.agents.length; i++) {
				const agent = raw.agents[i];
				const prefix = `agents[${i}]`;
				if (!isPlainObject(agent)) {
					errors.push(`${prefix} must be an object`);
					continue;
				}
				if (typeof agent.name !== "string" || agent.name.trim() === "") {
					errors.push(`${prefix}.name must be a non-empty string`);
					continue;
				}
				const entry = {
					name: agent.name.trim(),
					role: typeof agent.role === "string" ? agent.role.trim() : "",
					state: "unknown",
					task: typeof agent.task === "string" ? agent.task.trim() : "",
					startedAt: null,
					updatedAt: null,
				};
				if (agent.state !== undefined) {
					const state = normalizeAgentState(agent.state);
					if (!state) {
						errors.push(
							`${prefix}.state is invalid "${String(agent.state)}". Use one of: ${AGENT_STATES.join(", ")}.`,
						);
					} else {
						entry.state = state;
					}
				}
				if (agent.task !== undefined && typeof agent.task !== "string") {
					errors.push(`${prefix}.task must be a string`);
				}
				if (agent.role !== undefined && typeof agent.role !== "string") {
					errors.push(`${prefix}.role must be a string`);
				}
				if (agent.startedAt !== undefined && agent.startedAt !== null) {
					if (!isIsoDate(agent.startedAt)) {
						errors.push(`${prefix}.startedAt must be an ISO date string`);
					} else {
						entry.startedAt = agent.startedAt;
					}
				}
				if (agent.updatedAt !== undefined && agent.updatedAt !== null) {
					if (!isIsoDate(agent.updatedAt)) {
						errors.push(`${prefix}.updatedAt must be an ISO date string`);
					} else {
						entry.updatedAt = agent.updatedAt;
					}
				}
				value.agents.push(entry);
			}
		}
	}

	const known = new Set([
		"schema",
		"project",
		"summary",
		"status",
		"percent",
		"updatedAt",
		"tasks",
		"agents",
	]);
	for (const [key, entry] of Object.entries(raw)) {
		if (!known.has(key)) value[key] = entry;
	}

	return { valid: errors.length === 0, errors, value };
}
