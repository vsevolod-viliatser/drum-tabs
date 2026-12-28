// PostToolUse hook: lints only the file that was just edited. Reports, never fixes.
// Exit codes: 0 = clean or not a linted file, 2 = lint errors (the agent reads stderr), 1 = could not lint, not blocking.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

const file = realpathSync(JSON.parse(readFileSync(0, 'utf8')).tool_input.file_path);
// the file's own checkout, which may be a worktree
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: path.dirname(file), encoding: 'utf8' }).trim();
const [area] = path.relative(root, file).split(path.sep);

const linter =
  ['api', 'web'].includes(area) && /\.tsx?$/.test(file)
    ? { bin: `${area}/node_modules/.bin/oxlint`, args: ['-c', path.join(root, '.oxlintrc.json')], setup: `npm ci in ${area}/` }
    : area === 'workers' && file.endsWith('.py')
      ? { bin: 'workers/.venv/bin/ruff', args: ['check', '--quiet'], setup: 'the workers setup from .claude/rules/workflow.md' }
      : null;

if (linter) {
  const bin = path.join(root, linter.bin);
  if (!existsSync(bin)) {
    console.error(`Not linted, ${linter.bin} is missing. Run ${linter.setup}.`);
    process.exit(1);
  }
  const { status, stdout, stderr } = spawnSync(bin, [...linter.args, file], { encoding: 'utf8' });
  if (status !== 0) {
    console.error(`Lint errors in ${path.relative(root, file)}, fix them:\n${stdout}${stderr}`);
    process.exit(2);
  }
}
