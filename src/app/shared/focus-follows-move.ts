import type { NgZone } from '@angular/core';

/**
 * Keeps a keyboard or switch user's place when a page moves a group of controls from one
 * parent to another as the screen turns: the deck's board switch and drawer buttons
 * (MtgEngine#555) and the binder's filter bar (MtgEngine#573), which render in the header rail
 * on a short landscape screen and above the cards elsewhere. The render that moves them
 * destroys the focused control and draws its twin in the other place, and focus fell to the
 * page with it.
 *
 * The page reports focus going in and out (`note`, `forget`, from its host's focusin and
 * focusout) and calls `restore` after every render (`afterRender`, not
 * `ngAfterViewChecked`: from that hook, focus came back on some turns and not on others).
 * The twin is the control at the same place among `selector`'s matches, which are the same
 * controls in the same order in either home.
 */
export class FocusFollowsMove {
  private focused: { el: HTMLElement; index: number } | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly selector: string,
    private readonly zone: NgZone,
  ) {}

  /**
   * Focus came to `el`, which stands for the control `at`: itself, or the control that opened
   * the popup `el` is in, which closes when the group moves. Anything else on the page is
   * remembered too, at index -1, which names no twin: focus that moved off the group is never
   * pulled back to it.
   */
  note(el: HTMLElement, at: HTMLElement = el): void {
    this.focused = { el, index: this.controls().indexOf(at) };
  }

  /**
   * Focus left `el`. Forgotten a frame later: a control removed from the page blurs as it
   * goes, but the render that removed it hands focus on before that frame.
   */
  forget(el: HTMLElement): void {
    this.zone.runOutsideAngular(() =>
      requestAnimationFrame(() => {
        if (this.focused?.el === el) this.focused = null;
      }),
    );
  }

  /**
   * After a render: if the focused control was removed and nothing else took focus, its
   * twin takes it. Focus the page put somewhere else in the same pass stays there.
   */
  restore(): void {
    const removed = this.focused;
    if (!removed || removed.el.isConnected) return;
    this.focused = null;
    if (document.activeElement !== document.body) return;
    this.controls()[removed.index]?.focus();
  }

  private controls(): HTMLElement[] {
    return Array.from(this.host.querySelectorAll<HTMLElement>(this.selector));
  }
}
