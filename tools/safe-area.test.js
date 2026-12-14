// Compiles src/styles/_safe-area.scss with the Sass compiler the Angular build uses and checks
// the CSS the safe-area-padding mixin emits (MtgEngine#263). A browser drops a declaration it
// cannot parse without a word, so an invalid calc() shows up nowhere but here.
//
//   node --test tools/safe-area.test.js

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const sass = require('sass');

const STYLES = path.join(__dirname, '..', 'src', 'styles');

/** The CSS for one `.x { @include safe-area-padding(...) }` rule. */
function compile(args) {
  const source = `@use 'safe-area' as *;\n.x { @include safe-area-padding(${args}); }\n`;
  return sass.compileString(source, { loadPaths: [STYLES], style: 'compressed' }).css;
}

describe('safe-area-padding', () => {
  test('a unitless 0 gap is emitted as a length, so the calc() is valid', () => {
    assert.equal(compile('bottom, $gap: 0'), '.x{padding-bottom:calc(0px + var(--safe-bottom))}');
  });

  test('a 0px gap is emitted unchanged', () => {
    assert.equal(compile('bottom, $gap: 0px'), '.x{padding-bottom:calc(0px + var(--safe-bottom))}');
  });

  test('a 16px gap is kept on top of each named edge', () => {
    assert.equal(
      compile('right left, $gap: 16px'),
      '.x{padding-right:calc(16px + var(--safe-right));padding-left:calc(16px + var(--safe-left))}',
    );
  });

  test('the default pads all four edges by the inset alone', () => {
    assert.equal(
      compile(''),
      '.x{padding-top:calc(0px + var(--safe-top));padding-right:calc(0px + var(--safe-right));' +
        'padding-bottom:calc(0px + var(--safe-bottom));padding-left:calc(0px + var(--safe-left))}',
    );
  });

  test('a unitless gap other than 0 is refused rather than guessed at', () => {
    assert.throws(() => compile('bottom, $gap: 16'), /\$gap must be a length/);
  });
});
