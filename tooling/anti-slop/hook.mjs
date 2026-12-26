// Claude Code PostToolUse hook: scan an edited UI file with detect.mjs.
// Reads the hook JSON from stdin. Exit 2 shows the findings to Claude; any other case exits 0 quietly.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const UI_FILE = /(^|[\\/])(apps[\\/].+\.(html|css|tsx|jsx)|docs[\\/]styleguide\.html)$/;

let file;
try {
  file = JSON.parse(readFileSync(0, 'utf8')).tool_input?.file_path;
} catch {
  process.exit(0);
}
if (!file || !UI_FILE.test(file)) process.exit(0);

const detect = fileURLToPath(new URL('./detect.mjs', import.meta.url));
const result = spawnSync(process.execPath, [detect, file], { encoding: 'utf8' });
if (result.status === 2) {
  process.stderr.write(result.stdout);
  process.exit(2);
}
process.exit(0);
