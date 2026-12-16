import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  ElementRef,
  Injector,
  ViewChild,
  Output,
  ViewChildren,
  QueryList,
  afterNextRender,
  inject,
  computed,
  input,
  signal,
} from '@angular/core';
import { CardDto, CollectionCardDto } from '../../models/card.models';
import { ManaCostComponent } from '../mana-cost/mana-cost.component';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { binderMatches } from './binder-matches';

@Component({
  selector: 'app-binder-search',
  standalone: true,
  imports: [CommonModule, ManaCostComponent, SetIconComponent],
  templateUrl: './binder-search.component.html',
  styleUrls: ['./binder-search.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BinderSearchComponent {
  private readonly injector = inject(Injector);
  @ViewChild('box', { static: true }) private box!: ElementRef<HTMLInputElement>;
  @ViewChild('menu') set menu(ref: ElementRef<HTMLElement> | undefined) {
    if (ref) this.fit(this.box.nativeElement, ref.nativeElement);
  }
  @ViewChildren('option') private rows!: QueryList<ElementRef<HTMLButtonElement>>;
  private static nextId = 0;
  readonly id = 'binder-matches-' + ++BinderSearchComponent.nextId;
  readonly cards = input.required<CollectionCardDto[]>();
  readonly query = input.required<string>();
  readonly error = input.required<string>();
  @Output() readonly edited = new EventEmitter<string>();
  readonly open = signal(false);
  readonly active = signal(-1);
  readonly matches = computed(() =>
    this.open() && !this.error() ? binderMatches(this.cards(), this.query()) : [],
  );
  readonly highlighted = computed(() => this.matches()[this.active()] ?? null);

  fit(box: HTMLInputElement, menu: HTMLElement): void {
    const { top, bottom } = box.getBoundingClientRect();
    const below = window.innerHeight - bottom;
    const above = below < 144 && top > below;
    menu.classList.toggle('above', above);
    menu.style.setProperty('--space', Math.max(0, (above ? top : below) - 14) + 'px');
  }

  edit(value: string): void {
    this.active.set(-1);
    this.open.set(true);
    this.edited.emit(value);
  }

  close(): void {
    this.open.set(false);
    this.active.set(-1);
  }

  pick(card: CardDto): void {
    this.close();
    this.edited.emit(card.name);
  }

  key(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      this.close();
    } else if (event.key === 'Enter' && this.query().trim() && this.matches().length) {
      event.preventDefault();
      this.pick(this.highlighted() ?? this.matches()[0]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      this.open.set(true);
      const count = this.matches().length;
      if (!count) return;
      event.preventDefault();
      const i = this.active();
      this.active.set(event.key === 'ArrowDown' ? (i + 1) % count : i <= 0 ? count - 1 : i - 1);
      // Reopening after Escape creates the option elements in the next render.
      afterNextRender(
        () => this.rows.get(this.active())?.nativeElement.scrollIntoView({ block: 'nearest' }),
        { injector: this.injector },
      );
    }
  }
}
