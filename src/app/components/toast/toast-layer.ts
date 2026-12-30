/**
 * Where the toast layer has to be to be seen and pressed (MtgEngine#1078). A popover sheet and a
 * native dialog are drawn in the browser's top layer, over any z-index, and a modal dialog also
 * makes everything outside it inert. So the layer goes into the modal dialog while one is open,
 * and is itself a popover, shown last, while anything else is in the top layer.
 */

const lastModal = (document: Document): Element | undefined =>
  Array.from(document.querySelectorAll('dialog:modal')).at(-1);

const otherPopover = (document: Document, layer: Element): boolean =>
  Array.from(document.querySelectorAll(':popover-open')).some((el) => el !== layer);

/** Puts the layer over whatever is open now. `toasts`: there is something to show. */
export function raiseLayer(layer: HTMLElement, home: Element, toasts: boolean): void {
  const document = home.ownerDocument;
  const modal = lastModal(document);
  const parent = modal ?? home;
  const held = layer.contains(document.activeElement) ? document.activeElement : null;
  if (layer.parentElement !== parent) parent.appendChild(layer);
  layer.removeAttribute('popover');
  if (toasts && (modal || otherPopover(document, layer)) && layer.showPopover) {
    layer.popover = 'manual';
    layer.showPopover();
  }
  (held as HTMLElement | null)?.focus({ preventScroll: true });
}

/**
 * The standing status line goes into an open modal dialog, or it is dimmed under its backdrop.
 * Over every other window its z-index is enough, so it is never a popover itself.
 */
export function raiseLine(line: HTMLElement, home: Element): void {
  const parent = lastModal(home.ownerDocument) ?? home;
  if (line.parentElement !== parent) parent.appendChild(line);
}

/** Calls `changed` when a sheet or dialog opens or goes, so the layer can be raised again. */
export function watchLayers(layer: HTMLElement, changed: () => void): () => void {
  const document = layer.ownerDocument;
  // Another caller can hide the popover without changing the page at all.
  const hidden = () => layer.matches('[popover]:not(:popover-open)');
  const toggled = (event: Event) => {
    if (event.target !== layer || hidden()) changed();
  };
  document.addEventListener('toggle', toggled, true);
  const observer = new MutationObserver((records) => {
    const opened = records.some((r) => r.attributeName === 'open');
    // Removed with the dialog that held it, or left a popover by a sheet that was removed. In
    // a modal dialog an open popover belongs there: raising it on every change would not end, as
    // placing a toast changes the page (shell-metrics measures with a probe).
    const stale =
      !layer.isConnected ||
      hidden() ||
      (layer.hasAttribute('popover') && !lastModal(document) && !otherPopover(document, layer));
    if (opened || stale) changed();
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open'],
  });
  return () => {
    document.removeEventListener('toggle', toggled, true);
    observer.disconnect();
    layer.remove();
  };
}

/** Whether a sheet, window or menu is open, which takes Escape before a toast does. */
export function sheetOpen(document: Document, layer: Element): boolean {
  const layers = '[aria-modal="true"], [role="dialog"], [role="alertdialog"], [role="menu"]';
  return (
    !!lastModal(document) ||
    otherPopover(document, layer) ||
    Array.from(document.querySelectorAll(layers)).some(
      (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible',
    )
  );
}
