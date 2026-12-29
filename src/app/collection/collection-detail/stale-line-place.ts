/**
 * Draws the "Cards didn't load" line as Select closes. At or near the top of the cards, or with
 * none shown, it brings the line into view. Further down the card in view keeps its place, and
 * the answer is false: the reader cannot see the line, so the caller has to say the failure.
 */
export function drawStaleLine(area: HTMLElement, draw: () => void): boolean {
  const top = area.getBoundingClientRect().top;
  const kept =
    area.scrollTop > area.clientHeight / 2
      ? Array.from(area.querySelectorAll('.card-wrap, .col-text-row')).find(
          (card) => card.getBoundingClientRect().bottom > top,
        )
      : undefined;
  const at = kept?.getBoundingClientRect().top ?? 0;
  draw();
  const line = area.querySelector('.stale-rows');
  if (!line) return true;
  if (kept) {
    // The line went in above: move by as much as the card did.
    area.scrollTop += kept.getBoundingClientRect().top - at;
    return false;
  }
  // The filter bar is stuck to the top of the card area and covers a heading scrolled under it.
  line.scrollIntoView({ block: 'start' });
  area.scrollTo({ top: 0 });
  return true;
}
