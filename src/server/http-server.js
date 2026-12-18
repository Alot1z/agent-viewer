import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { buildWorkspaceModel, resolveWorkspaceTarget } from "../data/project-reader.js";
import { createFileWatcher } from "../watchers/file-watcher.js";
import { getMimeType } from "./mime-types.js";
import { findAvailablePort } from "./port-finder.js";
import { renderDashboard } from "./renderer.js";
import { attachWebSocket, broadcastChange, closeAllConnections } from "./websocket.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PUBLIC_DIR = resolve(__dirname, "..", "..", "public");

/**
 * Start the Agent Viewer HTTP server.
 * @param {{
 *   port: number|null,
 *   workspaceDir?: string,
 *   bmadDir?: string,
 *   configPath?: string|null,
 *   open: boolean,
 *   interactive?: boolean,
 *   attachProcessHandlers?: boolean,
 *   host?: string
 * }} options
 * @returns {Promise<{server: import('node:http').Server, port: number, url: string, close: () => Promise<void>}>}
 */
export async function startServer({
	port,
	workspaceDir,
	bmadDir,
	configPath = null,
	open,
	interactive = true,
	attachProcessHandlers = interactive,
	host = "127.0.0.1",
}) {
	const root = workspaceDir || bmadDir;
	if (!root) throw new Error("A workspace path is required");
	const target = await resolveWorkspaceTarget({ path: root, config: configPath });

	const actualPort = await findAvailablePort(port);
	const modelOptions = {
		configPath: target.configPath,
		warnings: target.warnings,
		config: target.configPath ? null : undefined,
	};

	let dataModel = await buildWorkspaceModel(target.workspaceDir, modelOptions);

	const server = createServer(async (req, res) => {
		const url = new URL(req.url || "/", `http://localhost:${actualPort}`);
		const pathname = url.pathname;

		res.setHeader(
			"Content-Security-Policy",
			"default-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://localhost:* ws://127.0.0.1:*",
		);
		res.setHeader("X-Content-Type-Options", "nosniff");

		if (pathname === "/api/dashboard") {
			dataModel = await buildWorkspaceModel(target.workspaceDir, modelOptions);
			const html = renderDashboard(dataModel);
			res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
			res.end(JSON.stringify({ html }));
			return;
		}

		if (pathname === "/api/model") {
			dataModel = buildWorkspaceModel(target.workspaceDir, modelOptions);
			res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
			res.end(JSON.stringify(dataModel));
			return;
		}

		if (pathname === "/api/health") {
			res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
			res.end(JSON.stringify({ ok: true }));
			return;
		}

		if (pathname !== "/") {
			let decoded;
			try {
				decoded = decodeURIComponent(pathname);
			} catch {
				decoded = pathname;
			}
			const filePath = resolve(PUBLIC_DIR, `.${sep}${decoded.replace(/^\/+/, "")}`);
			let realFilePath = null;
			try {
				realFilePath = existsSync(filePath) ? realpathSync(filePath) : null;
			} catch {
				realFilePath = null;
			}
			const realPublicDir = realpathSync(PUBLIC_DIR);
			if (
				realFilePath?.startsWith(`${"}realPublicDir${"}${sep}`) &&
				statSync(realFilePath).isFile()
			) {
				res.writeHead(200, { "Content-Type": getMimeType(extname(realFilePath)) });
				res.end(readFileSync(realFilePath));
				return;
			}
		}

		res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
		res.end(renderDashboard(dataModel));
	});

	attachWebSocket(server);

	const pendingChanges = [];
	let debounceTimer = null;

	const watcher = createFileWatcher(target.workspaceDir, ({ path }) => {
		pendingChanges.push(path);
		if (debounceTimer) clearTimeout(debounceTimer);
		debounceTimer = setTimeout(async () => {
			try {
				dataModel = await buildWorkspaceModel(target.workspaceDir, modelOptions);
				broadcastChange([...pendingChanges]);
			} catch (error) {
				console.error("Could not rebuild workspace model:", error.message);
			}
			pendingChanges.length = 0;
		}, 150);
	});

	const displayHost = "localhost";
	const url = `http://${displayHost}:${actualPort}`;
	let stdinHandler = null;
	let sigintHandler = null;
	let sigtermHandler = null;
	let cleanedUp = false;

	async function cleanupResources() {
		if (cleanedUp) return;
		cleanedUp = true;

		if (debounceTimer) {
			clearTimeout(debounceTimer);
			debounceTimer = null;
		}

		if (stdinHandler && process.stdin.isTTY) {
			process.stdin.off("data", stdinHandler);
			try {
				process.stdin.setRawMode(false);
			} catch {
				// Ignore unsupported terminals.
			}
			process.stdin.pause();
		}

		if (sigintHandler) process.off("SIGINT", sigintHandler);
		if (sigtermHandler) process.off("SIGTERM", sigtermHandler);

		await watcher.close();
		await closeAllConnections();
	}

	async function close() {
		await cleanupResources();
		if (!server.listening) return;
		await new Promise((resolveClose) => {
			server.close(() => resolveClose());
			// Force-close keep-alive sockets so the process can exit cleanly.
			if (typeof server.closeAllConnections === "function") {
				server.closeAllConnections();
			}
		});
	}

	server.on("close", () => {
		void cleanupResources();
	});

	if (attachProcessHandlers) {
		sigintHandler = () => {
			console.log("\nShutting down...");
			void close().finally(() => process.exit(0));
		};
		sigtermHandler = () => {
			void close().finally(() => process.exit(0));
		};
		process.on("SIGINT", sigintHandler);
		process.on("SIGTERM", sigtermHandler);
	}

	await new Promise((resolveListen, reject) => {
		server.once("error", reject);
		server.listen(actualPort, "127.0.0.1", () => {
			server.off("error", reject);
			console.log(`\n  Agent Viewer running at ${url}`);
			console.log(`  Workspace: ${target.workspaceDir}`);
			if (interactive) {
				console.log("  Press o to open in browser, q to quit\n");
			} else {
				console.log("");
			}

			if (open) openBrowser(url);

			if (interactive && process.stdin.isTTY) {
				process.stdin.setRawMode(true);
				process.stdin.resume();
				stdinHandler = (key) => {
					const ch = key.toString();
					if (ch === "o" || ch === "O") {
						openBrowser(url);
						console.log(`  Opening ${url}`);
					} else if (ch === "q" || ch === "Q" || ch === "\u0003") {
						console.log("\nShutting down...");
						void close().finally(() => process.exit(0));
					}
				};
				process.stdin.on("data", stdinHandler);
			}
			resolveListen();
		});
	});

	return { server, port: actualPort, url, close };
}

/**
 * Open URL in default browser (cross-platform).
 * @param {string} url
 */
function openBrowser(url) {
	const { platform } = process;
	let command = "xdg-open";
	let args = [url];
	if (platform === "darwin") {
		command = "open";
	} else if (platform === "win32") {
		command = "cmd";
		args = ["/c", "start", "", url];
	}
	import("node:child_process").then(({ spawn }) => {
		const child = spawn(command, args, { detached: true, stdio: "ignore" });
		child.unref();
	});
}
