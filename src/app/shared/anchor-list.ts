/**
 * Puts a suggestion list (the `suggestion-list` style mixin) under its field, or above it where
 * the screen ends just below. The list is a `popover="manual"`, so it is placed in the viewport
 * and nothing that scrolls or clips round the field cuts it.
 */
export function anchorList(field: HTMLElement, list: HTMLElement): void {
  const { top, bottom, left, width } = field.getBoundingClientRect();
  const below = window.innerHeight - bottom;
  const above = below < 144 && top > below;
  list.classList.toggle('above', above);
  list.style.setProperty('--left', left + 'px');
  list.style.setProperty('--width', width + 'px');
  // What is left of the screen, short of a page scrollbar and a margin.
  list.style.setProperty('--available', document.documentElement.clientWidth - left - 8 + 'px');
  list.style.setProperty('--anchor', (above ? window.innerHeight - top : bottom) + 6 + 'px');
  list.style.setProperty('--space', Math.max(0, (above ? top : below) - 14) + 'px');
}
