import {
  AfterViewInit,
  ChangeDetectionStrategy,
  OnChanges,
  OnDestroy,
  Component,
  ElementRef,
  EventEmitter,
  HostBinding,
  Input,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { SetSummaryDto } from '../../models/card.models';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { largeText } from '../../shared/large-text';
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
export class SetPickerComponent implements OnChanges, AfterViewInit, OnDestroy {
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
  private readonly phone = inject(BreakpointsService).isPhone;
  private readonly large = largeText();
  private readonly tooLong = signal(false);
  private observer?: ResizeObserver;
  private frame = 0;
  private width = 0;

  /** Build's field stays as wide as its code. */
  @HostBinding('class.code-only') get narrow(): boolean {
    return this.codeOnly;
  }

  get open(): boolean {
    return this.menu.open;
  }

  dismiss(): void {
    this.menu.dismiss();
  }

  private memo?: { sets: SetSummaryDto[]; short: boolean; options: SelectMenuOption[] };
  private static readonly NONE: SelectMenuOption[] = [];

  /** Empty after a failure (the list then holds the reason and Try again), and with no set
   * to offer or to clear, so the list says there are none. */
  get options(): SelectMenuOption[] {
    if (this.failed || (!this.sets.length && !this.value)) return SetPickerComponent.NONE;
    if (this.memo?.sets !== this.sets || this.memo.short !== this.short)
      this.memo = {
        sets: this.sets,
        short: this.short,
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

  /** The button shows the code alone: in Build, for large text on a phone, and for a name
   * that would take more than three lines. The list and the accessible name keep both. */
  private get short(): boolean {
    return this.codeOnly || this.tooLong() || (this.phone() && this.large());
  }

  private option(code: string, name?: string): SelectMenuOption {
    const option = setOption(code, name);
    return this.short ? option : { ...option, buttonLabel: name || option.buttonLabel };
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['value'] || changes['sets']) this.tooLong.set(false);
  }

  ngAfterViewInit(): void {
    const label = this.host.nativeElement.querySelector<HTMLElement>('.asm-label')!;
    this.observer = new ResizeObserver(() => {
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => this.fit(label));
    });
    this.observer.observe(label);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    cancelAnimationFrame(this.frame);
  }

  private fit(label: HTMLElement): void {
    // Another width gives the name another try.
    if (this.width !== window.innerWidth) {
      this.width = window.innerWidth;
      if (this.tooLong()) {
        this.tooLong.set(false);
        return;
      }
    }
    const lines = label.offsetHeight / parseFloat(getComputedStyle(label).lineHeight);
    if (this.value && Math.round(lines) > 3) this.tooLong.set(true);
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
