import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
} from '@angular/core';

/**
 * The one Build control (MtgEngine#446). Build swaps a page's surfaces: card search takes the
 * board and the list shrinks to a side list. The deck's toolbar and both pages' side-list
 * headers render this same toggle, so the mode has one name, one look and one state:
 * `aria-pressed` is on while Build is, and pressing it again leaves.
 *
 * The page owns where focus goes when Build closes, because the control that opened it is
 * the page's (the deck's toolbar toggle, the collection's View trigger); `focus()` lets it
 * land on this one.
 */
@Component({
  selector: 'app-build-toggle',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #button
      type="button"
      class="build-toggle"
      [attr.aria-pressed]="active"
      [title]="active ? 'Leave Build' : 'Build: card search beside the list'"
      (click)="toggled.emit()"
    >
      <i
        class="bi"
        [class.bi-layout-sidebar-reverse]="!active"
        [class.bi-x-lg]="active"
        aria-hidden="true"
      ></i>
      Build
    </button>
  `,
  styleUrls: ['./build-toggle.component.scss'],
})
export class BuildToggleComponent {
  /** Whether the page is in Build now. */
  @Input() active = false;
  /** Pressed: the page enters Build when it is off and leaves it when it is on. */
  @Output() toggled = new EventEmitter<void>();

  @ViewChild('button', { static: true }) private button!: ElementRef<HTMLButtonElement>;

  /** Moves focus here; false when the toggle cannot take it (folded away in a closed menu). */
  focus(): boolean {
    const button = this.button.nativeElement;
    button.focus({ preventScroll: true });
    return document.activeElement === button;
  }
}
