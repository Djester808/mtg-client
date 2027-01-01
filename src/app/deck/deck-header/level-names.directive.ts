import { AfterViewInit, Directive, ElementRef, NgZone, OnDestroy, inject } from '@angular/core';

/** Free arrange reserves the tallest name and inline count above every price and first card.
 * Measure the un-stretched title, never the grid row whose height we set. */
@Directive({ selector: '[appLevelNames]', standalone: true })
export class LevelNamesDirective implements AfterViewInit, OnDestroy {
  private readonly host: HTMLElement = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly zone = inject(NgZone);
  private sizes?: ResizeObserver;
  private names?: MutationObserver;

  ngAfterViewInit(): void {
    // Made outside Angular: zone.js binds a MutationObserver to the zone it is created in.
    this.zone.runOutsideAngular(() => {
      this.sizes = new ResizeObserver(() => this.level());
      this.names = new MutationObserver(() => this.watch());
      this.names.observe(this.host, { childList: true, subtree: true, characterData: true });
      this.watch();
    });
  }

  ngOnDestroy(): void {
    this.sizes?.disconnect();
    this.names?.disconnect();
  }

  private labels(): HTMLElement[] {
    return Array.from(this.host.querySelectorAll<HTMLElement>('.free-col-title'));
  }

  private watch(): void {
    const sizes = this.sizes!;
    sizes.disconnect();
    sizes.observe(this.host);
    for (const label of this.labels()) sizes.observe(label);
    this.level();
  }

  private level(): void {
    const heights = this.labels().map((title) => title.getBoundingClientRect().height);
    this.host.style.setProperty('--col-name-height', Math.max(0, ...heights) + 'px');
  }
}
