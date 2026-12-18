# Status file format

Each project folder may have one small status file. Agent Viewer reads it to show project status, percent done and agent activity.

File names, in order of preference:

1. `.agent-status.json`
2. `agent-status.json`

The file is optional. Without it, the dashboard still reads reports, plans, indexes and git state.

## Example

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
      "startedAt": "2026-12-18T08:10:00Z",
      "updatedAt": "2026-12-18T09:42:00Z"
    }
  ]
}
```

## Fields

All fields are optional. Unknown extra fields are allowed and kept.

| Field | Type | Notes |
| --- | --- | --- |
| `schema` | string | Use `agent-viewer/status@1`. Another value gives a warning. |
| `project` | string | Display name. Defaults to the folder name. |
| `summary` | string | One or two plain sentences. |
| `status` | string | One of `active`, `blocked`, `idle`, `done`, `paused`, `unknown`. |
| `percent` | number | From 0 to 100. One decimal is kept. |
| `updatedAt` | string | ISO date, for example `2026-12-18T09:30:00Z`. |
| `tasks` | object | `{ "done": number, "total": number }`. Both are non-negative integers and `done <= total`. |
| `agents` | array | List of agent entries. |

### Agent entry

| Field | Type | Notes |
| --- | --- | --- |
| `name` | string | Required, non-empty. |
| `role` | string | Optional, for example `planning`, `implementation`, `review`. |
| `state` | string | One of `running`, `idle`, `blocked`, `done`, `waiting`, `unknown`. Default `unknown`. |
| `task` | string | What the agent is doing now. |
| `startedAt` | string | ISO date. |
| `updatedAt` | string | ISO date. |

## Validation

Agent Viewer checks the file when it reads the workspace.

- Invalid JSON gives a warning and the file is ignored.
- An invalid field value gives a warning. The rest of the valid fields are still used.
- If `percent` is missing, Agent Viewer uses `tasks.done / tasks.total`.
- If both are missing, it uses the done ratio of the first `UNITS-INDEX.tsv` index with rows.
- If no index has rows, it uses `TASKS.md` checkbox tasks.

The dashboard shows the source of the percent value next to the progress bar.

## UNITS-INDEX.tsv style indexes

A task index is a tab-separated file named `UNITS-INDEX.tsv` in a project folder or up to two folders deep. The first row is the header. Supported columns:

```
unit_id	area	source_file	line	kind	text	pixels_needed	status	file
```

- `unit_id` (or `id`) is the unit id used in the URL and search.
- `status` values `done`, `complete` or `completed` count as done.
- `pixels_needed` is optional and shown as the pixel size of the unit.
- `file` is the optional markdown file for the unit, relative to the index folder. It opens when you click the unit id.
