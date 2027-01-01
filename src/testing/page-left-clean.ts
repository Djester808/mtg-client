/**
 * Notes the attributes of `<html>` and `<body>` and what stands in the body. The returned
 * function puts the attributes back, takes away the elements added since and returns those.
 * Karma shows every spec on one page, so anything left behind moves or restyles the next
 * spec's elements (MtgEngine#1215).
 */
export function keepPage(page: Document): () => Element[] {
  const elements = [page.documentElement, page.body];
  const attributes = elements.map(
    (el) => new Map(Array.from(el.attributes, (a) => [a.name, a.value])),
  );
  const children = new Set(Array.from(page.body.children));
  return () => {
    elements.forEach((el, i) => {
      for (const { name } of Array.from(el.attributes))
        if (!attributes[i].has(name)) el.removeAttribute(name);
      for (const [name, value] of attributes[i])
        if (el.getAttribute(name) !== value) el.setAttribute(name, value);
    });
    const added = Array.from(page.body.children).filter((el) => !children.has(el));
    added.forEach((el) => el.remove());
    return added;
  };
}
