// PermissionRequest hook: answers permission prompts in this repo so work can run unattended.
// Printing nothing means "ask the owner as usual". This is a guard rail, not a sandbox.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, relative, resolve, isAbsolute } from 'node:path';

const PROTECTED = /(^|[\s:/])(main|master|release\/(qa|production))(\s|$|["'])/;
const NEEDS_GRANT = new Set(['commit', 'push', 'merge', 'cherry-pick', 'revert']);

// Git subcommands that may run unprompted, each with the arguments that still ask.
// Any subcommand not listed (reset, restore, checkout, clean, tag, config, ...) asks.
// add, stash and commit -a ask because the tree may hold other agents' uncommitted work.
const GIT = {
  status: null, diff: null, log: null, show: null, fetch: null, pull: null, mv: null,
  blame: null, grep: null, 'rev-parse': null, 'ls-files': null, 'merge-base': null,
  'check-ignore': null, merge: null, 'cherry-pick': null, revert: null, push: null,
  add: /\s(-\w*[Afu]\w*|--all|--update|--force|\.|\*|:\/)(\s|$)/,
  rm: /\s(-\w*[fr]\w*|--force)\b/,
  rebase: /\s(-i|--interactive|-x|--exec)\b/,
  stash: /^(?!\s+(list|show)\b)/,
  branch: /\s(-\w*[dDfmM]\w*|--delete|--force|--move)(\s|$)/,
  switch: new RegExp(`\\s(-f|-C|--force|--discard-changes)\\b|${PROTECTED.source}`),
  remote: /\s(add|set-url|remove|rm|rename)\b/,
  commit: /\s(-\w*[an]\w*|--all|--amend|--no-verify)\b/,
};
const PUSH_FLAGS = new Set(['-u', '-q', '-v', '--set-upstream', '--quiet', '--verbose']);
const GIT_OR_GH = /(?<![\w.-])(git|gh)(\.exe)?["']?(?=\s)/;
const CHANGE_DIR =
  /(?:^|[;&|({\n])\s*(?:cd|chdir|pushd|sl|Set-Location|Push-Location)\s+(?:-(?:Literal)?Path\s+)?(?:"([^"]*)"|'([^']*)'|([^\s;&|)]+))/gi;

// Commands that always ask: they destroy files, stop other projects' programs or ship to users.
const ALWAYS_ASK = [
  /\brm\s+(\S+\s+)*?(-\w*[rR]\w*|--recursive)\b/,
  /\b(Remove-Item|ri|rm|del|rd|rmdir)\b[^|;&\n]*\s-Recurse\b/i,
  /\b(rmdir|rd|del)\s+\/s\b/i,
  /\b(taskkill|Stop-Process|pkill|killall)\b/i,
  /\bGIT_(DIR|WORK_TREE)\b/,
  /\bwrangler\b(?![^|;&\n]*--dry-run)[^|;&\n]*\s(deploy|delete|rollback|secret)\b/,
];

const root = resolve(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());

function inRepo(path) {
  const rel = relative(root, resolve(root, path));
  return !rel.startsWith('..') && !isAbsolute(rel);
}

// The branch that may be committed to and pushed, or null.
function grantedBranch() {
  try {
    const grant = readFileSync(join(root, '.claude', 'push-grant'), 'utf8').trim();
    const branch = execFileSync('git', ['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
    return grant === branch && !PROTECTED.test(branch) ? branch : null;
  } catch {
    return null;
  }
}

// True when the command cannot have moved to another repository.
function staysInRepo(command, cwd) {
  if (!inRepo(cwd)) return false;
  return [...command.matchAll(CHANGE_DIR)].every(([, double, single, bare]) => {
    const target = (double ?? single ?? bare).replace(/^\/([a-z])\//i, '$1:/');
    return !/[$~%]|^-/.test(target) && inRepo(resolve(cwd, target));
  });
}

// Only "git push [flags] [origin [HEAD | granted branch]]".
function plainPush(args, branch) {
  const words = args.split(/\s+/).filter((word) => word && !/^\d?>/.test(word));
  const [remote = 'origin', ref = 'HEAD', ...extra] = words.filter((word) => !word.startsWith('-'));
  return (
    words.filter((word) => word.startsWith('-')).every((flag) => PUSH_FLAGS.has(flag)) &&
    remote === 'origin' &&
    (ref === 'HEAD' || ref === branch) &&
    extra.length === 0
  );
}

function shellOk(command, cwd, mode) {
  // Join continued lines, then hide commit messages: they are prose unless the shell expands them.
  const text = command
    .replace(/[\\`]\r?\n/g, ' ')
    .replace(/(\s-m\s*)("(?:\\.|[^"\\])*"|'[^']*')/g, (all, flag, message) =>
      message.startsWith('"') && /\$\(|`/.test(message) ? all : `${flag}MSG`,
    );
  if (ALWAYS_ASK.some((pattern) => pattern.test(text))) return false;
  // In auto mode only the git and gh ask rules should prompt. Anything else that does was
  // probably stopped by auto mode's own check, so leave that to the owner.
  if (mode === 'auto' && !GIT_OR_GH.test(text)) return false;

  if (/(?<![\w.-])gh\s+(?!(pr|run|issue|repo)\s+(view|list|status|checks|diff|watch)\b)\S/.test(text)) {
    return false;
  }

  // The lookahead keeps a git call nested inside another one, as in $(git ...), visible.
  for (const [, rest] of text.matchAll(/(?<![\w.-])git(?:\.exe)?["']?(?=(\s[^|;&\n]*))/g)) {
    const [head, options, sub] = rest.match(/^((?:\s+(?:-C\s+(?:"[^"]*"|\S+)|--no-pager))*)\s+([a-z][\w-]*)/) ?? [];
    if (!sub || !Object.hasOwn(GIT, sub)) return false;
    const args = rest.slice(head.length).replace(/["']/g, '');
    if (GIT[sub]?.test(args)) return false;
    if (!NEEDS_GRANT.has(sub)) continue;
    const branch = grantedBranch();
    if (!branch || options.includes('-C') || !staysInRepo(text, cwd)) return false;
    if (sub === 'push' && !plainPush(args, branch)) return false;
  }
  return true;
}

function approve(tool, input, cwd, mode) {
  if (tool === 'Bash' || tool === 'PowerShell' || tool === 'Monitor') {
    return typeof input.command === 'string' && shellOk(input.command, cwd, mode);
  }
  if (tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit') {
    const path = input.file_path ?? input.notebook_path;
    if (!path || !inRepo(path)) return false;
    const rel = relative(root, resolve(root, path)).replaceAll('\\', '/');
    // The agent may record a grant, but may not rewrite its own guard rails or git internals.
    return rel === '.claude/push-grant' || !/^\.(claude\/(settings|hooks)|git\/)/.test(rel);
  }
  if (tool === 'Read' || tool === 'Glob' || tool === 'Grep') {
    const path = input.file_path ?? input.path;
    return !path || inRepo(path);
  }
  return tool === 'Agent' || tool === 'Skill' || /^mcp__(code-review-graph|context7)__/.test(tool);
}

const event = JSON.parse(readFileSync(0, 'utf8'));
const { tool_name: tool, tool_input: input = {}, cwd = root, permission_mode: mode } = event;

if (approve(tool, input, cwd, mode)) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
    }),
  );
}
