<div align="center">

# Agent Viewer

**See where every agent project is, on one local page.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D18-339933.svg)](package.json)
[![Tests](https://img.shields.io/badge/tests-27%20passing-brightgreen.svg)](#performance-and-reliability)
[![Last commit](https://img.shields.io/github/last-commit/Alot1z/agent-viewer.svg)](https://github.com/Alot1z/agent-viewer/commits/master)
[![GitHub Pages](https://img.shields.io/badge/Pages-live-3451b2.svg)](https://alot1z.github.io/agent-viewer/)

<img src="docs/screenshots/overview-light.png" alt="Agent Viewer overview showing three sample projects with status, task counts and warnings" width="100%">

</div>

Agent Viewer reads the files your agent projects already write on disk and shows them in one dashboard. It needs no tokens, no database and no harness lock-in. It is for people who run several agent projects at once and lose track of which one is blocked, which plan is half done and which report is stale.

## What makes it different

| Reads plain files | Zero tokens | Harness neutral | Live reload | Honest empty states | Static export |
|---|---|---|---|---|---|
| Reports, tasks, blockers, plans, indexes and small status files are already on disk. Agent Viewer only reads them. | No model calls and no API keys. The scan runs on your machine. | Works with any agent that writes files. No SDK or plugin needed. | File changes appear in the browser over a WebSocket. | Missing files show an empty state, not a spinner or a fake number. | `--output` writes a static site you can host anywhere. |

## Desktop app

```bash
npm install
cd src-tauri
# use the Tauri CLI installed on this machine
cargo tauri dev
```

Set `AGENT_VIEWER_WORKSPACE` to the folder you want to scan. The app opens a workbench window with the views below.

## Quick start (legacy web server)

```bash
npm install -g agent-viewer
agent-viewer --path ./example-data
# open http://localhost:4000
# press q to quit
```

The server prints the URL and waits. Opening the URL shows the Overview with the sample projects. Press `q` in the terminal to stop.

## Visual tour

| View | What it reads |
|---|---|
| ![Overview](docs/screenshots/overview-light.png) | All projects in the workspace, their status, task counts, blockers and warnings. |
| ![Project](docs/screenshots/project-light.png) | One project's reports, tasks, blockers and evidence files. |
| ![Plans](docs/screenshots/plans-light.png) | Plans and their units, with progress and dependency state. |
| ![Activity](docs/screenshots/activity-light.png) | Agent runs and recent changes across projects. |
| ![Catalog](docs/screenshots/catalog-light.png) | Skills, agents and workflows found in the workspace. |
| ![Search](docs/screenshots/search-light.png) | Full-text search across projects, reports, plans, units, agents and skills. |

## Status file format

Projects declare status in a small JSON file named `.agent-status.json` or `agent-status.json`.

```json
{
  "name": "aurora-notes",
  "status": "active",
  "owner": "agent",
  "updated": "2026-12-18T00:00:00Z",
  "tasksTotal": 12,
  "tasksDone": 7,
  "blockers": 1
}
```

| Field | Type | Meaning |
|---|---|---|
| `name` | string | Project display name. |
| `status` | string | `active`, `paused`, `blocked` or `done`. |
| `owner` | string | Who owns the project. |
| `updated` | string | ISO timestamp of the last update. |
| `tasksTotal` | number | Total tasks in the plan. |
| `tasksDone` | number | Completed tasks. |
| `blockers` | number | Open blockers. |

## CLI options

| Flag | Meaning |
|---|---|
| `--path <dir>` | Workspace root. Defaults to the current directory or `.agent-viewer.json`. |
| `--config <file>` | Workspace config file. |
| `--port, -p <port>` | Server port. Defaults to the first free port from 4000. |
| `--output, -o <dir>` | Write a static HTML export and exit. |
| `--no-open` | Do not open the browser. |
| `--version, -v` | Print the version. |
| `--help, -h` | Print help. |

## How it works

1. The CLI resolves the workspace root and reads `.agent-viewer.json` if present.
2. It scans the tree for project folders and reads their files.
3. It builds a model of projects, plans, units, agents, skills and activity.
4. It serves the dashboard and watches the file system.
5. File changes push updates to the browser over a WebSocket.

The file system is the database. Nothing is copied into a separate store.

## Performance and reliability

Measured on a workspace of 300 projects with 100 KB report files each, using `node --test` and a scan script.

| Metric | Value | Command |
|---|---|---|
| Cold scan | 61037 ms (about 5 projects per second) | `node .tmp/benchmark.mjs` |
| Warm scan | 60823 ms (about 5 projects per second) | `node .tmp/benchmark.mjs` |
| Tests | 27 passing | `npm test` |
| Lint | Biome passes on 19 files | `npm run lint` |
| Open handles | Server closes without leaked handles | `npm test` |

Cold and warm times are close because the scan reads files from disk each time. There is no hidden cache.

## License and credit

MIT. Forked from [CamiloValderramaGonzalez/bmad-viewer](https://github.com/CamiloValderramaGonzalez/bmad-viewer) (MIT).

The example workspace contains two sample skills, `release-notes` and `triage`, under `example-data/skills`.
