import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-collection-select-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './collection-select-bar.component.html',
  styleUrls: ['./collection-select-bar.component.scss'],
})
export class CollectionSelectBarComponent {
  @Input({ required: true }) count!: number;
  @Output() selectAll = new EventEmitter<void>();
  @Output() clear = new EventEmitter<void>();
  @Output() move = new EventEmitter<void>();
  @Output() edit = new EventEmitter<void>();
  @Output() done = new EventEmitter<void>();
}
