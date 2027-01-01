/**
 * Karma shows jasmine's report in the same body as the fixtures, above them. Each failed spec
 * adds its messages and stacks there, so one failure pushed later fixtures down or out of the
 * window and failed specs that measure the page (MtgEngine#1215). A run hides the report;
 * Karma's debug page, where a person reads it, keeps it.
 */
export function hideRunReport(page: Document, path: string): void {
  if (path.endsWith('/debug.html')) return;
  const style = page.head.appendChild(page.createElement('style'));
  style.textContent = '.jasmine_html-reporter { display: none; }';
}

/**
 * Notes the attributes of `<html>` and `<body>`. The returned function puts them back, so that
 * no spec restyles the next one's page.
 */
export function keepPage(page: Document): () => void {
  const elements = [page.documentElement, page.body];
  const attributes = elements.map(
    (el) => new Map(Array.from(el.attributes, (a) => [a.name, a.value])),
  );
  return () => {
    elements.forEach((el, i) => {
      for (const { name } of Array.from(el.attributes))
        if (!attributes[i].has(name)) el.removeAttribute(name);
      for (const [name, value] of attributes[i])
        if (el.getAttribute(name) !== value) el.setAttribute(name, value);
    });
  };
}
