import {
  AfterContentInit,
  ContentChild,
  Directive,
  ElementRef,
  OnDestroy,
  inject,
} from '@angular/core';

/** A label is drawn whole or not at all. Where `fitText` has no room in `fitSlot`, the host is
 * `is-spare` and draws its icon alone. Where it has, it takes the width of its longest line, so
 * the host hugs two lines.
 *
 * It measures when the room (the host's parent) or `fitIcon` (the text size) changes size, when
 * the words change and when a font arrives. None of those is changed by the measuring, and none
 * happens on a scroll or a change detection pass. */
@Directive({ selector: '[appLabelFit]', standalone: true })
export class LabelFitDirective implements AfterContentInit, OnDestroy {
  @ContentChild('fitIcon', { static: true }) private icon!: ElementRef<HTMLElement>;
  @ContentChild('fitSlot', { static: true }) private slot!: ElementRef<HTMLElement>;
  @ContentChild('fitText', { static: true }) private text!: ElementRef<HTMLElement>;
  private readonly host = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly fit = (): void => this.measure();
  private readonly sizes = new ResizeObserver(this.fit);
  private readonly words = new MutationObserver(this.fit);

  ngAfterContentInit(): void {
    this.sizes.observe(this.host.parentElement!);
    this.sizes.observe(this.icon.nativeElement);
    this.words.observe(this.text.nativeElement, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    document.fonts.addEventListener('loadingdone', this.fit);
  }

  ngOnDestroy(): void {
    this.sizes.disconnect();
    this.words.disconnect();
    document.fonts.removeEventListener('loadingdone', this.fit);
  }

  private measure(): void {
    const slot = this.slot.nativeElement;
    const text = this.text.nativeElement;
    text.style.width = '';
    // Without a box of its own the slot sets no limit: another layout draws this button.
    if (!slot.getClientRects().length) {
      this.host.classList.remove('is-spare');
      return;
    }
    const room = slot.getBoundingClientRect();
    const box = text.getBoundingClientRect();
    const spare = box.width > room.width || box.height > room.height;
    this.host.classList.toggle('is-spare', spare);
    if (spare) return;
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = Array.from(range.getClientRects());
    const widest =
      Math.max(...lines.map((line) => line.right)) - Math.min(...lines.map((line) => line.left));
    // Two lines sit higher than the box's middle: the style sheet lifts them.
    this.host.classList.toggle('is-two', lines.length > 1);
    // A press or the bump scales the button: give the width in its own pixels.
    // To two places: offsetWidth is whole pixels, and that rounding is not a scale.
    const scale = Math.round((box.width / text.offsetWidth) * 100) / 100;
    text.style.width = Math.ceil(widest / scale) + 'px';
  }
}
