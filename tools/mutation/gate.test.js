//   node --test tools/mutation/gate.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mutateSpecs, survivorLines } = require('./gate');

test('names each changed range as one StrykerJS file:first-last line range', () => {
  assert.deepEqual(
    mutateSpecs({
      'src/a.ts': [
        [3, 9],
        [20, 20],
      ],
      'src/b.ts': [[1, 2]],
    }),
    ['src/a.ts:3-9', 'src/a.ts:20-20', 'src/b.ts:1-2'],
  );
});

test('reruns the full lines of every mutant pass 1 left alive, and nothing it killed', () => {
  const at = (start, end, status) => ({
    mutatorName: 'X',
    replacement: String(start) + status,
    location: { start: { line: start, column: 1 }, end: { line: end, column: 2 } },
    status,
  });
  const report = {
    files: {
      'src/a.ts': {
        source: '',
        mutants: [
          at(2, 4, 'Survived'),
          at(3, 3, 'NoCoverage'),
          at(7, 7, 'Killed'),
          at(9, 9, 'Survived'),
          at(12, 12, 'NoCoverage'),
          at(30, 30, 'Survived'),
        ],
      },
    },
  };
  assert.deepEqual(survivorLines(report, { 'src/a.ts': [[1, 20]] }), {
    'src/a.ts': [
      [2, 4],
      [9, 9],
      [12, 12],
    ],
  });
});
