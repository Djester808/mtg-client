// Fails when the production index.html carries code that the content security policy in
// src/index.html blocks: an inline event handler (onload=, onclick=...), an inline <script>
// or a javascript: URL. `script-src 'self'` refuses all three, and the failure is silent
// in a browser. Critical-CSS inlining once loaded the global stylesheet through
// onload="this.media='all'", and every production page rendered unstyled (MtgEngine#31).
// ng serve never builds that way, so only the production output can show it.
//
//   node tools/check-csp-build.js [path/to/index.html]   (default: the production build)

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_INDEX = path.join(__dirname, '..', 'dist', 'mtg-client', 'browser', 'index.html');

/** Every piece of inline code in the page, one line each, in document order. */
function findInlineCode(html) {
  const found = [];
  for (const [tag] of html.matchAll(/<[a-z][^>]*>/gi)) {
    for (const [, name] of tag.matchAll(/\s(on[a-z]+)\s*=/gi))
      found.push(`inline handler ${name} in ${tag.slice(0, 120)}`);
    if (/\s(?:href|src|action|formaction)\s*=\s*["']?\s*javascript:/i.test(tag))
      found.push(`javascript: URL in ${tag.slice(0, 120)}`);
  }
  for (const [, attrs] of html.matchAll(/<script\b([^>]*)>/gi)) {
    if (!/\ssrc\s*=/i.test(attrs)) found.push(`inline <script${attrs}>`);
  }
  return found;
}

if (require.main === module) {
  const file = process.argv[2] ?? DEFAULT_INDEX;
  if (!fs.existsSync(file)) {
    console.error(
      `check-csp-build: ${file} not found; run ng build --configuration production first`,
    );
    process.exit(1);
  }
  const found = findInlineCode(fs.readFileSync(file, 'utf8'));
  if (found.length) {
    console.error(`check-csp-build: ${file} has code that script-src 'self' blocks:`);
    for (const line of found) console.error(`  ${line}`);
    process.exit(1);
  }
  console.log(`check-csp-build: ${path.relative(process.cwd(), file)} has no inline code`);
}

module.exports = { findInlineCode };
