import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildWorkspaceModel, resolveWorkspaceTarget } from "../data/project-reader.js";
import { renderDashboard } from "./renderer.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PUBLIC_DIR = resolve(__dirname, "..", "..", "public");

/**
 * Generate a static HTML export of the workspace.
 * @param {string} workspaceDir
 * @param {string} outputDir
 * @param {{configPath?: string|null}} [options]
 */
export async function generateStaticSite(workspaceDir, outputDir, options = {}) {
	const target = await resolveWorkspaceTarget({ path: workspaceDir, config: options.configPath });
	console.log(`Generating static site from ${workspaceDir} to ${outputDir}...`);

	mkdirSync(outputDir, { recursive: true });

	const model = await buildWorkspaceModel(target.workspaceDir, {
		configPath: target.configPath,
		warnings: target.warnings,
		config: target.configPath ? null : undefined,
	});
	const html = renderDashboard(model, { staticMode: true });
	writeFileSync(join(outputDir, "index.html"), html, "utf8");

	for (const file of ["styles.css", "client.js"]) {
		const src = join(PUBLIC_DIR, file);
		if (existsSync(src)) copyFileSync(src, join(outputDir, file));
	}

	if (model.warnings.length > 0) {
		console.log(`\nWarnings (${model.warnings.length}):`);
		for (const warning of model.warnings) console.log(`  - ${warning}`);
	}

	console.log(`\nStatic site generated: ${join(outputDir, "index.html")}`);
}
