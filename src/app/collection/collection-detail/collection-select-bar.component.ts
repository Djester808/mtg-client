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

@Component({
  selector: 'app-collection-select-bar',
  standalone: true,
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
    const fit = () => {
      shell.style.setProperty('--selection-height', bar.offsetHeight + 'px');
      shell.scrollTop = shell.scrollHeight;
    };
    const resize = new ResizeObserver(fit);
    resize.observe(bar);
    this.destroy.onDestroy(() => {
      resize.disconnect();
      shell.style.removeProperty('--selection-height');
    });
  }

  @Input({ required: true }) count!: number;
  @Input({ required: true }) total!: number;
  @Output() selectAll = new EventEmitter<void>();
  @Output() clear = new EventEmitter<void>();
  @Output() move = new EventEmitter<void>();
  @Output() edit = new EventEmitter<void>();
  @Output() done = new EventEmitter<void>();
}
