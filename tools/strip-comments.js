// Shared by the check-*.js tools that read stylesheets and templates.

/**
 * Comments become blanks of the same shape, so line numbers survive: block and HTML comments,
 * and `//` line comments that open a line or follow whitespace (so `url(//cdn)` and `http://`
 * stay). Without the line comments, `// Not --nav-top: …` counted as a definition and a
 * commented-out `var(--x)` as a use.
 */
function stripComments(text) {
  const blank = (c) => c.replace(/[^\n]/g, ' ');
  return text
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/(?<!\S)\/\/[^\n]*/g, blank);
}

module.exports = { stripComments };
