// The anti-slop gate (spec 10.2, item 2; spec 6.1): run the scanner over the two apps and fail on any P0 or P1 finding,
// or on any file with six or more distinct tells. The scanner's own exit code only covers P0 and P1, so the stack
// limit is checked here. Run from the repo root: node tooling/anti-slop/gate.mjs
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const STACK_LIMIT = 6;
const paths = ['apps/player', 'apps/dashboard'];
const root = fileURLToPath(new URL('../../', import.meta.url));
const detect = fileURLToPath(new URL('./detect.mjs', import.meta.url));

function scan() {
  try {
    return execFileSync(process.execPath, [detect, '--json', ...paths], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  } catch (error) {
    // The scanner exits 2 when it finds P0 or P1 tells; its report is still on stdout.
    if (error.status === 2 && error.stdout) return error.stdout;
    throw error;
  }
}

const report = JSON.parse(scan());
const problems = [];
if (report.scanned === 0) problems.push('the scanner read no files');
for (const finding of report.findings) {
  if (finding.severity !== 'P2') {
    problems.push(`${finding.severity} ${finding.id} ${finding.file}:${finding.lines[0]} ${finding.name}`);
  }
}
for (const [file, stack] of Object.entries(report.stacks)) {
  if (stack.distinct >= STACK_LIMIT) problems.push(`${file} carries ${stack.distinct} distinct tells (limit is fewer than ${STACK_LIMIT})`);
}

const { P0, P1, P2 } = report.summary;
console.log(`anti-slop: ${report.scanned} files, P0 ${P0}, P1 ${P1}, P2 ${P2}`);
if (problems.length) {
  console.error(problems.join('\n'));
  console.error('anti-slop gate failed');
  process.exit(1);
}
console.log('anti-slop gate passed');
