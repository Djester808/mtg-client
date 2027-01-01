import { motionReduced } from '../../shared/reorder-motion.directive';

/** The motion table's sheet: `--dur-sheet` on `--ease-drawer`. */
const SLIDE = { duration: 300, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' };
/** `--dur-reduced-fade`. */
const FADE = { duration: 100 };

/**
 * Wide or narrow, for the deck's Insights drawer (MtgEngine#1159). The drawer is laid out at
 * its new width at once and only uncovered or covered, so no frame lays the cards out again
 * (MtgEngine#645).
 */
export class PanelWidth {
  /** What the button says. */
  expanded = false;
  /** What the drawer is drawn at: still wide while it draws back. */
  wide = false;
  private rest = 0;
  private motion?: Animation;

  constructor(
    private readonly doc: Document,
    private readonly draw: () => void,
  ) {}

  set(panel: HTMLElement, wide: boolean): void {
    if (wide === this.expanded) return;
    // What shows at this moment: a second press turns the edge around from there.
    const shown = panel.offsetWidth - this.clipped(panel);
    this.motion?.cancel();
    if (!this.wide) this.rest = panel.offsetWidth;
    this.expanded = wide;
    const reduced = motionReduced(this.doc);
    if (wide || reduced) {
      this.wide = wide;
      this.draw();
      this.motion = reduced
        ? panel.animate([{ opacity: 0 }, { opacity: 1 }], FADE)
        : this.slide(panel, panel.offsetWidth - shown, 0);
      return;
    }
    this.draw();
    const width = panel.offsetWidth;
    const leaving = this.slide(panel, width - shown, width - this.rest, 'forwards');
    this.motion = leaving;
    leaving.onfinish = () => {
      this.wide = false;
      this.draw();
      leaving.cancel();
    };
  }

  /** Narrow at once: another drawer, a new opening, or a window with no room. */
  reset(): void {
    this.motion?.cancel();
    this.expanded = this.wide = false;
  }

  /** How much of the drawer's left side a slide is clipping away. */
  private clipped(panel: HTMLElement): number {
    const clip = this.doc.defaultView?.getComputedStyle(panel).clipPath ?? '';
    const left = /^inset\(0px 0px 0px ([\d.]+)px\)$/.exec(clip);
    return left ? Number(left[1]) : 0;
  }

  private slide(panel: HTMLElement, from: number, to: number, fill?: FillMode): Animation {
    const clip = (px: number) => ({ clipPath: 'inset(0 0 0 ' + px + 'px)' });
    return panel.animate([clip(from), clip(to)], { ...SLIDE, fill });
  }
}
