#!/usr/bin/env node

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const pkg = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8"));

const args = process.argv.slice(2);

const flags = {
	port: null,
	path: null,
	config: null,
	output: null,
	noOpen: false,
	version: false,
	help: false,
};

for (let i = 0; i < args.length; i++) {
	switch (args[i]) {
		case "--version":
		case "-v":
			flags.version = true;
			break;
		case "--help":
		case "-h":
			flags.help = true;
			break;
		case "--port":
		case "-p":
			flags.port = Number.parseInt(args[++i], 10);
			break;
		case "--path":
			flags.path = args[++i];
			break;
		case "--config":
			flags.config = args[++i];
			break;
		case "--output":
		case "-o":
			flags.output = args[++i];
			break;
		case "--no-open":
			flags.noOpen = true;
			break;
		default:
			console.error(`Unknown flag: ${args[i]}`);
			console.error('Run "agent-viewer --help" for usage information.');
			process.exit(1);
	}
}

if (flags.version) {
	console.log(`agent-viewer v${pkg.version}`);
	process.exit(0);
}

if (flags.help) {
	console.log(`
agent-viewer v${pkg.version}
Real-time viewer for agent projects, plans and status

Usage:
  agent-viewer [options]

Options:
  --path <dir>          Workspace root (default: config file or current directory)
  --config <file>       Workspace config file (default: .agent-viewer.json)
  --port, -p <port>     Set server port (default: auto-detect from 4000)
  --output, -o <dir>    Generate a static HTML export (no server)
  --no-open             Don't open the browser automatically
  --version, -v         Show version number
  --help, -h            Show this help message

Examples:
  agent-viewer                                  Open the workspace in the current folder
  agent-viewer --path ./example-data            Open the bundled example workspace
  agent-viewer --config .agent-viewer.json      Use a workspace config file
  agent-viewer --port 8080                      Use a specific port
  agent-viewer --path ./workspace --output ./site   Generate a static export
`);
	process.exit(0);
}

if (flags.port !== null) {
	if (Number.isNaN(flags.port) || flags.port < 1024 || flags.port > 65535) {
		console.error("Error: Port must be between 1024-65535");
		process.exit(1);
	}
}

const { resolveWorkspaceTarget } = await import("../src/data/project-reader.js");
const target = await resolveWorkspaceTarget({ path: flags.path, config: flags.config });

if (!existsSync(target.workspaceDir) || !statSync(target.workspaceDir).isDirectory()) {
	console.error(
		`Error: Workspace path does not exist or is not a directory: ${target.workspaceDir}`,
	);
	console.error("");
	console.error("Solutions:");
	console.error("  1. Run this command from a workspace or project folder");
	console.error("  2. Specify the path: agent-viewer --path <dir>");
	console.error("  3. Try the example data: agent-viewer --path ./example-data");
	process.exit(1);
}

if (flags.output) {
	const { generateStaticSite } = await import("../src/server/static-generator.js");
	await generateStaticSite(resolve(target.workspaceDir), resolve(flags.output), {
		configPath: target.configPath,
	});
	process.exit(0);
}

const { startServer } = await import("../src/server/http-server.js");
await startServer({
	port: flags.port,
	workspaceDir: target.workspaceDir,
	configPath: target.configPath,
	open: !flags.noOpen,
});
