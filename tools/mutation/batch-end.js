// A Stryker range has to hold a whole node. Let a block run to the end of the original
// hunk, but leave nodes starting past this batch's last line to the next batch.
// Babel supplies the source file through the path's hub. Only the final hunk can be cut.
const path = require('node:path');
const { file, last } = JSON.parse(process.env.MUTATION_BATCH_END);
const value = {
  shouldIgnore({ hub, node }) {
    if (node.loc?.start.line > last && path.resolve(hub.file.opts.filename) === path.resolve(file))
      return 'Outside the batch (mutate filter)';
  },
};

exports.strykerPlugins = [{ kind: 'Ignore', name: 'batch-end', value }];
