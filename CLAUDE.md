<!-- code-review-graph MCP tools -->
## MCP Tools: code-review-graph

**IMPORTANT: This project has a knowledge graph. ALWAYS use the
code-review-graph MCP tools BEFORE using Grep/Glob/Read to explore
the codebase.** The graph is faster, cheaper (fewer tokens), and gives
you structural context (callers, dependents, test coverage) that file
scanning cannot.

### When to use graph tools FIRST

- **Exploring code**: `semantic_search_nodes` or `query_graph` instead of Grep
- **Understanding impact**: `get_impact_radius` instead of manually tracing imports
- **Code review**: `detect_changes` + `get_review_context` instead of reading entire files
- **Finding relationships**: `query_graph` with callers_of/callees_of/imports_of/tests_for
- **Architecture questions**: `get_architecture_overview` + `list_communities`

Fall back to Grep/Glob/Read **only** when the graph doesn't cover what you need.

## How work runs (owner, 2026-12-27)

All work is run from this machine by the Claude Code session. There is no separate worker machine, and no worker prompts.

- **Do the work yourself:** implement, run the checks, read your own diff. Task briefs are in `docs/TASKS.md`; `docs/PROGRESS.md` is the tracker.
- **Subagents:** use them for independent pieces, one set of files per agent, at most two at once (this machine has little spare memory). Agents do not commit. Read their diff yourself.
- **Free helper:** load the `free-helper` skill before reading many files or long logs; free models on devbox do the reading. If devbox is unreachable, do it yourself.
- **Docker, databases, long jobs:** load the `devbox-docker` skill. Waiting for the result: run on this PC (WSL Docker). Background or long-running: devbox if it is reachable, else here.
- **Sculta and Godot:** load the `devbox-tools` skill first.
- **UI work:** look at the screens in a browser (Obscura) at 360px wide before calling it done.
- **Smoke test:** CI does not run it on `release/dev` pushes, so run `tests/fullstack` yourself for changes to what users see.
- Stop only what you started.
- `docs/AGENT_CONVERSATION.md` is the retired record of the old two-machine setup. Do not add to it or follow its rules.

## Autonomy (this repo only)

This section is for a session working directly with a human owner or teammate.

- **Do not ask for permission to proceed.** Run commands, edit files and spawn agents as the work needs. Ask only for decisions the owner alone can make, and for deploys, deletions and other steps that cannot be undone.
- **What the owner says in chat holds for the whole session.** Once they tell you to do something or allow it, keep following that until they change it or the session ends. Do not ask again for the same thing.
- **Commit and push grant.** This replaces global hard rule 2 ("one approval covers one commit") in this repo. When the owner says in chat to commit and push, that covers this and every later commit and push on that branch for the rest of the session: record it by writing the branch name into `.claude/push-grant`. Without the grant, do not commit or push. Never create the grant on your own judgment.
- **Run each `git` and `gh` command on its own**, from the repo root, in its plain form. Chained with `cd`, a pipe or another program, it prompts the owner.
- **Unattended loop:** use the `autopilot` skill.
- `.claude/hooks/auto-approve.mjs` can answer permission prompts, but only for someone who has registered it as a `PermissionRequest` hook in their own Claude settings. It is not registered by this repo. A prompt that still appears is intended; do not work around it.
