import {
  Component,
  ChangeDetectionStrategy,
  ElementRef,
  Injector,
  OnDestroy,
  ViewChild,
  afterNextRender,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { ScrollEdgesDirective } from '../directives/scroll-edges.directive';

@Component({
  selector: 'app-community',
  standalone: true,
  imports: [CommonModule, RouterModule, ScrollEdgesDirective],
  templateUrl: './community.component.html',
  styleUrls: ['./community.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommunityComponent implements OnDestroy {
  @ViewChild('tabs') tabsRef?: ElementRef<HTMLElement>;

  /**
   * Which edges have more strip past them is `appScrollEdges`' job — it puts
   * `can-scroll-left` / `can-scroll-right` on the element and the stylesheet fades that
   * side. This component had its own copy of that listener, its own ResizeObserver and its
   * own pair of signals; the deck's free board then needed the same thing, and a second
   * copy is how two fades drift apart.
   *
   * What stays here is the part that is genuinely this strip's own: bringing the active
   * tab, and a focused one, into view.
   */
  private ro?: ResizeObserver;

  /**
   * The active tab is kept centred while the strip's size changes (the fonts landing, the
   * reader's text size) until the reader moves the strip themselves. After that the scroll
   * position is theirs. At 12 px labels the strip is already scrollable at 320 px and 100%
   * text, so it is centred before a larger text size reflows it (MtgEngine#670); centring
   * once would leave the tab where the old widths put it.
   */
  private moved = false;

  constructor(injector: Injector) {
    // Not ngAfterViewInit: routerLinkActive has not stamped `.active` onto a tab by
    // then, so centring found no active tab and silently did nothing — the strip sat at
    // scrollLeft 8 and landing on /community/players left its own tab off-screen.
    afterNextRender(() => this.init(), { injector });
  }

  ngOnDestroy(): void {
    this.ro?.disconnect();
  }

  private init(): void {
    const el = this.tabsRef?.nativeElement;
    if (!el) return;

    this.tryCentre();
    // A swipe, a wheel turn or a tap on the strip hands the position to the reader. Passive,
    // so a touch or wheel listener never holds the browser's scroll back while it runs.
    for (const type of ['touchstart', 'wheel', 'pointerdown']) {
      // mutation-gate equivalent `{}`: passive only stops a listener cancelling the scroll, and this one never calls preventDefault
      // mutation-gate equivalent `false`: passive only stops a listener cancelling the scroll, and this one never calls preventDefault
      el.addEventListener(type, () => (this.moved = true), { passive: true });
    }

    // The strip is not its final width on first paint — the icon font and the tab labels
    // land after, and it only becomes scrollable once they do. Without watching for that,
    // centring is computed against a geometry that no longer exists a frame later.
    if (typeof ResizeObserver === 'undefined') return;
    this.ro = new ResizeObserver(() => this.tryCentre());
    this.ro.observe(el);
    for (const tab of Array.from(el.children)) this.ro.observe(tab);
  }

  /**
   * Bring the active tab into view whenever the strip is genuinely scrollable, until the
   * reader has moved it.
   *
   * scrollLeft is set directly rather than via scrollIntoView, which also scrolls every
   * scrollable ancestor and would jump the page body.
   */
  private tryCentre(): void {
    if (this.moved) return;
    const el = this.tabsRef?.nativeElement;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    const active = el.querySelector<HTMLElement>('.community-tab.active');
    if (!active) return;

    this.centre(el, active);
  }

  /**
   * Keyboard focus has to bring its tab clear of the fade. Chrome scrolls a focused element
   * only when none of it shows, so Tab could land on a tab still half under the fade, or
   * half off the strip (MtgEngine#654). A focused tab is centred, as the active one is.
   */
  onFocusIn(event: FocusEvent): void {
    this.moved = true;
    this.centre(event.currentTarget as HTMLElement, event.target as HTMLElement);
  }

  /** The browser clamps scrollLeft to the strip's ends, so a first or last tab stops there. */
  private centre(strip: HTMLElement, tab: HTMLElement): void {
    strip.scrollLeft = tab.offsetLeft - (strip.clientWidth - tab.clientWidth) / 2;
  }
}
