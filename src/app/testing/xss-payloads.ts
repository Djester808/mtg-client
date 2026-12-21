/**
 * Shared by the symbol-pipe specs: hostile `{…}` inputs and a DOM check that an HTML
 * string carries no script surface. Parsed through a <template> so nothing in it runs.
 */
export const HOSTILE_SYMBOLS: string[] = [
  `{x/y" onmouseover="alert(1)}`,
  `{x/y' onmouseover='alert(1)}`,
  `{X/Y" ONMOUSEOVER="ALERT(1)}`,
  `{x/y"><img src=x onerror=alert(1)>}`,
  `{x/y"autofocus onfocus="alert(1)}`,
  `{javascript:alert(1)/x}`,
  `{a/b c" onclick="x}`,
  `{x/y" style="position:fixed;inset:0}`,
];

/** Returns every problem found in `html`; an empty list means the markup is inert. */
export function scriptSurface(html: string): string[] {
  const t = document.createElement('template');
  t.innerHTML = html;
  const problems: string[] = [];
  t.content.querySelectorAll('*').forEach((el) => {
    const tag = el.tagName.toLowerCase();
    if (!['i', 'br', 'a'].includes(tag)) problems.push(`element <${tag}>`);
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) problems.push(`event handler ${name} on <${tag}>`);
      else if (name === 'class') {
        for (const c of attr.value.split(/\s+/).filter(Boolean)) {
          if (!/^(ms|kw-link|ms-[a-z0-9-]+)$/.test(c)) problems.push(`class "${c}" on <${tag}>`);
        }
      } else if (name === 'href') {
        if (!attr.value.startsWith('/kb?kw=')) problems.push(`href "${attr.value}"`);
      } else if (name === 'role' || name === 'aria-hidden' || name === 'aria-label') {
        // What a glyph needs to be read as words; the label is only a symbol's own words.
        if (tag !== 'i' || !/^[\w∞½ ,]+$/.test(attr.value))
          problems.push(`${name} "${attr.value}" on <${tag}>`);
      } else problems.push(`attribute ${name} on <${tag}>`);
    }
  });
  return problems;
}
