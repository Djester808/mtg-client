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
  NgZone,
  Output,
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

/** Whether a word is on two lines. A break after a hyphen or a slash splits none. */
function splitsAWord(label: HTMLElement): boolean {
  const range = document.createRange();
  return Array.from(label.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .some((node) =>
      Array.from(node.textContent!.matchAll(/[^\s\-–—/]+/g)).some((word) => {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        return new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size > 1;
      }),
    );
}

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
  private readonly zone = inject(NgZone);
  private observer?: ResizeObserver;
  private frame = 0;
  /** The window width and text size the name was last judged at. */
  private room = '';
  /** The value and name `tooLong` speaks of: a new list with the same set keeps it. */
  private judged = '';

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

  ngOnChanges(): void {
    const judged = `${this.value} ${this.find()?.name}`;
    if (judged === this.judged) return;
    this.judged = judged;
    this.tooLong.set(false);
    // A new name in a box of the same size tells the observer nothing.
    this.fitSoon();
  }

  ngAfterViewInit(): void {
    this.observer = new ResizeObserver(() => this.fitSoon());
    this.observer.observe(this.label()!);
    this.fitSoon();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    cancelAnimationFrame(this.frame);
  }

  private label(): HTMLElement | null {
    return this.host.nativeElement.querySelector<HTMLElement>('.asm-label');
  }

  private fitSoon(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.fit());
  }

  /** Neither the observer nor the frame runs in Angular's zone, so a verdict enters it. */
  private judge(tooLong: boolean): void {
    if (tooLong !== this.tooLong()) this.zone.run(() => this.tooLong.set(tooLong));
  }

  private fit(): void {
    const label = this.label();
    if (!label) return;
    const style = getComputedStyle(label);
    // Another width or text size gives the name another try.
    const room = `${window.innerWidth} ${style.getPropertyValue('--text-scale')}`;
    if (room !== this.room) {
      this.room = room;
      if (this.tooLong()) {
        this.judge(false);
        this.fitSoon();
        return;
      }
    }
    if (!this.value || this.short) return;
    const lines = Math.round(label.offsetHeight / parseFloat(style.lineHeight));
    if (lines > 3 || splitsAWord(label)) this.judge(true);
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
