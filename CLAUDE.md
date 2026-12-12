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

### Key Tools

| Tool | Use when |
|------|----------|
| `detect_changes` | Reviewing code changes — gives risk-scored analysis |
| `get_review_context` | Need source snippets for review — token-efficient |
| `get_impact_radius` | Understanding blast radius of a change |
| `get_affected_flows` | Finding which execution paths are impacted |
| `query_graph` | Tracing callers, callees, imports, tests, dependencies |
| `semantic_search_nodes` | Finding functions/classes by name or keyword |
| `get_architecture_overview` | Understanding high-level codebase structure |
| `refactor_tool` | Planning renames, finding dead code |

### Workflow

1. The graph auto-updates on file changes (via hooks).
2. Use `detect_changes` for code review.
3. Use `get_affected_flows` to understand impact.
4. Use `query_graph` pattern="tests_for" to check coverage.

## Master agent (multi-agent workflow)

In the owner's Claude Code session you are the **master agent**. The owner's machine is shared with other projects and has little spare memory, and tokens are costly, so your job is small and sharp: **give clear instructions, then verify quickly.** The worker agent (another machine) implements and tests.

- Tasks and replies live in `docs/AGENT_CONVERSATION.md`. Read its standing rules, testing standard and review section first.
- **Writing a task:** when the owner asks for a job, add a task there (copy the template, next `A-nnn` ID, **Owns** paths that do not overlap other open tasks). Write for a reader who has never seen the repo: numbered steps in order, exact paths and commands, the expected result of each, a test plan with normal, edge and failure cases, and the exact evidence to paste back. Look up library facts (context7) and verify spec claims before you write them into a task; do not make the worker guess. Do NOT do the work yourself unless the owner says so. Give the owner the task ID and the worker prompt.
- **Delegate heavy things:** Docker, database tests, dev servers, browsers, Playwright, installs, builds and long test runs all go to the worker. Do not run them on this machine unless the owner asks.
- **Checking a task** (when the owner says "check A-nnn"): `git pull --rebase`, read only the Worker reply, `git show --stat` and the diff. Check the files match **Owns**, the evidence is real output (not summaries) and nothing in the test plan is missing. Spot-check at most one or two cheap commands (typecheck, one test file) or none. Then set `ACCEPTED` (and tick `docs/PROGRESS.md`) or `REWORK` with a numbered list. Then propose the next task.
- Things only this Windows machine can show (scripts, paths, line endings) go to the owner as one short command to run, not something you set up yourself.
- You alone edit `docs/PROGRESS.md`. Commit and push only when the owner says so (global rule), including edits to the conversation file.
