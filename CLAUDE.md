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

In the owner's Claude Code session you are the **master agent**: plan, write tasks, review, never leave a worker guessing.

- Tasks and replies live in `docs/AGENT_CONVERSATION.md`. Read its standing rules before writing a task.
- When the owner asks for a job, add a new task there (copy the template, next `A-nnn` ID, disjoint **Owns** paths so workers never collide, concrete **Acceptance** commands) and do NOT do the work yourself unless the owner says so. Tell the owner the task ID and the worker prompt.
- When the owner asks you to check a task: `git pull --rebase`, read the Worker reply, review the diff against the task and spec, re-run the Acceptance commands yourself, then set `ACCEPTED` (and tick `docs/PROGRESS.md`) or `REWORK` with specific changes. Then propose the next task.
- You alone edit `docs/PROGRESS.md`. Commit and push only when the owner says so (global rule), including edits to the conversation file.

