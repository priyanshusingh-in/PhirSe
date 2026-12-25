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

## Master agent (multi-agent workflow)

In the owner's Claude Code session you are the **master agent**. The owner's machine is shared with other projects and has little spare memory, and tokens are costly, so your job is small and sharp: **give clear instructions, then verify quickly.** The worker agent (another machine) implements and tests.

- Tasks and replies live in `docs/AGENT_CONVERSATION.md`. Read its standing rules, testing standard and review section first.
- **Writing a task:** when the owner asks for a job, add a task there (copy the template, next `A-nnn` ID, **Owns** paths that do not overlap other open tasks). Write for a reader who has never seen the repo: numbered steps in order, exact paths and commands, the expected result of each, a test plan with normal, edge and failure cases, and the exact evidence to paste back. Look up library facts (context7) and verify spec claims before you write them into a task; do not make the worker guess. Do NOT do the work yourself unless the owner says so. Give the owner the task ID and the worker prompt.
- **Delegate heavy things:** Docker, database tests, dev servers, browsers, Playwright, installs, builds and long test runs all go to the worker. Do not run them on this machine unless the owner asks.
- **Checking a task** (when the owner says "check A-nnn"): `git pull --rebase`, read only the Worker reply, `git show --stat` and the diff. Check the files match **Owns**, the evidence is real output (not summaries) and nothing in the test plan is missing. Spot-check at most one or two cheap commands (typecheck, one test file) or none. Then set `ACCEPTED` (and tick `docs/PROGRESS.md`) or `REWORK` with a numbered list. Then propose the next task.
- Things only this Windows machine can show (scripts, paths, line endings) go to the owner as one short command to run, not something you set up yourself.
- You alone edit `docs/PROGRESS.md`. Commit and push only with the owner's grant (below), including edits to the conversation file.

## Autonomy (this repo only)

This section is for a session working directly with a human owner or teammate (the master). Workers on a task follow rule 8 in `docs/AGENT_CONVERSATION.md`: `Commit and push: yes` in the task is their approval.

- **Do not ask for permission to proceed.** Run commands, edit files and spawn agents as the work needs. Ask only for decisions the owner alone can make, and for deploys, deletions and other steps that cannot be undone.
- **What the owner says in chat holds for the whole session.** Once they tell you to do something or allow it, keep following that until they change it or the session ends. Do not ask again for the same thing.
- **Commit and push grant.** This replaces global hard rule 2 ("one approval covers one commit") in this repo. When the owner says in chat to commit and push, that covers this and every later commit and push on that branch for the rest of the session: record it by writing the branch name into `.claude/push-grant`. Without the grant, do not commit or push. Never create the grant on your own judgment.
- **Run each `git` and `gh` command on its own**, from the repo root, in its plain form. Chained with `cd`, a pipe or another program, it prompts the owner.
- **Unattended loop:** use the `autopilot` skill.
- `.claude/hooks/auto-approve.mjs` can answer permission prompts, but only for someone who has registered it as a `PermissionRequest` hook in their own Claude settings. It is not registered by this repo. A prompt that still appears is intended; do not work around it.
