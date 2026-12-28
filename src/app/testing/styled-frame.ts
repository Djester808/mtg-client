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
  document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
    // Karma's HTML reporter (kjhtml) puts jasmine.css on the page, and its `body { overflow-y:
    // scroll }` copied into the frame drew a 4 px scrollbar (global.scss's width), so every
    // frame laid out 4 px narrower than asked, and only under that reporter (MtgEngine#595).
    // It styles the test runner, never the app: leave it out.
    if (node instanceof HTMLLinkElement && node.href.includes('/jasmine-core/')) return;
    if (node instanceof HTMLLinkElement) {
      // The page has already loaded this sheet. Copying the <link> would fetch it again from
      // the Karma server, which is busy bundling under load, and wait on a `load` event that
      // never fires when the request fails. Copy the rules it already holds instead: no
      // request, nothing to wait for, so the frame is styled the moment it is returned.
      const rules = node.sheet?.cssRules;
      if (!rules) return;
      const style = doc.createElement('style');
      // mutation-gate equivalent `""`: every rule's cssText ends in `}`, so rules join into the same sheet with or without a newline
      style.textContent = Array.from(rules, (rule) => rule.cssText).join('\n');
      doc.head.appendChild(style);
    } else {
      doc.head.appendChild(doc.importNode(node, true));
    }
  });
  return { frame, doc, win: frame.contentWindow! };
}

/**
 * Stands the frame in for a mouse or a finger, whatever the browser Karma runs in reports:
 * makes `(hover: none)` match only for `touch`, preserving any size conditions.
 * Call it once every sheet is in the frame (after `mountStyled`, which adds the component's own).
 */
export function setPointer(target: StyledFrame, kind: 'mouse' | 'touch'): void {
  const lifted: string[] = [];
  const MediaRule = (target.win as typeof window).CSSMediaRule;
  for (const sheet of Array.from(target.doc.styleSheets)) {
    const rules = sheet.cssRules;
    for (let i = rules.length - 1; i >= 0; i--) {
      const rule = rules[i];
      if (!(rule instanceof MediaRule)) continue;
      // Sass combines nested touch and short-landscape queries into a single media rule.
      if (rule.conditionText.includes(' and (hover: none)')) {
        if (kind === 'touch')
          rule.media.mediaText = rule.conditionText.replace(' and (hover: none)', '');
        else sheet.deleteRule(i);
      } else if (rule.conditionText.replace(/\s/g, '') === '(hover:none)') {
        lifted.unshift(...Array.from(rule.cssRules, (inner) => inner.cssText));
        sheet.deleteRule(i);
      }
    }
  }
  if (kind === 'touch') {
    const style = target.doc.createElement('style');
    style.textContent = lifted.join('\n');
    target.doc.head.appendChild(style);
  }
}

/**
 * Puts `html` in the frame inside a `hostTag` element, styled by `component`'s own
 * stylesheet, without constructing the component: for layout specs of components whose
 * constructors need services the layout does not care about. The compiled styles carry
 * `%COMP%` where Angular writes its encapsulation id; this picks one and stamps the matching
 * host and content attributes on the markup, which is what a rendered component carries.
 * Omit `component` for markup styled by the global stylesheet alone.
 *
 * Risk: `ɵcmp.styles` is a private Angular API with no stability promise. An Angular upgrade
 * (Djester808/MtgEngine#47) can rename or reshape it. The failure is loud, never a false
 * green: a missing `styles` throws a TypeError here, and an empty or unstyled result makes
 * the layout and inset assertions in the specs that use this (safe-area-audit and the others)
 * fail. If those specs go red after an upgrade, look here first.
 */
export function mountStyled(
  target: StyledFrame,
  hostTag: string,
  html: string,
  component?: unknown,
): HTMLElement {
  const id = `sf${target.doc.querySelectorAll('[data-styled-frame]').length}`;
  if (component) {
    const styles = (component as { ɵcmp: { styles: string[] } }).ɵcmp.styles;
    const style = target.doc.createElement('style');
    style.setAttribute('data-styled-frame', id);
    style.textContent = styles.join('\n').replace(/%COMP%/g, id);
    target.doc.head.appendChild(style);
  }
  const host = target.doc.createElement(hostTag);
  host.innerHTML = html;
  if (component) {
    host.setAttribute(`_nghost-${id}`, '');
    host.querySelectorAll('*').forEach((el) => el.setAttribute(`_ngcontent-${id}`, ''));
  }
  target.doc.body.appendChild(host);
  return host;
}
