import {
  AfterContentInit,
  ContentChild,
  Directive,
  ElementRef,
  OnDestroy,
  inject,
} from '@angular/core';

/** Fit the complete commander label, then the front faces together, then the icon.
 * Measure the space between the deck title and the fixed actions, independently of
 * the previous label and visible tags. No work on scroll or change detection. */
@Directive({ selector: '[appLabelFit]', standalone: true })
export class LabelFitDirective implements AfterContentInit, OnDestroy {
  @ContentChild('fitIcon', { static: true }) private icon!: ElementRef<HTMLElement>;
  @ContentChild('fitSlot', { static: true }) private slot!: ElementRef<HTMLElement>;
  @ContentChild('fitText', { static: true }) private text!: ElementRef<HTMLElement>;
  @ContentChild('fitFront', { static: true }) private front!: ElementRef<HTMLElement>;
  private readonly host = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly fit = (): void => this.measure();
  private readonly sizes = new ResizeObserver(this.fit);
  private readonly words = new MutationObserver(this.fit);

  ngAfterContentInit(): void {
    const header = this.host.closest('header') ?? this.host.parentElement!;
    this.sizes.observe(header);
    this.sizes.observe(this.icon.nativeElement);
    const changes = { subtree: true, childList: true, characterData: true };
    this.words.observe(this.slot.nativeElement, changes);
    // The box around the name, not the heading: "Loading…" and the name are two headings.
    const name = header.querySelector('.header-name')?.parentElement;
    if (name) this.words.observe(name, changes);
    document.fonts.addEventListener('loadingdone', this.fit);
  }

  ngOnDestroy(): void {
    this.sizes.disconnect();
    this.words.disconnect();
    document.fonts.removeEventListener('loadingdone', this.fit);
  }

  private measure(): void {
    const header = this.host.closest('header');
    const slot = this.slot.nativeElement;
    const full = this.text.nativeElement;
    const front = this.front.nativeElement;
    this.host.classList.remove('is-spare');
    full.hidden = false;
    front.hidden = true;
    full.style.width = '';
    // A compact layout owns its wrapping. Only the wide header gives the slot a box.
    if (!slot.getClientRects().length) return;
    header?.classList.add('is-fitting');
    // The measuring layout must never outlive the measure.
    try {
      let fits = this.fits(full);
      if (!fits && front.textContent?.trim()) {
        full.hidden = true;
        front.hidden = false;
        front.style.width = '';
        fits = this.fits(front);
        full.hidden = fits;
        front.hidden = !fits;
      }
      this.host.classList.toggle('is-spare', !fits);
    } finally {
      header?.classList.remove('is-fitting');
    }
  }

  private fits(text: HTMLElement): boolean {
    const room = this.slot.nativeElement.getBoundingClientRect();
    const box = text.getBoundingClientRect();
    if (box.width > room.width || box.height > room.height) return false;
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = Array.from(range.getClientRects());
    const widest = Math.max(...lines.map((line) => line.width));
    // A press or the bump scales the button: give the width in its own pixels.
    // Use the fractional layout width. A rounded offsetWidth can invent a scale
    // large enough to split a short name like “Sol Ring” onto a second line.
    const scale = box.width / parseFloat(getComputedStyle(text).width);
    text.style.width = Math.ceil(widest / scale) + 'px';
    return true;
  }
}
