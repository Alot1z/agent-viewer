# Agent Viewer Desktop Reset Plan

## Goal
Rebuild Agent Viewer as a Tauri v2 desktop app with a Tutti-inspired 2D workbench UI. Rust owns scanning, status parsing, watching, search and settings. The UI runs inside the native window and shows real workspace data.

## Design system
- Light theme base `#fdfcfa`, fronted `#ffffff`, panel `#f9f8f5`, border `rgb(0 0 0 / 10%)`, ink `#141413`, accent `#4182f5`.
- Dark theme base `rgb(34 33 31)`, fronted `rgb(49 48 45)`, panel `rgb(43 42 39)`, text `oklch(.955 .004 84)`, accent `rgb(90 155 255)`.
- Fonts: Inter Variable for UI, Geist Mono for code.
- Radii: control 8, row 10, card 16, composer 20, dialog 24, pill 999.
- Motion: `cubic-bezier(.22, 1, .36, 1)`, quick fades/slides, no bounce.
- No emoji icons. Thin rounded line icons only.

## Shell
- Hidden title bar, 44 px chrome, drag region, custom window controls.
- Left sidebar about 300 px, collapsible.
- Top breadcrumb bar, main workspace, right inspector (280-360 px), bottom dock, status bar.
- Resizable panes with saved sizes (localStorage).

## Sidebar
- Project title with icon and collapse button.
- New session, Tasks, Automations, Assets.
- Computers / Sessions segmented toggle.
- Star and search icons.
- Groups: Needs me, Working, Done with counts and colored dots.
- Nested computer/project tree with Online dot and Local computer badge.

## Views
1. Overview: project cards, status, progress, git, reports, units.
2. Live Activity: runs, recent changes, blockers, timeline.
3. Plan: plans and units, progress, dependencies.
4. Project: reports, tasks, blockers, evidence, git.
5. Catalog: skills, agents, workflows.
6. Search: instant highlighted search across all items.
7. Task Board: To do, In progress, In review, Blocked lanes.
8. Computers: device cards, online dots, nested sessions.

## Power features
- Ctrl+K command palette.
- Keyboard shortcuts and quick jump.
- Pinned projects and saved views.
- Filters by status and harness.
- Instant search with highlighted matches.
- Sortable tables.
- Copy path and copy JSON.
- Expandable tool calls with input and output.
- Follow live toggle, pause/resume feed.
- State-change badge, toasts, empty states, skeletons.

## Rust modules
- `workspace_model`: scan, config, project dirs.
- `status_reader`: parse status JSON and markdown tasks/blockers.
- `watcher`: debounce and emit events.
- `search_index`: build and query index.
- `settings`: theme, pane sizes, pinned projects.
- IPC commands: `load_model`, `search`, `watch`, `settings_get`, `settings_set`.

## Work order
1. Commit scaffold (done).
2. Replace HTML bridge with JSON model IPC.
3. Implement desktop shell and sidebar.
4. Implement all views and task board.
5. Implement composer, search and palette.
6. Screenshots and docs gallery.
7. Tests, leak scan, commit and push.