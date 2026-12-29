import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Input,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
} from '@angular/core';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';

@Component({
  selector: 'app-collection-select-bar',
  standalone: true,
  imports: [NeedsConnectionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './collection-select-bar.component.html',
  styleUrls: ['./collection-select-bar.component.scss'],
})
export class CollectionSelectBarComponent implements AfterViewInit {
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly destroy = inject(DestroyRef);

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
  /** Why Move to… and Edit… are off while the list is read again, or ''. */
  @Input() set hold(value: 'loading' | 'failed' | '') {
    // A button going off drops focus, and a window closing cannot give it back to one.
    if (value && !this.off) setTimeout(() => this.keepFocus());
    this.off = value;
  }
  get hold(): 'loading' | 'failed' | '' {
    return this.off;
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
