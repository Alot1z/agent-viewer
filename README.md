# Agent Viewer

**See where every agent project is in one local page, without spending tokens.**

Agent Viewer reads the files your agent projects already write on disk: reports, tasks, blockers, plan markdown, task indexes and small status files. It shows them in one dashboard that reloads live when files change.

## The problem

- You run several agent projects and forget where each one stopped.
- Asking an agent "where am I?" costs tokens and gives a chat answer, not a map.
- Plans, blockers and evidence are spread over folders, markdown files and TSV indexes.
- You want one page that shows status and progress across the whole workspace.

Agent Viewer shows all of that from plain files. It does not care which agent or harness wrote them.

## Quick start

From the package:

```bash
npx agent-viewer --path ./example-data
```

From a checkout:

```bash
npm install
node bin/cli.js --path ./example-data
```

Then open the URL that the terminal prints (default `http://localhost:4000`). Press `o` to open the browser again and `q` to stop the server.

Your own workspace:

```bash
node bin/cli.js --path /path/to/workspace
```

Or put a `.agent-viewer.json` file in a folder and run `node bin/cli.js` there:

```json
{
  "name": "My Workspace",
  "projects": ["project-a", "project-b"]
}
```

## What you see

- **Overview** — every project with status, percent done, last activity, git branch and dirty count.
- **Project view** — reports (`REPORT.md`, `TASKS.md`, `BLOCKERS.md`, `EVIDENCE.md`, `STATUS.md`), task checklist, blocker list, percent done and git state.
- **Plans and units** — plan markdown, `UNITS-INDEX.tsv` tables and a detail view for any unit or pixel by id. Filter units as you type.
- **Agent activity** — what each agent is doing now, from the status files.
- **Catalog** — skills (`SKILL.md`) and workflows found in the workspace.
- **Ctrl+K search** — fuzzy search across projects, reports, plans, units, agents, skills and workflows.
- **Dark and light theme** — follows the system theme, toggles in the header, saved in the browser.
- **Static export** — write the whole dashboard to HTML files with `--output`, no server needed.

Missing files show an honest "No data yet" state. Nothing is invented.

## Status file format

Add an optional `.agent-status.json` (or `agent-status.json`) file to a project folder:

```json
{
  "schema": "agent-viewer/status@1",
  "project": "Aurora Notes",
  "summary": "Short plain text about the project.",
  "status": "active",
  "percent": 72,
  "updatedAt": "2026-12-18T09:30:00Z",
  "tasks": { "done": 18, "total": 25 },
  "agents": [
    {
      "name": "builder",
      "role": "implementation",
      "state": "running",
      "task": "Add search index rebuild on save",
      "updatedAt": "2026-12-18T09:42:00Z"
    }
  ]
}
```

All fields are optional. Unknown extra fields are kept. Invalid values show a warning in the dashboard. The full schema is in [docs/STATUS-FORMAT.md](./docs/STATUS-FORMAT.md).

Percent done comes from the status file `percent`, then `tasks`, then a `UNITS-INDEX.tsv` index, then `TASKS.md` checkboxes. The dashboard says which source it used.

## CLI options

```
agent-viewer [options]

  --path <dir>          Workspace root (default: config file or current directory)
  --config <file>       Workspace config file (default: .agent-viewer.json)
  --port, -p <port>     Set server port (default: auto-detect from 4000)
  --output, -o <dir>    Generate a static HTML export (no server)
  --no-open             Don't open the browser automatically
  --version, -v         Show version number
  --help, -h            Show help message
```

## How it works

Agent Viewer reads your workspace files and renders them as one local page. The filesystem is the database. There is no backend service, no database, no data entry and no sync.

- A workspace has project folders. A folder counts as a project when it has a report file, status file, plan folder, `UNITS-INDEX.tsv`, `PLAN.md` or `.git`. A config file can list projects explicitly.
- Git state is read with `git` when the project folder is inside a repository. Without git, the dashboard says "No git data yet".
- A file watcher watches the workspace. When a file changes, the page rebuilds and reloads in the browser over WebSocket.
- Static export writes `index.html`, `styles.css` and `client.js` to the output folder.

## Requirements

- Node.js 18 or newer
- Plain files. Git is optional.

## License

MIT. See [LICENSE](./LICENSE).

Forked from CamiloValderramaGonzalez/bmad-viewer (MIT).
