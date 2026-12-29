/** Takes the reader to a refused row of the import sheet, which may sit in a closed group. */
export function showRefusedRow(sheet: HTMLElement, row: HTMLElement | null) {
  // Every marked row is in an open group, not only the one focused.
  sheet.querySelectorAll('.is-refused').forEach((marked) => {
    const group = marked.closest('details');
    if (group) group.open = true;
  });
  row?.scrollIntoView({ block: 'center' });
  // A row taller than the sheet: why, and then the buttons that settle it, must be on screen.
  row?.querySelector('.import-row-error')?.scrollIntoView({ block: 'nearest' });
  row?.querySelector('.import-row-actions')?.scrollIntoView({ block: 'nearest' });
  row?.focus({ preventScroll: true });
}
