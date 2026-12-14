/**
 * An iframe of a fixed size carrying every stylesheet the test page has: the global styles
 * and the component styles Angular has injected so far. Width-gated rules (`upto`, `from`)
 * answer to the frame, not to whatever width the Karma window has, so a spec can lay out the
 * phone or the desktop layout on purpose. Markup put in it keeps the component's attributes
 * (copy a rendered fixture's outerHTML), so emulated encapsulation still matches.
 */
export interface StyledFrame {
  frame: HTMLIFrameElement;
  doc: Document;
  win: Window;
}

export async function styledFrame(width: number, height: number): Promise<StyledFrame> {
  const frame = document.createElement('iframe');
  frame.style.cssText = `position: fixed; left: 0; top: 0; width: ${width}px; height: ${height}px; border: 0`;
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  const loads: Promise<unknown>[] = [];
  document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
    const copy = doc.importNode(node, true) as HTMLElement;
    if (copy instanceof frame.contentWindow!.HTMLLinkElement) {
      loads.push(new Promise((done) => copy.addEventListener('load', done, { once: true })));
    }
    doc.head.appendChild(copy);
  });
  await Promise.all(loads);
  return { frame, doc, win: frame.contentWindow! };
}
