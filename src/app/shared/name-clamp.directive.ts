import {
  Directive,
  ElementRef,
  HostBinding,
  Input,
  NgZone,
  OnDestroy,
  OnInit,
  inject,
  signal,
} from '@angular/core';

/**
 * Lets a tile whose name is cut short show all of it (MtgEngine#318).
 *
 * Put it on the tile and name the element that carries the clamp. It watches that element,
 * and `clamped()` is true while the name needs more lines than the stylesheet allows
 * (`--name-lines`, set by the `tile-name` mixin). `toggle()` flips `expanded()`, which puts
 * `is-name-expanded` on the tile so the stylesheet can lift the clamp. A name that fits
 * never shows a toggle, so a short name keeps its tile height.
 */
@Directive({
  selector: '[appNameClamp]',
  exportAs: 'appNameClamp',
  standalone: true,
})
export class NameClampDirective implements OnInit, OnDestroy {
  /** Selector of the clamped name inside the tile. */
  @Input({ required: true, alias: 'appNameClamp' }) nameSelector!: string;

  readonly clamped = signal(false);
  readonly expanded = signal(false);

  @HostBinding('class.is-name-expanded') get isExpanded(): boolean {
    return this.expanded();
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  // The tile's own width changes (a rotated phone, a resized window) move the line breaks;
  // a rename or a name that appears changes the text without changing the tile's size.
  private readonly resize = new ResizeObserver(() => this.measure());
  private readonly mutate = new MutationObserver(() => this.measure());

  ngOnInit() {
    this.resize.observe(this.host.nativeElement);
    this.mutate.observe(this.host.nativeElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  ngOnDestroy() {
    this.resize.disconnect();
    this.mutate.disconnect();
  }

  toggle() {
    this.expanded.update((open) => !open);
  }

  private measure() {
    const name = this.host.nativeElement.querySelector<HTMLElement>(this.nameSelector);
    const clamped = !!name && this.needsMoreLines(name);
    this.zone.run(() => {
      this.clamped.set(clamped);
      if (!clamped) this.expanded.set(false);
    });
  }

  /**
   * Whether the text is taller than the lines it is allowed. Measured on the element's full
   * height, so it holds while the clamp is lifted. The extra pixel absorbs the rounding of
   * a fractional line height; a missing property or line height gives NaN, which is never
   * exceeded, so an element without the mixin is never offered a toggle.
   */
  private needsMoreLines(name: HTMLElement): boolean {
    const style = getComputedStyle(name);
    const lines = parseInt(style.getPropertyValue('--name-lines'), 10);
    return name.scrollHeight > lines * parseFloat(style.lineHeight) + 1;
  }
}
