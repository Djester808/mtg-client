#!/usr/bin/env node
//
// Fails when a stylesheet that has been moved onto the colour tokens gets a literal colour back.
//
// `global.scss` owns every colour: surfaces (`--bg-*`), edges (`--border-*`, `--ctl-border`),
// text, the accent and its tints (`--accent-*`), scrims (`--scrim-*`) and the semantic inks
// (`--danger-text`, `--pill-ink`). A hex, `rgb()` or named colour written into a component
// drifts from them the first time one moves: the card scanner kept a gold of its own
// (`rgba(200, 160, 80, ...)`) long after the app's accent became purple (MtgEngine#538).
//
// A literal is: a hex colour (3, 4, 6 or 8 digits), a colour function (`rgb()`, `rgba()`,
// `hsl()`, `hsla()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`, `color()`), or a CSS named
// colour (`red`, `white`, ...) as a value of a colour-bearing property. `transparent`,
// `currentColor` and the system colours (`Canvas`, `Highlight`, ...) are not literals: they follow
// the user's own scheme. A literal inside a `var(--x, fallback)` is still a literal.
//
// The repo has far more literals than this check could clear in one change, so it ratchets by
// file: a stylesheet goes on `TOKENISED` once it is clean, and stays clean. Add the next one
// when you finish it. Colours drawn in TypeScript (a canvas overlay) are not stylesheets and are
// not scanned. Comments are ignored, so a comment can still name the colour it replaced.

const fs = require('fs');
const path = require('path');
const { stripComments } = require('./strip-comments');

const SRC = path.join(__dirname, '..', 'src');

/** Stylesheets (relative to `src/`) that carry no literal colour. */
const TOKENISED = [
  'app/components/card-scanner/card-scanner.component.scss',
  'app/components/search-input/search-input.component.scss',
  'app/community/players-list/players-list.component.scss',
];

// A hex colour (not the `#{` of Sass interpolation) or a colour function.
const LITERAL =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\s*\(/gi;

// The CSS named colours, less `transparent` and `currentcolor`.
const NAMED = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet ' +
    'brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan ' +
    'darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
    'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue ' +
    'darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey ' +
    'dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray ' +
    'green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush ' +
    'lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray ' +
    'lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
    'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon ' +
    'mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
    'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin ' +
    'navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen ' +
    'paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple ' +
    'rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna ' +
    'silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle ' +
    'tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
  ).split(' '),
);

// A declaration of a property that holds a colour: `color`, `background`, `border-*`, `outline`,
// `fill`, `stroke`, `*-shadow`, `text-decoration`, `scrollbar-color`, `column-rule`...
const DECLARATION =
  /(?<![\w-])[a-z-]*(?:color|background|border|outline|fill|stroke|shadow|decoration|rule)[a-z-]*\s*:([^;{}]*)/gi;

/** Every literal colour in a set of { file, text }: { file, line, text }. */
function findLiteralColours(sources) {
  const problems = [];
  const report = (file, code, index, text) =>
    problems.push({ file, line: code.slice(0, index).split('\n').length, text });
  for (const { file, text } of sources) {
    const code = stripComments(text);
    for (const m of code.matchAll(LITERAL)) report(file, code, m.index, m[0]);
    for (const decl of code.matchAll(DECLARATION)) {
      // `url(red.png)` is a file name, not a colour; blank it, keeping the offsets.
      const value = decl[1].replace(/url\([^)]*\)/gi, (u) => ' '.repeat(u.length));
      const valueStart = decl.index + decl[0].length - decl[1].length;
      for (const w of value.matchAll(/(?<![\w$#.-])[a-z]+(?![\w-])/gi)) {
        if (NAMED.has(w[0].toLowerCase())) report(file, code, valueStart + w.index, w[0]);
      }
    }
  }
  return problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

function main() {
  const sources = TOKENISED.map((file) => ({
    file,
    text: fs.readFileSync(path.join(SRC, file), 'utf8'),
  }));
  const problems = findLiteralColours(sources);
  if (problems.length) {
    console.error('A tokenised stylesheet has a literal colour again:\n');
    for (const p of problems) console.error(`  ${p.file}:${p.line}  ${p.text}`);
    console.error(
      '\nUse a token from global.scss (--bg-*, --border-*, --accent-*, --scrim-*, ...).\n',
    );
    process.exit(1);
  }
  console.log(`check-literal-colours: ${TOKENISED.length} stylesheet(s) use tokens only`);
}

if (require.main === module) main();

module.exports = { findLiteralColours, TOKENISED };
