import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { SetSummaryDto } from '../../models/card.models';
import { setOption } from '../collection-filters/filter-rows';
import { LoadErrorComponent } from '../load-error/load-error.component';
import { SelectMenuComponent, SelectMenuOption } from '../select-menu/select-menu.component';

/**
 * The set picker of the card searches: the shared dropdown, with each set's symbol and card
 * count, and its one-tap clear. Home and Add cards draw the same one (MtgEngine#890).
 */
@Component({
  selector: 'app-set-picker',
  standalone: true,
  imports: [SelectMenuComponent, LoadErrorComponent],
  templateUrl: './set-picker.component.html',
  styleUrls: ['./set-picker.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetPickerComponent {
  @Input() sets: SetSummaryDto[] = [];
  /** The chosen set's code, in any case. */
  @Input() value: string | null = null;
  @Input() loading = false;
  @Input() failed: { message: string } | null = null;
  /** Build shows the code alone: its chips leave no room for a name. */
  @Input() codeOnly = false;
  /** Offers a clear button beside the dropdown while a set is chosen. */
  @Input() clearable = false;

  @Output() valueChange = new EventEmitter<string | null>();
  @Output() retry = new EventEmitter<void>();

  @ViewChild(SelectMenuComponent) private menu!: SelectMenuComponent;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  get open(): boolean {
    return this.menu.open;
  }

  dismiss(): void {
    this.menu.dismiss();
  }

  private memo?: { sets: SetSummaryDto[]; codeOnly: boolean; options: SelectMenuOption[] };
  private static readonly NONE: SelectMenuOption[] = [];

  /** Empty after a failure (the list then holds the reason and Try again), and with no set
   * to offer or to clear, so the list says there are none. */
  get options(): SelectMenuOption[] {
    if (this.failed || (!this.sets.length && !this.value)) return SetPickerComponent.NONE;
    if (this.memo?.sets !== this.sets || this.memo.codeOnly !== this.codeOnly)
      this.memo = {
        sets: this.sets,
        codeOnly: this.codeOnly,
        options: [
          { value: '', label: 'All sets' },
          ...this.sets.map((s) => ({
            ...this.option(s.code, s.name),
            detail: s.cardCount.toLocaleString('en-US'),
          })),
        ],
      };
    return this.memo.options;
  }

  private find(): SetSummaryDto | undefined {
    const code = this.value?.toLowerCase();
    return this.sets.find((s) => s.code.toLowerCase() === code);
  }

  /** The value as the list spells it, so the chosen row is marked. */
  get listValue(): string {
    return this.value ? (this.find()?.code ?? this.value) : '';
  }

  /** The closed button's words, also while the list is loading or does not hold the set. */
  get chosen(): SelectMenuOption {
    return this.value
      ? this.option(this.listValue, this.find()?.name)
      : { value: '', label: 'All sets' };
  }

  private option(code: string, name?: string): SelectMenuOption {
    const option = setOption(code, name);
    return this.codeOnly ? option : { ...option, buttonLabel: option.label };
  }

  choose(code: string): void {
    this.valueChange.emit(code || null);
  }

  clear(): void {
    this.host.nativeElement.querySelector<HTMLElement>('.asm-btn')?.focus({ preventScroll: true });
    this.valueChange.emit(null);
  }

  listOf(menu: SelectMenuComponent): HTMLElement | null {
    return document.getElementById(menu.id);
  }
}
