import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { decide } from './block-dangerous.mjs';

const PROJECT = '/work/app';
const context = (branch) => ({
  projectDir: PROJECT,
  home: '/home/me',
  tempDirs: ['/tmp'],
  pushTarget: (dir) => (dir.includes('.worktrees/') ? 'feature' : branch),
});
const bash = (command, branch = 'feature') => decide({ tool_name: 'Bash', tool_input: { command }, cwd: PROJECT }, context(branch));

const allowed = (title, commands, branch) =>
  test(`allows ${title}`, () => {
    for (const c of commands) assert.deepEqual(bash(c, branch), { ok: true }, c);
  });
const blocked = (title, commands, reason, branch) =>
  test(`blocks ${title}`, () => {
    for (const c of commands) {
      const result = bash(c, branch);
      assert.equal(result.ok, false, c);
      assert.match(result.reason, reason, c);
    }
  });

blocked('a push to main', [
  'git push origin main',
  'git push origin HEAD:main',
  'git push origin feature:refs/heads/main',
  'git push origin --delete main',
  'git push --all',
  'git -C api push origin main',
  'npm test && git push origin main 2>&1 | tail -3',
  'GIT_TRACE=1 git push origin main',
  'bash -c "git push origin main"',
  'git push \\\n  origin main',
  'git checkout main && git push',
], /No pushes to main/);
blocked('a push without a target while on main', ['git push', 'git push origin', 'git push -u origin HEAD', 'git push 2>&1', 'git push origin "$(git branch --show-current)"'], /No pushes to main/, 'main');
allowed('a push of a feature branch', ['git push', 'git push -u origin feature', 'git push origin HEAD', 'git push origin fix-main', 'git push origin main:feature']);
allowed('a push from elsewhere while the project is on main', [
  'git push -u origin feature',
  'git checkout -b feature && git push',
  'cd .worktrees/feature && git push',
  'git -C .worktrees/feature push',
], 'main');
blocked('a push after a subshell came back to main', ['(cd .worktrees/feature && npm test); git push'], /No pushes to main/, 'main');
allowed('"push" as plain text', [
  'git commit -m "block git push origin main"',
  "git commit -m 'fix; git push --force origin main'",
  `git commit -m "$(cat <<'EOF'\nfix: don't git push origin main\n\ngit push --force\nEOF\n)"`,
  "cat > notes.md <<'EOF'\ngit push origin main\nEOF",
  'echo hi # git push origin main',
  'git log --grep push main',
], 'main');

blocked('a force push', ['git push -f', 'git push --force origin feature', 'git push --force-with-lease', 'git push -uf origin feature', 'git push origin +feature'], /force/);

blocked('a merge', [
  'gh pr merge 12 --squash',
  'gh -R me/app pr merge 12',
  'GH_TOKEN=x gh pr merge --auto',
  'gh api -X PUT repos/me/app/pulls/12/merge',
  "gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'",
], /user's decision/);
allowed('other gh commands', ['gh pr view 12', 'gh pr create --title "merge the two parsers"', 'gh api repos/me/app/pulls/12', 'gh workflow run ci.yml']);
blocked('a deploy', ['gh workflow run demo.yml', 'gh workflow run "Demo site"'], /demo site/);

blocked('.env files in shell', ['cat .env', 'cat api/.env.local', 'echo KEY=1 >> .env', 'cp .env.example .env', 'git show HEAD:.env', 'cat .env*'], /secrets/);
allowed('.env.example and names only', ['cat .env.example', 'ls -la .env', 'echo .env >> .gitignore', 'git check-ignore .env', 'cat src/env.ts']);
test('.env files in the file tools', () => {
  const file = (tool_name, tool_input) => decide({ tool_name, tool_input, cwd: PROJECT }, context('feature')).ok;
  assert.equal(file('Read', { file_path: '/work/app/.env' }), false);
  assert.equal(file('Edit', { file_path: '/work/app/api/.env.production' }), false);
  assert.equal(file('Write', { file_path: '/work/app/.env.example' }), true);
  assert.equal(file('NotebookEdit', { notebook_path: '/work/app/a.ipynb' }), true);
});

blocked('a recursive rm outside the project', [
  'rm -rf /',
  'rm -rf ~',
  'rm -rf ~/Desktop',
  'rm -fr ../other',
  'rm -r --force /work/app-two',
  'rm -rf .',
  'rm -rf "$DIR/build"',
  'cd / && rm -rf work',
  'cd "$DIR" && rm -rf build',
  'sudo rm -Rf /usr',
], /Recursive rm/);
allowed('a normal rm', ['rm -rf web/dist', 'rm -rf /tmp/x', 'cd web && rm -rf dist ../api/dist', 'rm ../one-file.txt', 'git rm -r old']);

blocked('git clean -x', ['git clean -fdx', 'git clean -xdf', 'git clean -f -X'], /ignored files/);
allowed('git clean without -x, or as a preview', ['git clean -fd', 'git clean -ndx']);

test('exit codes: 2 = blocked, 0 = allowed, 1 = hook error, not blocking', () => {
  const run = (input) => spawnSync(process.execPath, [fileURLToPath(new URL('./block-dangerous.mjs', import.meta.url))], { input, encoding: 'utf8' });
  const call = (command) => JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: process.cwd() });

  const stopped = run(call('git push origin HEAD:main'));
  assert.equal(stopped.status, 2);
  assert.match(stopped.stderr, /^Blocked: No pushes to main/);
  assert.equal(run(call('git status')).status, 0);

  const broken = run('not json');
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /NOT checked/);
});
