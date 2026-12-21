// Fails when the production stylesheet gives a mana symbol's class a Tailwind margin.
// mana-font names its symbols ms-<name> (ms-3 is the generic {3}), and Tailwind reads the same
// names as its margin-inline-start utility. Once a scanned file spelled ms-3, styles.css shipped
// `.ms-3{margin-inline-start:.75rem}` and every {3} symbol in the app, in costs and rules text,
// sat 12 px right of where it belonged (MtgEngine#684). tailwind.config.js blocks the names; this
// reads what was actually built, so a name the blocklist misses still fails CI.
//
//   node tools/check-mana-margins.js [path/to/styles.css]   (default: the production build)

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_DIR = path.join(__dirname, '..', 'dist', 'mtg-client', 'browser');

/** A class a mana symbol can carry: the shape `mana.utils.ts` lets through. */
const MANA_CLASS = /^ms-[a-z0-9-]+$/;

/**
 * Every rule whose whole selector is one mana symbol class and which sets margin-inline-start,
 * the declaration Tailwind's ms-* utility writes. mana-font's own rules (`.ms-3::before`, and
 * `.ms-2 { margin-left: inherit }`) and the app's scoped rules are not Tailwind's and pass.
 */
function findManaMargins(css) {
  const found = [];
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/(^|;)\s*margin-inline-start\s*:/.test(body)) continue;
    for (const selector of selectors.split(',')) {
      // A mana class needs no CSS escape, so an escaped name (`.ms-0\.5`) is never one.
      const name = /^\s*\.([\w-]+)\s*$/.exec(selector)?.[1];
      if (name && MANA_CLASS.test(name)) found.push(`.${name} { ${body.trim()} }`);
    }
  }
  return found;
}

/** The production build's global stylesheet (its name carries a content hash). */
function builtStylesheet(dir = DEFAULT_DIR) {
  if (!fs.existsSync(dir)) return null;
  const name = fs.readdirSync(dir).find((f) => /^styles(-[A-Z0-9]+)?\.css$/i.test(f));
  return name ? path.join(dir, name) : null;
}

if (require.main === module) {
  const file = process.argv[2] ?? builtStylesheet();
  if (!file || !fs.existsSync(file)) {
    console.error(
      `check-mana-margins: ${file ?? DEFAULT_DIR + '/styles-*.css'} not found; ` +
        'run ng build --configuration production first',
    );
    process.exit(1);
  }
  const found = findManaMargins(fs.readFileSync(file, 'utf8'));
  if (found.length) {
    console.error(
      `check-mana-margins: ${file} gives mana symbol classes a Tailwind margin. ` +
        'Add the name to the blocklist in tailwind.config.js:',
    );
    for (const rule of found) console.error(`  ${rule}`);
    process.exit(1);
  }
  console.log(
    `check-mana-margins: ${path.relative(process.cwd(), file)} has no margin on a mana symbol`,
  );
}

module.exports = { findManaMargins, builtStylesheet };
