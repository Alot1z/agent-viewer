import chokidar from "chokidar";

/**
 * Create a file watcher for a workspace root.
 * Watches for changes, additions, and deletions and ignores dependency folders.
 *
 * @param {string} workspaceDir - Workspace root
 * @param {function} onChange - Callback when files change: ({type, path}) => void
 * @returns {import('chokidar').FSWatcher}
 */
export function createFileWatcher(workspaceDir, onChange) {
	const watcher = chokidar.watch(workspaceDir, {
		persistent: true,
		ignoreInitial: true,
		usePolling: true,
		interval: 500,
		depth: 6,
		ignored: (filePath) =>
			/(^|[\\/])(node_modules|\.git|dist|build|coverage)([\\/]|$)/.test(filePath),
		awaitWriteFinish: {
			stabilityThreshold: 200,
			pollInterval: 100,
		},
	});

	watcher.on("add", (path) => onChange({ type: "add", path }));
	watcher.on("change", (path) => onChange({ type: "change", path }));
	watcher.on("unlink", (path) => onChange({ type: "unlink", path }));
	watcher.on("unlinkDir", (path) => onChange({ type: "unlinkDir", path }));
	watcher.on("error", (error) => {
		console.error("File watcher error:", error.message);
	});

	return watcher;
}
