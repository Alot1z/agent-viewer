import assert from "node:assert/strict";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { startServer } from "../../src/server/http-server.js";

describe("startServer", () => {
	it("starts in embedded mode and serves dashboard HTML", async () => {
		const handle = await startServer({
			port: 4300,
			bmadDir: resolve("example-data"),
			open: false,
			interactive: false,
			attachProcessHandlers: false,
		});

		try {
			const response = await fetch(`${handle.url}/api/dashboard`);
			assert.equal(response.status, 200);

			const payload = await response.json();
			assert.match(payload.html, /project-dashboard/);
		} finally {
			await handle.close();
		}
	});

	it("closes server and watcher cleanly", async () => {
		const before = process._getActiveHandles().length;
		const handle = await startServer({
			port: 4301,
			bmadDir: resolve("example-data"),
			open: false,
			interactive: false,
			attachProcessHandlers: false,
		});

		const res = await fetch(`${handle.url}/api/health`);
		assert.equal(res.status, 200);
		await handle.close();

		// Give Node a moment to release handles.
		await new Promise((r) => setTimeout(r, 150));
		const after = process._getActiveHandles().length;
		assert.ok(after <= before + 1, `expected no leaked handles (before=${before} after=${after})`);
		assert.equal(handle.server.listening, false);
	});
});
