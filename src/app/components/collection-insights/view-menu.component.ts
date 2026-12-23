import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  computed,
  viewChild,
  HostListener,
  OnDestroy,
  OnChanges,
  afterNextRender,
  Injector,
  signal,
  ChangeDetectorRef,
} from '@angular/core';
import { MenuKeysDirective } from '../../shared/menu-keys.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { safeAreaBox } from '../../shared/shell-metrics';
import { enterLayer } from '../../shared/layer-motion';
import { placeMenu } from '../../shared/menu-placement';
import { views, View, sections, sectionKey } from '../../services/chart-views';

@Component({
  selector: 'app-view-menu',
  standalone: true,
  imports: [MenuKeysDirective, ToBodyDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="frame">
      <button
        #trigger
        type="button"
        class="trigger"
        aria-haspopup="menu"
        [attr.aria-expanded]="open()"
        [attr.aria-label]="title() + ' view, ' + views[current()].name"
        (click)="toggle()"
      >
        <i aria-hidden="true" class="bi {{ views[current()].icon }}"></i>
        <span>
          @for (option of options(); track option) {
            <span [style.visibility]="option === current() ? 'visible' : 'hidden'">{{
              views[option].name
            }}</span>
          }
        </span>
        <i aria-hidden="true" class="bi bi-chevron-down"></i>
      </button>
    </div>
    @if (open()) {
      <div
        #menu
        appToBody
        appMenuKeys
        class="menu"
        role="menu"
        [attr.aria-label]="title() + ' view'"
        (menuClose)="close()"
      >
        @for (option of options(); track option) {
          <button
            type="button"
            class="item"
            [disabled]="option === 'tiles' && !!reason()"
            role="menuitemradio"
            tabindex="-1"
            [attr.aria-checked]="current() === option"
            (click)="close(); choose.emit(option)"
          >
            <i aria-hidden="true" class="bi {{ views[option].icon }}"></i
            ><span
              >{{ views[option].name }}
              @if (option === 'tiles' && reason()) {
                <small>{{ reason() }}</small>
              }
            </span>
            @if (current() === option) {
              <i aria-hidden="true" class="bi bi-check-lg"></i>
            }
          </button>
        }
      </div>
    }
  `,
  styleUrls: ['./view-menu.component.scss'],
})
export class ViewMenuComponent implements OnChanges, OnDestroy {
  readonly title = input.required<string>();
  readonly reason = input('');
  readonly current = input.required<View>();
  readonly choose = output<View>();
  readonly views = views;
  readonly options = computed<View[]>(() => sections[sectionKey(this.title())].slice(1) as View[]);
  readonly open = signal(false);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');
  private readonly cd = inject(ChangeDetectorRef);
  private readonly injector = inject(Injector);
  ngOnChanges() {
    const menu = this.menu()?.nativeElement;
    if (!menu) return;
    // A resize can disable Tiles while it has keyboard focus.
    if (this.reason() && document.activeElement === menu.firstElementChild)
      menu.querySelectorAll('button')[1].focus({ preventScroll: true });
    afterNextRender(() => this.place(), { injector: this.injector });
  }
  private readonly onScroll = () => this.place();
  ngOnDestroy() {
    this.dismiss();
  }
  private leave?: () => void;
  private dismiss() {
    // Called while the menu is still on the page: the exit motion is drawn from it (#707).
    this.leave?.();
    this.leave = undefined;
    document.removeEventListener('scroll', this.onScroll, true);
    this.open.set(false);
  }
  toggle() {
    if (this.open()) return this.close();
    this.open.set(true);
    this.cd.detectChanges();
    this.place();
    this.leave = enterLayer(this.menu()!.nativeElement, 'menu');
    document.addEventListener('scroll', this.onScroll, true);
  }
  close() {
    this.dismiss();
    this.trigger().nativeElement.focus({ preventScroll: true });
  }
  @HostListener('document:pointerdown', ['$event.target'])
  outside(target: Node) {
    if (
      this.open() &&
      !this.trigger().nativeElement.contains(target) &&
      // mutation-gate equivalent `this.menu().nativeElement`: toggle renders the open menu synchronously before another pointer press.
      !this.menu()?.nativeElement.contains(target)
    )
      this.dismiss();
  }
  @HostListener('window:resize')
  place() {
    const menu = this.menu()?.nativeElement;
    if (!menu) return;
    const rect = this.trigger().nativeElement.getBoundingClientRect();
    const safe = safeAreaBox(document);
    menu.style.maxWidth = safe.right - safe.left - 16 + 'px';
    const at = placeMenu(rect, { width: menu.offsetWidth, height: menu.scrollHeight + 2 }, safe, {
      align: 'end',
    });
    Object.assign(menu.style, {
      left: at.left + 'px',
      top: at.top + 'px',
      maxHeight: at.maxHeight + 'px',
      transformOrigin: at.bottom === null ? 'top right' : 'bottom right',
    });
  }
}
