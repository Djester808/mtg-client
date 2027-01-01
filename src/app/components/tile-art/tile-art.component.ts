import {
  Attribute,
  booleanAttribute,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Input,
  Output,
  EventEmitter,
  ElementRef,
  HostBinding,
  inject,
  NgZone,
  OnDestroy,
  signal,
  ViewChild,
} from '@angular/core';
import { TileRetryQueue } from './tile-retry-queue';
import { coverArt } from '../../utils/cover-art';

/** The surrounding link or card button already supplies the accessible name.
 * One native image request gives both the artwork and a reliable failure signal. */
@Component({
  selector: 'app-tile-art',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (attempt of attempts; track attempt) {
      @if (name || !failed() || retrying()) {
        <!-- A retry is a new image for the same address, so the picture server's cache serves it. -->
        <img
          #img
          [class]="imageClass"
          [attr.loading]="lazy && !attempt ? 'lazy' : null"
          [src]="url"
          alt=""
          draggable="false"
          [class.pending]="missing"
        />
      }
    }
    @if (missing) {
      @if (name) {
        <span class="message" [class.waiting]="!failed()"
          ><b>{{ name }}</b>
          @if (failed()) {
            <span>Picture didn't load</span>
          }
        </span>
      }
      @if (framed) {
        <i class="bi bi-image" aria-hidden="true"></i>
      } @else if (!name) {
        <ng-content />
      }
    }
  `,
  styles: `
    :host {
      display: block;
      overflow: hidden;
      pointer-events: none;
    }

    /* The host reserves the old picture's box. Neither scan nor fallback can size it. */
    :host([framed]) {
      position: relative;
      container-type: inline-size;
    }
    /* It fills its slot unless the slot's own styles size it (:where adds no weight). */
    :host(:where([framed])) {
      width: 100%;
      height: 100%;
    }
    /* A slot that marks itself grows with large text instead of cutting the words. */
    /* An aspect ratio gives way to taller content only where the box does not clip it. */
    :host([framed].grows.no-cover) {
      height: auto;
      overflow: visible;
    }
    :host([framed].grows) .message {
      position: static;
    }
    :host([framed]) img {
      object-position: var(--tile-position, center);
    }
    :host([framed]) img:not(.pending),
    :host([framed]) .message,
    :host([framed]) i {
      position: absolute;
      inset: 0;
    }
    :host([framed]) .message {
      align-content: start;
    }
    :host([framed]) i {
      display: grid;
      place-items: center;
      color: var(--text-secondary);
    }
    /* Reserve a normal scan's intrinsic ratio even before a lazy request starts. */
    :host([framed].scan) {
      height: auto;
      aspect-ratio: 488 / 680;
      --tile-fit: fill;
    }
    /* A fixed face can become a thumbnail as the grid or zoom changes.
       Keep the name clear of a quantity badge and give it the space before the note. */
    :host([framed]) .message + i {
      display: none;
    }
    :host([framed].fixed-face) .message {
      font-size: clamp(12px, 9cqw, calc(12px * var(--text-scale, 1)));
      padding: var(--tile-name-top, 8px) 8px 8px;
    }
    /* A face with room takes the reader's text size; the cap above is for thumbnails. */
    @container (width >= 150px) {
      :host([framed].fixed-face) .message {
        font-size: calc(12px * var(--text-scale, 1));
      }
    }
    /* The narrowest of those faces: full size up to 160% text, held there past it, with the
       sides drawn in so "Krallenhorde" stays one word. No extra 10% on a large-text name,
       which wraps a two-faced one past the bottom. */
    @container (150px <= width < 160px) {
      :host([framed].fixed-face) .message {
        font-size: min(calc(12px * var(--text-scale, 1)), 12.8cqw);
        padding-inline: 4px;
      }
      :host-context([data-large-text]).fixed-face .message b {
        font-size: inherit;
      }
    }
    @container (width < 150px) {
      :host(.fixed-face) .message span {
        display: none;
      }
    }
    /* At large text the note can take the last lines of a two-faced
       name, so only a full-size face keeps it. */
    @container (width < 240px) {
      :host-context([data-large-text]).fixed-face .message span {
        display: none;
      }
    }
    @container (width < 90px) {
      :host([framed].fixed-face) .message {
        display: none;
      }
      :host([framed].fixed-face) .message + i {
        display: grid;
      }
    }
    /* A printing may sit on the same surface as its placeholder. */
    :host([framed].no-cover) {
      outline: 1px solid var(--border-subtle);
      outline-offset: -1px;
    }
    :host([framed].no-cover),
    :host(.no-cover.card-face) {
      background: var(--bg-raised);
    }
    .message {
      width: 100%;
      display: grid;
      gap: 4px;
      padding: 10px;
      font-size: calc(12px * var(--text-scale, 1));
      color: var(--text-secondary);
      font-weight: 400;
      line-height: 1.35;
      overflow-wrap: anywhere;
      text-align: left;
    }
    b {
      color: var(--text-primary);
      font-size: 1.1em;
    }
    /* The slot prints the name itself; the box says only that the picture failed. */
    :host(.captioned) b {
      display: none;
    }
    /* With the name outside the box, a waiting picture has nothing else to show. */
    :host(.captioned) .message.waiting + i {
      display: grid;
    }
    @container (width < 90px) {
      :host([framed]) .message span {
        display: none;
      }
    }
    /* Out of the flow where it stands: the host is not always a positioned box. */
    img.pending {
      visibility: hidden;
      position: absolute;
      width: 1px;
      height: 1px;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: var(--tile-fit, cover);
      object-position: var(--tile-position, center top);
    }
    /* Deck backgrounds crop at 108% from the top, unlike the centred tile faces. */
    :host(.scan-crop) img:not(.pending) {
      width: 108%;
      height: 108%;
      max-width: none;
      object-position: center top;
      left: -4%;
    }
    /* Match the card-art-crop treatment on both faces. */
    :host(.card-face) img:not(.pending) {
      width: 108%;
      max-width: none;
      height: 108%;
      margin-left: -4%;
      position: relative;
      top: -4%;
      object-position: center;
    }
  `,
})
export class TileArtComponent implements OnDestroy {
  @Input() lazy = false;
  /** Keep the native scan identifiable to the magnifier and other image consumers. */
  @Input() imageClass = '';
  /** A magnifier must close when the scan under it disappears. */
  @Output() readonly loadFailed = new EventEmitter<void>();
  /** Fixed slots supply their own dimensions and use the shared missing-art icon. */
  @Input({ transform: booleanAttribute }) framed = false;
  /** The styles above select on the attribute, which a bound input would not leave behind. */
  @HostBinding('attr.framed') get framedAttr(): '' | null {
    return this.framed ? '' : null;
  }
  /** Small thumbnails use the name already beside them. Covers project their own fallback. */
  @Input() name = '';
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly queue = inject(TileRetryQueue);
  private readonly zone = inject(NgZone);
  private readonly view = inject(ChangeDetectorRef);
  protected url = '';
  /** One entry per attempt: its number keys the image, so each attempt draws a new one. */
  protected attempts: number[] = [];
  readonly failed = signal(false);
  protected readonly retrying = signal(false);
  private readonly slow = signal(false);
  private image?: HTMLImageElement;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(@Attribute('cover') private readonly cover: string | null) {
    this.host.setAttribute('aria-hidden', 'true');
  }

  get missing(): boolean {
    return !this.url || this.failed() || this.slow();
  }

  /** A changed printing, cover or face gets its own attempt after a failed load. */
  @Input({ required: true }) set src(url: string | null | undefined) {
    this.stop();
    if (this.cover !== null) url = coverArt(url);
    this.url = url?.trim() ? url : '';
    this.attempts = this.url ? [0] : [];
    this.failed.set(false);
    this.paint();
    // A cache hit finishes before the loading label would paint.
    if (this.url && (this.framed || this.name || this.host.classList.contains('card-face')))
      this.zone.runOutsideAngular(() => {
        this.timer = setTimeout(() => {
          this.slow.set(true);
          this.redraw();
        }, 120);
      });
  }

  /** Listened to outside Angular: a picture that loads in time changes nothing on the page. */
  @ViewChild('img') private set img(ref: ElementRef<HTMLImageElement> | undefined) {
    const image = ref?.nativeElement;
    this.image = image;
    if (!image) return;
    this.zone.runOutsideAngular(() => {
      image.addEventListener('load', () => image === this.image && this.loaded());
      image.addEventListener('error', () => image === this.image && this.error());
    });
  }

  private loaded() {
    const changed = this.failed() || this.slow();
    const failed = this.failed();
    this.queue.loaded(this.host);
    this.stop();
    if (!changed) return;
    if (failed) this.announce(false);
    else this.redraw();
  }

  private error() {
    clearTimeout(this.timer);
    this.retrying.set(false);
    if (!this.failed()) this.announce(true);
    else this.redraw();
    this.queue.failed(this.host, this.retry);
  }

  private readonly retry = () => {
    this.retrying.set(true);
    this.attempts = [this.attempts[0] + 1];
    this.redraw();
  };

  /** The hosts read `failed`, so only a change of it is told to the whole app. */
  private announce(failed: boolean) {
    this.zone.run(() => {
      this.failed.set(failed);
      if (failed) this.loadFailed.emit();
      this.paint();
      this.view.markForCheck();
    });
  }

  private redraw() {
    this.paint();
    this.view.detectChanges();
  }

  private paint() {
    this.host.classList.toggle('no-cover', this.missing);
  }

  private stop() {
    clearTimeout(this.timer);
    this.queue.forget(this.host);
    this.retrying.set(false);
    this.slow.set(false);
  }

  ngOnDestroy() {
    this.image = undefined;
    this.stop();
  }
}
