import { AfterViewInit, Directive, ElementRef, NgZone, OnDestroy, inject } from '@angular/core';

/** Free arrange columns keep room for the tallest column name on the board, so the counts,
 * prices and first cards stand level. `--col-name-lines` carries that name's line count. */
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
    return Array.from(this.host.querySelectorAll<HTMLElement>('.free-col-label'));
  }

  private watch(): void {
    const sizes = this.sizes!;
    sizes.disconnect();
    sizes.observe(this.host);
    for (const label of this.labels()) sizes.observe(label);
    this.level();
  }

  private level(): void {
    const lines = this.labels().map((label) => {
      const words = document.createRange();
      words.selectNodeContents(label);
      return new Set(Array.from(words.getClientRects(), (r) => Math.round(r.top))).size;
    });
    this.host.style.setProperty('--col-name-lines', String(Math.max(1, ...lines)));
  }
}
