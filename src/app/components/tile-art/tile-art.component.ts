import {
  ChangeDetectionStrategy,
  Component,
  HostBinding,
  Input,
  ElementRef,
  inject,
  OnDestroy,
  signal,
} from '@angular/core';
import { TileRetryQueue } from './tile-retry-queue';

const waits = [5000, 15000, 45000];

/** The surrounding link or card button already supplies the accessible name.
 * One native image request gives both the artwork and a reliable failure signal. */
@Component({
  selector: 'app-tile-art',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (source of sources; track source) {
      @if (name || !failed() || retrying()) {
        <img
          [attr.loading]="lazy && !retrying() ? 'lazy' : null"
          [src]="request()"
          alt=""
          draggable="false"
          [class.pending]="missing"
          (load)="loaded()"
          (error)="error()"
        />
      }
    }
    @if (missing) {
      @if (name) {
        <span class="message"
          ><b>{{ name }}</b>
          @if (failed()) {
            <span>Picture didn't load</span>
          }
        </span>
      } @else {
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
      object-fit: cover;
      object-position: var(--tile-position, center top);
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
  /** Small thumbnails use the name already beside them. Covers project their own fallback. */
  @Input() name = '';
  @HostBinding('attr.aria-hidden') readonly decorative = true;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly queue = inject(TileRetryQueue);
  protected sources: string[] = [];
  protected readonly request = signal('');
  readonly failed = signal(false);
  protected readonly retrying = signal(false);
  private readonly slow = signal(false);
  private observer?: IntersectionObserver;
  private visible = false;
  private due = false;
  private attempt = 0;
  private timer?: ReturnType<typeof setTimeout>;

  @HostBinding('class.no-cover') get missing(): boolean {
    return !this.sources.length || this.failed() || this.slow();
  }

  /** A changed printing, cover or face gets its own attempt after a failed load. */
  @Input({ required: true }) set src(url: string | null) {
    this.stop();
    this.sources = url?.trim() ? [url] : [];
    this.request.set(this.sources[0] ?? '');
    // A cache hit finishes before the loading label would paint.
    if (this.sources.length && (this.name || this.host.classList.contains('card-face')))
      this.timer = setTimeout(() => this.slow.set(true), 120);
  }

  protected loaded() {
    this.stop();
  }

  protected error() {
    clearTimeout(this.timer);
    this.retrying.set(false);
    this.failed.set(true);
    this.queue.release(this.retry);
    if (!this.observer) {
      const observer = new IntersectionObserver((entries) => {
        if (this.observer !== observer) return;
        this.visible = entries[entries.length - 1].isIntersecting;
        if (!this.visible && !this.retrying()) this.queue.release(this.retry);
        if (this.visible && this.due) this.queue.enqueue(this.retry);
      });
      this.observer = observer;
      observer.observe(this.host);
      window.addEventListener('online', this.ready);
    }
    this.timer = setTimeout(this.ready, waits[this.attempt++] ?? 120000);
  }

  private readonly ready = () => {
    if (this.retrying()) return;
    this.due = true;
    if (this.visible) this.queue.enqueue(this.retry);
  };

  private readonly retry = () => {
    clearTimeout(this.timer);
    this.due = false;
    this.retrying.set(true);
    this.request.set(this.queue.fresh(this.sources[0]));
  };

  private stop() {
    clearTimeout(this.timer);
    window.removeEventListener('online', this.ready);
    this.observer?.disconnect();
    this.observer = undefined;
    this.queue.release(this.retry);
    this.visible = this.due = false;
    this.attempt = 0;
    this.retrying.set(false);
    this.failed.set(false);
    this.slow.set(false);
  }
  ngOnDestroy() {
    this.stop();
  }
}
