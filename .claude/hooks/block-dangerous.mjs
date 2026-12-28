// PreToolUse hook: stops the agent before a command that is hard to undo.
//
// A guardrail against mistakes, NOT a security sandbox: it reads the command as text, so a script,
// an alias or a variable can hide anything from it. On an internal error it lets the call through
// with a warning. What really protects main is branch protection on GitHub.
//
// Exit codes: 0 = allowed, 2 = blocked (the agent reads stderr), 1 = hook error, the call still runs.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_BRANCH = 'main';
const OK = { ok: true };
const block = (reason) => ({ ok: false, reason });

/**
 * The whole decision, without I/O.
 * @param input the hook's JSON: { tool_name, tool_input, cwd }
 * @param ctx { projectDir, home, tempDirs, pushTarget(dir) → the branch a bare `git push` in dir updates }
 */
export function decide({ tool_name, tool_input, cwd }, ctx) {
  if (tool_name === 'Bash') return checkShell(tool_input.command, cwd, ctx);
  return isEnvFile(tool_input.file_path ?? tool_input.notebook_path ?? '') ? ENV_BLOCKED : OK;
}

function checkShell(text, startDir, ctx) {
  let dir = startDir; // null = unknown, after `cd $SOMEWHERE`
  let switchedTo; // branch checked out earlier in the same command line
  const outer = []; // directories to return to when a ( subshell ) ends

  for (const { words: raw, redirects } of parseShell(text)) {
    if (raw[0] === '(') outer.push(dir);
    if (raw[0] === ')') dir = outer.pop() ?? dir;

    const [program, ...args] = dropPrefixes(raw);
    if (redirects.some(isEnvFile)) return ENV_BLOCKED;
    if (!program) continue;

    const name = path.basename(program);
    if (!onlyNamesFiles(name, args) && args.some(mentionsEnvFile)) return ENV_BLOCKED;

    let result = OK;
    if (name === 'cd') {
      dir = resolveDir(args[0] ?? '~', dir, ctx);
    } else if (['bash', 'sh', 'zsh'].includes(name)) {
      const flag = args.findIndex((a) => /^-[a-z]*c$/.test(a));
      if (flag >= 0) result = checkShell(args[flag + 1] ?? '', dir ?? startDir, ctx);
    } else if (name === 'rm') {
      result = checkRm(args, dir, ctx);
    } else if (name === 'gh') {
      result = checkGh(args);
    } else if (name === 'git') {
      const git = parseGit(args, dir ?? startDir);
      if (git.command === 'push') result = checkPush(git.args, switchedTo ?? ctx.pushTarget(git.dir));
      if (git.command === 'clean') result = checkClean(git.args);
      if (git.command === 'checkout' || git.command === 'switch') switchedTo = branchAfter(git.args) ?? switchedTo;
    }
    if (!result.ok) return result;
  }
  return OK;
}

// --- rules ---

const ENV_BLOCKED = block('.env files hold secrets. Read or edit .env.example instead, and ask the user to change the real file.');

const isEnvFile = (file) => /^\.env($|[.*?])/i.test(path.basename(file)) && path.basename(file) !== '.env.example';
/** Also --env-file=.env and HEAD:.env */
const mentionsEnvFile = (word) => word.split(/[=:]/).some(isEnvFile);
/** Commands that print or test a file name but never open the file. */
const onlyNamesFiles = (name, args) => ['echo', 'printf', 'ls', 'test', '['].includes(name) || (name === 'git' && args[0] === 'check-ignore');

function checkPush(args, currentTarget) {
  const VALUE_FLAGS = ['-o', '--push-option', '--repo', '--receive-pack', '--exec'];
  const flags = args.filter((a) => a.startsWith('-'));
  const [, ...refspecs] = args.filter((a, i) => !a.startsWith('-') && !VALUE_FLAGS.includes(args[i - 1]));

  if (flags.some((f) => f.startsWith('--force') || /^-[a-z]*f/.test(f)) || refspecs.some((r) => r.startsWith('+')))
    return block('No force pushes: they rewrite history others may have. Add a new commit and push normally. If the push was rejected, fetch and look at what changed.');

  const targets = refspecs.length ? refspecs.map((r) => destination(r, currentTarget)) : [currentTarget];
  if (targets.includes(DEFAULT_BRANCH) || flags.some((f) => ['--all', '--branches', '--mirror'].includes(f)))
    return block(`No pushes to ${DEFAULT_BRANCH}. Push a feature branch, \`git push -u origin <branch>\`, and open a pull request.`);
  return OK;
}

function destination(refspec, currentTarget) {
  const target = refspec.split(':').at(-1).replace(/^refs\/heads\//, '');
  // `$BRANCH` cannot be resolved here; most likely it is the current branch
  return target === 'HEAD' || target === '@' || target.startsWith('$') ? currentTarget : target;
}

function branchAfter(args) {
  const create = args.findIndex((a) => /^-[bBcC]$/.test(a));
  if (create >= 0) return args[create + 1];
  return args[0] === DEFAULT_BRANCH ? DEFAULT_BRANCH : undefined;
}

function checkClean(args) {
  const has = (letter, long) => args.some((a) => a === long || new RegExp(`^-[a-zA-Z]*${letter}`).test(a));
  if (!has('[xX]') || has('n', '--dry-run')) return OK;
  return block('`git clean -x` also deletes ignored files: node_modules, venvs, .env, worktrees. Use `git clean -fd`, or preview with `git clean -ndx` and remove single paths.');
}

function checkGh(args) {
  const words = args.filter((a, i) => !['-R', '--repo'].includes(a) && !['-R', '--repo'].includes(args[i - 1]));
  const [group, command, ...rest] = words;
  if (group === 'pr' && command === 'merge') return MERGE_BLOCKED;
  if (group === 'api' && words.some((w) => /pulls\/[^/]+\/merge\b|\/merges\b|mergePullRequest|enablePullRequestAutoMerge/.test(w))) return MERGE_BLOCKED;
  if (group === 'workflow' && command === 'run' && rest.some((w) => /^(demo(\.yml)?|demo site)$/i.test(path.basename(w))))
    return block('This deploys the public demo site. It deploys by itself when a pull request is merged; ask the user to run it by hand.');
  return OK;
}
const MERGE_BLOCKED = block('Merging is the user\'s decision. Give them the pull request link and the CI state instead.');

function checkRm(args, dir, ctx) {
  if (!args.some((a) => a === '--recursive' || /^-[a-zA-Z]*[rR]/.test(a))) return OK;
  const isInside = (target) => [ctx.projectDir, ...ctx.tempDirs].some((root) => target.startsWith(root + path.sep));
  const outside = args.filter((a) => !a.startsWith('-')).find((a) => !isInside(resolveDir(a, dir, ctx) ?? ''));
  if (!outside) return OK;
  return block(`Recursive rm only inside the project or a temp folder, and "${outside}" is not (or cannot be resolved). Write the full literal path, or ask the user to delete it.`);
}

/** Absolute path, or null when it depends on something only the shell knows. */
function resolveDir(target, dir, ctx) {
  const expanded = target.replace(/^(~|\$HOME|\$\{HOME\})(?=\/|$)/, ctx.home);
  if (expanded === '-' || /[$`~]/.test(expanded) || (dir === null && !path.isAbsolute(expanded))) return null;
  return path.resolve(dir ?? '/', expanded);
}

// --- reading shell ---

/** `git -C dir -c key=value push origin x` → { dir, command: 'push', args: ['origin', 'x'] } */
function parseGit(args, dir) {
  let i = 0;
  while (args[i]?.startsWith('-')) {
    if (args[i] === '-C') dir = path.resolve(dir, args[i + 1] ?? '');
    i += ['-C', '-c', '--git-dir', '--work-tree'].includes(args[i]) ? 2 : 1;
  }
  return { dir, command: args[i], args: args.slice(i + 1) };
}

/** Drops what may stand before the program: `if`, `sudo`, `KEY=value`, ... */
function dropPrefixes(words) {
  const first = words.findIndex((w) => !/^(\w+=.*|\(|\)|\{|!|if|then|else|do|while|sudo|env|command|time|nohup|exec|xargs)$/s.test(w));
  return first < 0 ? [] : words.slice(first);
}

/** Splits a command line into simple commands. Quoted text stays one word, so "push" in a commit message is just text. */
export function parseShell(text) {
  // a heredoc body is data, not commands
  const source = text.replace(/(?<!<)<<-?\s*(['"]?)(\w+)\1([^\n]*)\n(?:[\s\S]*?\n)??\s*\2(?=\W|$)/g, '$3\n');
  const commands = [];
  let current = { words: [], redirects: [] };
  let word = null; // null = between words
  let isRedirect = false;

  const endWord = () => {
    if (word !== null) (isRedirect ? current.redirects : current.words).push(word);
    if (word !== null) isRedirect = false;
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (current.words.length || current.redirects.length) commands.push(current);
    current = { words: [], redirects: [] };
  };

  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\\') {
      const escaped = source[++i] ?? '';
      if (escaped !== '\n') word = (word ?? '') + escaped;
    } else if (c === "'" || c === '"') {
      word ??= '';
      for (i++; i < source.length && source[i] !== c; i++) {
        if (c === '"' && source[i] === '\\') i++;
        word += source[i] ?? '';
      }
    } else if (c === '#' && word === null) {
      while (i + 1 < source.length && source[i + 1] !== '\n') i++;
    } else if (c === '>' || c === '<') {
      if (/^\d+$/.test(word ?? '')) word = null; // the 2 in 2>&1
      endWord();
      while (/[<>&|]/.test(source[i + 1] ?? '')) i++;
      isRedirect = true;
    } else if (c === '(' || c === ')') {
      endCommand();
      commands.push({ words: [c], redirects: [] });
    } else if (/[;&|\n`]/.test(c)) {
      endCommand();
    } else if (/\s/.test(c)) {
      endWord();
    } else {
      word = (word ?? '') + c;
    }
  }
  endCommand();
  return commands;
}

// --- the hook itself ---

function main() {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const git = (dir, ...args) => {
    try {
      return execFileSync('git', args, { cwd: existsSync(dir) ? dir : input.cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return ''; // not a repo, or no upstream
    }
  };
  const result = decide(input, {
    projectDir: process.env.CLAUDE_PROJECT_DIR ?? input.cwd,
    home: homedir(),
    tempDirs: ['/tmp', '/private/tmp', tmpdir(), realpathSync(tmpdir())],
    pushTarget: (dir) => git(dir, 'rev-parse', '--abbrev-ref', '@{push}').replace(/^[^/]+\//, '') || git(dir, 'branch', '--show-current'),
  });
  if (result.ok) return;
  console.error(`Blocked: ${result.reason}`);
  process.exitCode = 2;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`block-dangerous.mjs failed, so this call was NOT checked: ${e.message}`);
    process.exitCode = 1;
  }
}
