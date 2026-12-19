import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	buildTimelineItems,
	clampPaneSize,
	formatJson,
	parseComposerInput,
	suggestMentions,
} from "../../app/lib.js";

describe("clampPaneSize", () => {
	it("clamps within range", () => {
		assert.equal(clampPaneSize(50, 100, 400, 200), 100);
		assert.equal(clampPaneSize(500, 100, 400, 200), 400);
		assert.equal(clampPaneSize(250, 100, 400, 200), 250);
	});
	it("falls back on bad input", () => {
		assert.equal(clampPaneSize("x", 100, 400, 200), 200);
		assert.equal(clampPaneSize(Number.NaN, 100, 400, 200), 200);
		assert.equal(clampPaneSize(undefined, 100, 400, 200), 200);
	});
});

describe("formatJson", () => {
	it("formats objects", () => {
		assert.equal(formatJson({ a: 1 }), '{\n  "a": 1\n}');
	});
	it("handles non-serializable", () => {
		const circular = {};
		circular.self = circular;
		assert.ok(typeof formatJson(circular) === "string");
	});
});

describe("buildTimelineItems", () => {
	it("returns items sorted by time", () => {
		const model = {
			projects: [
				{
					id: "p1",
					name: "P1",
					agents: [
						{ name: "builder", state: "running", task: "work", updatedAt: "2026-12-18T09:00:00Z" },
					],
					tasks: [{ text: "task A", status: "in-progress", done: false }],
				},
			],
		};
		const items = buildTimelineItems(model);
		assert.ok(items.length >= 2);
		assert.equal(items[0].kind, "agent");
	});
	it("returns empty for empty model", () => {
		assert.deepEqual(buildTimelineItems({}), []);
		assert.deepEqual(buildTimelineItems(null), []);
	});
});

describe("parseComposerInput", () => {
	it("extracts mentions", () => {
		const r = parseComposerInput("hello @alice and @bob /handoff");
		assert.deepEqual(r.mentions, ["alice", "bob"]);
		assert.equal(r.hasHandoff, true);
	});
	it("handles no mentions", () => {
		const r = parseComposerInput("just text");
		assert.deepEqual(r.mentions, []);
		assert.equal(r.hasHandoff, false);
	});
});

describe("suggestMentions", () => {
	it("filters by query", () => {
		assert.deepEqual(suggestMentions("al", ["alice", "bob", "albert"]), ["alice", "albert"]);
	});
	it("returns first 8 when empty query", () => {
		const opts = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
		assert.equal(suggestMentions("", opts).length, 8);
	});
});

import {
	addSavedView,
	filterPinnedOnly,
	filterProjects,
	filterTasks,
	findSavedView,
	isPinned,
	loadPinnedOnly,
	loadSavedViews,
	pinProject,
	pinnedOnlyStorageKey,
	removeSavedView,
	savePinnedOnly,
	saveSavedViews,
	sortWithPinned,
	unpinProject,
} from "../../app/lib.js";

describe("filterProjects", () => {
	it("filters by state", () => {
		const ps = [
			{ name: "A", status: "active" },
			{ name: "B", status: "done" },
		];
		assert.equal(filterProjects(ps, { state: "active" }).length, 1);
		assert.equal(filterProjects(ps, { state: "all" }).length, 2);
	});
	it("filters by text", () => {
		const ps = [
			{ name: "Aurora", status: "active" },
			{ name: "Beacon", status: "done" },
		];
		assert.equal(filterProjects(ps, { query: "aur" }).length, 1);
	});
});

describe("filterTasks", () => {
	it("filters by state", () => {
		const ts = [
			{ text: "t1", status: "done" },
			{ text: "t2", status: "todo" },
		];
		assert.equal(filterTasks(ts, { state: "done" }).length, 1);
	});
	it("filters by text", () => {
		const ts = [
			{ text: "fix bug", status: "todo" },
			{ text: "add test", status: "todo" },
		];
		assert.equal(filterTasks(ts, { query: "bug" }).length, 1);
	});
});

describe("pinProject", () => {
	it("pins and unpins", () => {
		let p = [];
		p = pinProject(p, "a");
		assert.deepEqual(p, ["a"]);
		p = pinProject(p, "a");
		assert.deepEqual(p, ["a"]);
		p = unpinProject(p, "a");
		assert.deepEqual(p, []);
	});
	it("isPinned checks", () => {
		assert.equal(isPinned(["a"], "a"), true);
		assert.equal(isPinned(["a"], "b"), false);
	});
});

describe("sortWithPinned", () => {
	it("pinned first", () => {
		const ps = [
			{ id: "a", name: "A" },
			{ id: "b", name: "B" },
		];
		const sorted = sortWithPinned(ps, ["b"]);
		assert.equal(sorted[0].id, "b");
	});
});

describe("saved views", () => {
	it("add and remove", () => {
		let v = [];
		v = addSavedView(v, "MyView", { state: "active" });
		assert.equal(v.length, 1);
		assert.equal(findSavedView(v, "MyView").state.state, "active");
		v = removeSavedView(v, "MyView");
		assert.equal(v.length, 0);
	});
	it("add with empty name ignored", () => {
		const v = addSavedView([], "", { state: "active" });
		assert.equal(v.length, 0);
	});
	it("add replaces same name", () => {
		let v = addSavedView([], "X", { state: "a" });
		v = addSavedView(v, "X", { state: "b" });
		assert.equal(v.length, 1);
		assert.equal(findSavedView(v, "X").state.state, "b");
	});
	it("localStorage round trip", () => {
		const store = {};
		const storage = {
			getItem: (k) => store[k] ?? null,
			setItem: (k, v) => {
				store[k] = v;
			},
		};
		const v = addSavedView([], "V1", { state: "done" });
		saveSavedViews(storage, v);
		const loaded = loadSavedViews(storage);
		assert.equal(loaded.length, 1);
		assert.equal(loaded[0].name, "V1");
	});
});

describe("filterPinnedOnly", () => {
	it("returns all when disabled", () => {
		const projects = [{ id: "a" }, { id: "b" }];
		assert.deepEqual(
			filterPinnedOnly(projects, ["a"], false).map((p) => p.id),
			["a", "b"],
		);
	});
	it("returns pinned only when enabled", () => {
		const projects = [{ id: "a" }, { id: "b" }];
		assert.deepEqual(
			filterPinnedOnly(projects, ["a"], true).map((p) => p.id),
			["a"],
		);
	});
});

describe("scoped saved views", () => {
	it("uses scope in storage key", () => {
		const store = {};
		const storage = {
			getItem: (k) => store[k] ?? null,
			setItem: (k, v) => {
				store[k] = v;
			},
		};
		const v = addSavedView([], "T1", { state: "done" });
		saveSavedViews(storage, v, "task");
		const loaded = loadSavedViews(storage, "task");
		assert.equal(loaded.length, 1);
		assert.equal(loaded[0].name, "T1");
		assert.equal(loadSavedViews(storage, "overview").length, 0);
	});
});

describe("pinned only persistence", () => {
	it("round trips", () => {
		const store = {};
		const storage = {
			getItem: (k) => store[k] ?? null,
			setItem: (k, v) => {
				store[k] = v;
			},
		};
		assert.equal(loadPinnedOnly(storage), false);
		savePinnedOnly(storage, true);
		assert.equal(loadPinnedOnly(storage), true);
		savePinnedOnly(storage, false);
		assert.equal(loadPinnedOnly(storage), false);
	});
	it("uses its own key", () => {
		assert.equal(pinnedOnlyStorageKey(), "agent-viewer-pinned-only");
	});
});
