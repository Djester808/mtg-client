// A ratchet gate's baseline as the base branch has it, and where git says files were renamed.
const { execFileSync } = require('node:child_process');

const run = (root, args) =>
  execFileSync('git', args, { encoding: 'utf8', cwd: root, stdio: 'pipe' }).trim();

/** The baseline `file` at `ref` (or where this branch left it); undefined when there is none. */
function readBase(root, file, ref, explicit) {
  try {
    const from = explicit ? ref : run(root, ['merge-base', 'HEAD', ref]);
    if (!run(root, ['ls-tree', '--name-only', from, '--', file])) return;
    return JSON.parse(run(root, ['show', from + ':' + file]));
  } catch (error) {
    // Locally origin/master may not be there; CI names its base and must be able to read it.
    if (!explicit) return;
    console.error('Cannot read base ' + ref + ': ' + error.message);
    process.exit(1);
  }
}

/** { new path: old path } for each file git sees as renamed since `ref` (or since the branch). */
function renamed(root, ref, explicit) {
  try {
    const from = explicit ? ref : run(root, ['merge-base', 'HEAD', ref]);
    const lines = run(root, ['diff', '--name-status', '--find-renames', '--diff-filter=R', from]);
    return Object.fromEntries(
      lines
        .split('\n')
        .filter(Boolean)
        .map((line) => line.split('\t'))
        .map(([, before, after]) => [after, before]),
    );
  } catch {
    return {};
  }
}

module.exports = { readBase, renamed };
