import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	AGENT_STATES,
	PROJECT_STATUSES,
	STATUS_SCHEMA_ID,
	normalizeStatusData,
} from "../../src/data/status-schema.js";

describe("status schema", () => {
	it("accepts a full valid status file", () => {
		const result = normalizeStatusData({
			schema: STATUS_SCHEMA_ID,
			project: "Aurora Notes",
			summary: "A short summary.",
			status: "Active",
			percent: 72.46,
			updatedAt: "2026-12-18T09:30:00Z",
			tasks: { done: 18, total: 25 },
			agents: [
				{
					name: "builder",
					role: "implementation",
					state: "running",
					task: "Build the search index",
					startedAt: "2026-12-18T08:10:00Z",
					updatedAt: "2026-12-18T09:42:00Z",
				},
			],
		});

		assert.equal(result.valid, true);
		assert.deepEqual(result.errors, []);
		assert.equal(result.value.project, "Aurora Notes");
		assert.equal(result.value.status, "active");
		assert.equal(result.value.percent, 72.5);
		assert.deepEqual(result.value.tasks, { done: 18, total: 25 });
		assert.equal(result.value.agents.length, 1);
		assert.equal(result.value.agents[0].state, "running");
	});

	it("accepts a minimal empty object with defaults", () => {
		const result = normalizeStatusData({});
		assert.equal(result.valid, true);
		assert.equal(result.value.status, "unknown");
		assert.equal(result.value.percent, null);
		assert.deepEqual(result.value.agents, []);
	});

	it("rejects non-object values", () => {
		for (const raw of [null, [], "text", 42]) {
			const result = normalizeStatusData(raw);
			assert.equal(result.valid, false);
			assert.equal(result.value, null);
			assert.equal(result.errors.length, 1);
		}
	});

	it("reports an unsupported schema id", () => {
		const result = normalizeStatusData({ schema: "other/status@9" });
		assert.equal(result.valid, false);
		assert.match(result.errors[0], /Unsupported schema/);
	});

	it("reports an invalid project status", () => {
		const result = normalizeStatusData({ status: "sleeping" });
		assert.equal(result.valid, false);
		assert.match(result.errors[0], /Invalid status/);
		assert.ok(PROJECT_STATUSES.includes(result.value.status));
	});

	it("reports percent values outside 0 to 100 and non-numbers", () => {
		for (const percent of [-1, 101, "50", Number.NaN]) {
			const result = normalizeStatusData({ percent });
			assert.equal(result.valid, false);
			assert.ok(result.errors.some((error) => /percent/.test(error)));
		}
	});

	it("reports a bad updatedAt date", () => {
		const result = normalizeStatusData({ updatedAt: "not-a-date" });
		assert.equal(result.valid, false);
		assert.match(result.errors[0], /updatedAt/);
	});

	it("reports task counters where done is greater than total", () => {
		const result = normalizeStatusData({ tasks: { done: 5, total: 2 } });
		assert.equal(result.valid, false);
		assert.match(result.errors[0], /greater than/);
		assert.equal(result.value.tasks, null);
	});

	it("reports bad agent entries and keeps valid ones", () => {
		const result = normalizeStatusData({
			agents: [
				{ name: "ok-agent", state: "idle" },
				{ state: "running" },
				{ name: "bad-state", state: "flying" },
			],
		});
		assert.equal(result.valid, false);
		assert.equal(result.value.agents.length, 2);
		assert.deepEqual(
			result.value.agents.map((agent) => agent.name),
			["ok-agent", "bad-state"],
		);
		assert.ok(AGENT_STATES.includes(result.value.agents[1].state));
		assert.ok(result.errors.some((error) => /agents\[1\]\.name/.test(error)));
		assert.ok(result.errors.some((error) => /agents\[2\]\.state/.test(error)));
	});

	it("reports a non-array agents field", () => {
		const result = normalizeStatusData({ agents: { name: "one" } });
		assert.equal(result.valid, false);
		assert.match(result.errors[0], /must be an array/);
	});

	it("keeps unknown extra fields", () => {
		const result = normalizeStatusData({ status: "idle", owner: "team-a" });
		assert.equal(result.valid, true);
		assert.equal(result.value.owner, "team-a");
	});
});
