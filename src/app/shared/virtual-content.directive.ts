import {
  AfterViewInit,
  Directive,
  EmbeddedViewRef,
  Injectable,
  NgZone,
  OnDestroy,
  TemplateRef,
  ViewContainerRef,
} from '@angular/core';
type Slot = (entry: IntersectionObserverEntry) => void;
/**
 * One IntersectionObserver per scroll box, shared by every slot in it. With one observer per
 * slot, a fling delivered one callback, and so one change-detection pass, per card that crossed
 * the margin (MtgEngine#552). A shared observer hands them all over in one callback.
 */
@Injectable({ providedIn: 'root' })
export class SlotObservers {
  private byRoot = new Map<
    Element | null,
    { observer: IntersectionObserver; slots: Map<Element, Slot> }
  >();
  constructor(private zone: NgZone) {}
  /** Reports each crossing of `root`'s 500 px margin to `slot`; returns the unobserve. */
  observe(target: Element, root: Element | null, slot: Slot): () => void {
    let shared = this.byRoot.get(root);
    if (!shared) {
      const slots = new Map<Element, Slot>();
      const observer = new IntersectionObserver(
        (entries) => this.zone.run(() => entries.forEach((e) => slots.get(e.target)?.(e))),
        // A margin on the viewport does not reach past a scroll box's clip, so a card one row
        // under the grid's edge was released and redrawn a frame late (MtgEngine#535). Measure
        // against the scroll box itself.
        { root, rootMargin: '500px 0px' },
      );
      shared = { observer, slots };
      this.byRoot.set(root, shared);
    }
    const { observer, slots } = shared;
    slots.set(target, slot);
    observer.observe(target);
    return () => {
      observer.unobserve(target);
      slots.delete(target);
      if (slots.size === 0) {
        observer.disconnect();
        this.byRoot.delete(root);
      }
    };
  }
}
/** Retains a measured slot while releasing offscreen card controls and images. */
@Directive({ selector: '[appVirtualContent]', standalone: true })
export class VirtualContentDirective implements AfterViewInit, OnDestroy {
  private view: EmbeddedViewRef<unknown> | null = null;
  private unobserve?: () => void;
  private resize?: ResizeObserver;
  private height = 0;
  private width = 0;
  private host: HTMLElement | null = null;
  constructor(
    private template: TemplateRef<unknown>,
    private container: ViewContainerRef,
    private observers: SlotObservers,
  ) {
    this.show();
  }
  ngAfterViewInit(): void {
    this.host = this.container.element.nativeElement.parentElement;
    if (!this.host || typeof IntersectionObserver === 'undefined') return;
    this.unobserve = this.observers.observe(this.host, scrollBox(this.host), (entry) => {
      if (entry.isIntersecting) {
        this.host!.style.minHeight = '';
        this.show();
        // mutation-gate equivalent `true`: a released slot only reports leaving again after it came back, and re-measuring its reserved box changes nothing
      } else if (this.view) {
        // The entry carries the slot's bounds, so a burst of releases forces no layout.
        this.height = entry.boundingClientRect.height;
        this.width = entry.boundingClientRect.width;
        this.host!.style.minHeight = this.height + 'px';
        this.container.clear();
        this.view = null;
      }
    });
    this.resize = new ResizeObserver(() => {
      if (!this.view && this.host && this.width > 0) {
        const width = this.host.getBoundingClientRect().width;
        this.host.style.minHeight = (this.height * width) / this.width + 'px';
      }
    });
    this.resize.observe(this.host);
  }
  private show(): void {
    if (!this.view) {
      this.view = this.container.createEmbeddedView(this.template);
      this.view.detectChanges();
    }
  }
  ngOnDestroy(): void {
    this.unobserve?.();
    this.resize?.disconnect();
  }
}
/** The nearest ancestor that scrolls vertically, or null for the viewport. */
function scrollBox(el: HTMLElement): HTMLElement | null {
  for (let box = el.parentElement; box; box = box.parentElement)
    if (/auto|scroll/.test(getComputedStyle(box).overflowY)) return box;
  return null;
}
