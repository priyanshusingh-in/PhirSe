// PermissionRequest hook: answers the git and gh prompts of routine work in this repo.
// It approves only the exact forms below; printing nothing means "ask the owner as usual".
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// A path, ref or remote: no quotes, spaces, expansions, globs, leading dash or slash,
// and no "." or ".." segment, so it cannot mean the whole tree or anything outside it.
const NAME = String.raw`(?![-/])(?!(?:\S*/)?\.{1,2}(?:/|\s|$))[\w./-]+`;
// A one-line message that means the same in Bash and PowerShell (which also ends strings on curly quotes).
const MESSAGE = String.raw`"[^"$\x60\\\u201C\u201D\u201E\r\n]*"`;
const READ_FLAG = String.raw`(?:-s|-sb|--short|--stat|--cached|--staged|--oneline|--name-only|-\d+)`;

const ALWAYS = [
  String.raw`git (?:status|diff|log|show)(?: ${READ_FLAG})*(?: ${NAME})*`,
  String.raw`git fetch(?: origin(?: ${NAME})?)?`,
  String.raw`git pull --rebase origin ${NAME}`,
  String.raw`git remote -v`,
  String.raw`git stash list`,
  String.raw`git add(?: ${NAME})+`,
  String.raw`gh (?:pr|run|issue) (?:view|list|status|checks)(?: \d+)?`,
];

const root = resolve(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());

// Commit and push forms, only for the branch named in .claude/push-grant.
function granted() {
  try {
    const branch = readFileSync(join(root, '.claude', 'push-grant'), 'utf8').trim();
    const head = execFileSync('git', ['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
    if (branch !== head || !/^[\w./-]+$/.test(branch)) return [];
    if (/^(main|master|release\/(qa|production))$/.test(branch)) return [];
    return [
      String.raw`git commit -m ${MESSAGE}(?: --(?: ${NAME})+)?`,
      String.raw`git push origin ${branch.replaceAll('.', String.raw`\.`)}`,
    ];
  } catch {
    return [];
  }
}

const event = JSON.parse(readFileSync(0, 'utf8'));
const command = event.tool_input?.command;

if (
  (event.tool_name === 'Bash' || event.tool_name === 'PowerShell') &&
  typeof command === 'string' &&
  relative(root, resolve(event.cwd ?? '')) === ''
) {
  const forms = [...ALWAYS, ...granted()].map((form) => new RegExp(`^(?:${form})$`));
  // "a && b" is approved only if every part is. A "&&" inside a message fails closed.
  if (command.split(' && ').every((part) => forms.some((form) => form.test(part)))) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
      }),
    );
  }
}
