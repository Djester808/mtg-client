import {
  AfterViewInit,
  Component,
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

  ngAfterViewInit(): void {
    // At large text sizes the header can fill the shell. Show the grid above the dock.
    const shell = this.host.nativeElement.parentElement;
    if (shell) shell.scrollTop = shell.scrollHeight;
  }

  @Input({ required: true }) count!: number;
  @Input({ required: true }) total!: number;
  @Output() selectAll = new EventEmitter<void>();
  @Output() clear = new EventEmitter<void>();
  @Output() move = new EventEmitter<void>();
  @Output() edit = new EventEmitter<void>();
  @Output() done = new EventEmitter<void>();
}
