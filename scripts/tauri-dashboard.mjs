import { resolveWorkspaceTarget } from "../src/data/project-reader.js";
import { buildWorkspaceModel } from "../src/data/project-reader.js";
import { renderDashboard } from "../src/server/renderer.js";

const workspaceArg = process.argv[2] || ".";
const target = await resolveWorkspaceTarget({ path: workspaceArg });
const model = await buildWorkspaceModel(target.workspaceDir, {
	configPath: target.configPath,
	warnings: target.warnings,
});
const html = renderDashboard(model, { staticMode: true });
process.stdout.write(html);
