import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Input,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RetryHold } from '../../components/load-error/retry-hold';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';

@Component({
  selector: 'app-collection-select-bar',
  standalone: true,
  imports: [DecimalPipe, NeedsConnectionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './collection-select-bar.component.html',
  styleUrls: ['./collection-select-bar.component.scss'],
})
export class CollectionSelectBarComponent implements AfterViewInit {
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly destroy = inject(DestroyRef);

  constructor() {
    this.destroy.onDestroy(() => {
      clearTimeout(this.waiting);
      this.wait.stop();
    });
  }

  ngAfterViewInit(): void {
    // At large text sizes the header can fill the shell. Show the grid above the dock.
    const bar = this.host.nativeElement;
    const shell = bar.parentElement!;
    // The page's undo banner is fixed to the viewport, so the dock's height goes on the root
    // too: the banner stands above Done instead of covering it or the back link (MtgEngine#441).
    const root = document.documentElement;
    const fit = () => {
      shell.style.setProperty('--selection-height', bar.offsetHeight + 'px');
      root.style.setProperty('--selection-dock', bar.offsetHeight + 'px');
      shell.scrollTop = shell.scrollHeight;
    };
    const resize = new ResizeObserver(fit);
    resize.observe(bar);
    this.destroy.onDestroy(() => {
      resize.disconnect();
      shell.style.removeProperty('--selection-height');
      root.style.removeProperty('--selection-dock');
    });
  }

  @Input({ required: true }) count!: number;
  @Input({ required: true }) total!: number;
  private off: 'loading' | 'failed' | '' = '';
  /** The buttons have been off long enough to say the list is loading. */
  private waited = false;
  private waiting?: ReturnType<typeof setTimeout>;
  private readonly changes = inject(ChangeDetectorRef);
  /** Why Move to… and Edit… are off while the list is read again, or ''. */
  @Input() set hold(value: 'loading' | 'failed' | '') {
    if (value && !this.off) {
      // A button going off drops focus, and a window closing cannot give it back to one.
      setTimeout(() => this.keepFocus());
      this.startWait();
    }
    if (!value) {
      clearTimeout(this.waiting);
      this.waited = false;
    }
    this.off = value;
  }
  get hold(): 'loading' | 'failed' | '' {
    return this.off;
  }
  /** Changes with each request for the list: the wait for the line starts again from it. */
  @Input() set request(_: number) {
    if (this.off === 'loading' && !this.waited) this.startWait();
  }
  /** Most lists answer sooner: a line shown for them only made the bar jump. */
  private startWait(): void {
    clearTimeout(this.waiting);
    this.waiting = setTimeout(() => {
      this.waited = true;
      this.changes.markForCheck();
    }, 600);
  }
  /** The tooltip of a button that is off for the list, or ''. */
  get offTitle(): string {
    if (this.off === 'failed') return 'Off: the list did not load';
    return this.off ? 'Off until the list loads' : '';
  }
  /** What the line says: a failure at once, loading only once it has lasted. */
  get line(): 'loading' | 'failed' | '' {
    return this.off === 'failed' || this.waited ? this.off : '';
  }
  /** Why the read failed, when the server gave a reason, or ''. */
  reason = '';
  /** Holds Try again for the wait the reason names, as the other Retry buttons do. */
  readonly wait = new RetryHold();
  @Input() set failed(value: boolean | string) {
    this.reason = typeof value === 'string' ? value : '';
    this.wait.start(this.reason);
  }
  @Output() retry = new EventEmitter<void>();

  tryAgain(): void {
    // Try again leaves while the list is read, so focus moves on first.
    this.doneButton()?.focus();
    this.retry.emit();
  }

  private keepFocus(): void {
    const active = document.activeElement;
    if (!active || active === document.body || active.matches('.select-bar button:disabled'))
      this.doneButton()?.focus();
  }

  private doneButton(): HTMLButtonElement | null {
    return this.host.nativeElement.querySelector('.select-done');
  }

  @Output() selectAll = new EventEmitter<void>();
  @Output() clear = new EventEmitter<void>();
  @Output() move = new EventEmitter<void>();
  @Output() edit = new EventEmitter<void>();
  @Output() done = new EventEmitter<void>();
}
