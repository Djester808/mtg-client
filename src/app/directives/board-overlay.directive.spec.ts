import { ApplicationRef, Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BreakpointsService } from '../shared/breakpoints.service';
import { BoardOverlayDirective } from './board-overlay.directive';

@Component({
  standalone: true,
  imports: [BoardOverlayDirective],
  template: `<div
    [appBoardOverlay]="on"
    (obscured)="obscured = obscured + 1"
    style="position:relative;width:800px;overflow:hidden"
    [style.height.px]="height"
  >
    <div
      class="groups-area"
      [attr.inert]="inert ? '' : null"
      style="position:relative;height:100%;overflow:auto;display:flex;flex-wrap:wrap;align-content:flex-start"
    >
      <div class="board-row" style="width:200px" [style.height.px]="row"></div>
      <app-card-grid-filters
        style="display:block;height:30px"
        [style.width]="beside ? '300px' : '100%'"
      ></app-card-grid-filters>
      @if (free) {
        <div class="groups-list is-free" style="width:800px;height:100px;overflow:auto">
          <div style="width:2000px;height:1px"></div>
        </div>
      } @else {
        <div style="position:relative;flex-shrink:0;width:2000px;height:1500px">
          <div class="card-tile" tabindex="0" style="position:absolute;left:100px;width:50px">
            a
          </div>
          <div
            class="card-tile"
            tabindex="0"
            style="position:absolute;width:50px"
            [style.left.px]="far"
          >
            b
          </div>
        </div>
      }
    </div>
    @if (panel) {
      <aside
        class="is-open"
        [class.is-wide]="wide"
        style="position:absolute;right:0"
        [style.width.px]="panel"
      ></aside>
    }
  </div>`,
})
class HostComponent {
  on = true;
  panel = 300;
  height = 600;
  row = 40;
  inert = false;
  free = false;
  beside = false;
  wide = false;
  far = 700;
  obscured = 0;
}

describe('BoardOverlayDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
  const phone = signal(false);
  const frames = () =>
    new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
    fixture.nativeElement.querySelector(selector) as T;
  const host = () => fixture.nativeElement.firstElementChild as HTMLElement;
  const board = () => el('.groups-area');
  const style = (name: string) => host().style.getPropertyValue(name);

  async function draw(change: Partial<HostComponent> = {}) {
    Object.assign(fixture.componentInstance, change);
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
    await frames();
  }

  beforeEach(() => {
    phone.set(false);
    TestBed.configureTestingModule({
      providers: [{ provide: BreakpointsService, useValue: { isNavCollapsed: phone } }],
    });
    fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
  });

  afterEach(() => {
    document.documentElement.classList.remove('reduce-motion');
    fixture.destroy();
    fixture.nativeElement.remove();
  });

  it('keeps the widest reserve while a panel stays open and gives it back on close', async () => {
    await draw({ panel: 500 });
    await draw({ panel: 300 });
    expect([style('--board-cover'), style('--board-reserve')]).toEqual(['300px', '500px']);
    await draw({ on: false, panel: 0 });
    expect([style('--board-cover'), style('--board-reserve')]).toEqual(['', '']);
    await draw({ on: true, panel: 300 });
    expect(style('--board-reserve')).toBe('300px');
  });

  // MtgEngine#1159: the board keeps the narrow drawer's scroll room under the wide one.
  it('reserves only the narrow width while the drawer is wide', async () => {
    await draw({ panel: 360 });
    await draw({ panel: 700, wide: true });
    expect([style('--board-cover'), style('--board-reserve')]).toEqual(['700px', '360px']);
    await draw({ panel: 360, wide: false });
    expect([style('--board-cover'), style('--board-reserve')]).toEqual(['360px', '360px']);
  });

  // A press focuses the tile's button: a board that moved here would move it from under the
  // pointer, and the press would be lost.
  it('does not move the board for a pointer press beside the wide drawer', async () => {
    await draw({ panel: 680, wide: true });
    // What a pointer's focus looks like: no focus ring.
    el('.card-tile').focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    expect([board().scrollLeft, fixture.componentInstance.obscured]).toEqual([0, 0]);
  });

  // The same press beside the narrow drawer, on a tile the drawer partly covers.
  it('does not move the board for a pointer press beside the narrow drawer', async () => {
    await draw({ panel: 300 });
    el('.card-tile:last-child').focus({
      preventScroll: true,
      focusVisible: false,
    } as FocusOptions);
    expect(board().scrollLeft).toBe(0);
  });

  it('says when a focused card cannot be panned out from under the wide drawer', async () => {
    await draw({ panel: 600, wide: true, far: 1900 });
    el('.card-tile:last-child').focus({ preventScroll: true });
    expect(fixture.componentInstance.obscured).toBe(1);
  });

  it('says nothing for a card it can pan into view, or under a narrow drawer', async () => {
    await draw({ panel: 600, wide: true });
    el('.card-tile:last-child').focus({ preventScroll: true });
    await draw({ wide: false, far: 1900 });
    el('.card-tile').focus({ preventScroll: true });
    el('.card-tile:last-child').focus({ preventScroll: true });
    expect(fixture.componentInstance.obscured).toBe(0);
  });

  it('names the board while it is a tab stop, and only then', async () => {
    await draw();
    const named = () => ['tabindex', 'role', 'aria-label'].map((a) => board().getAttribute(a));
    expect(named()).toEqual(['0', 'region', 'Cards']);
    await draw({ on: false, panel: 0 });
    expect(named()).toEqual([null, null, null]);
  });

  it('pans a focused card out from under the panel', async () => {
    await draw();
    el('.card-tile:last-child').focus({ preventScroll: true });
    // The card ends at 750; the panel begins at 500, with 4 px to spare.
    expect(board().scrollLeft).toBe(254);
  });

  it('pans back to a focused card left of the board', async () => {
    await draw();
    board().scrollLeft = 500;
    el('.card-tile').focus({ preventScroll: true });
    expect(board().scrollLeft).toBe(96);
  });

  it('leaves an inert board and a phone alone', async () => {
    await draw({ inert: true });
    expect(host().classList).not.toContain('board-covered');
    expect(board().hasAttribute('tabindex')).toBeFalse();
    await draw({ inert: false, panel: 0 });
    phone.set(true);
    await draw({ panel: 300 });
    expect(style('--board-cover')).toBe('');
  });

  it('clears after 700 ms when no scrollend comes', async () => {
    await draw();
    board().scrollLeft = 400;
    // Let that scroll's own scrollend pass before the panel closes.
    await new Promise((done) => setTimeout(done, 50));
    const scrollTo = spyOn(board(), 'scrollTo');
    await draw({ on: false, panel: 0 });
    expect(scrollTo.calls.allArgs() as unknown).toEqual([[{ left: 0, behavior: 'smooth' }]]);
    expect(host().classList).toContain('board-covered');
    await new Promise((done) => setTimeout(done, 750));
    expect(host().classList).not.toContain('board-covered');
  });

  it('clears at once with reduced motion', async () => {
    await draw();
    board().scrollLeft = 400;
    const scrollTo = spyOn(board(), 'scrollTo');
    document.documentElement.classList.add('reduce-motion');
    await draw({ on: false, panel: 0 });
    expect(scrollTo).not.toHaveBeenCalled();
    expect(host().classList).not.toContain('board-covered');
  });

  it('keeps a free board where its own columns still reach', async () => {
    await draw({ free: true });
    const free = el('.groups-list.is-free');
    free.scrollLeft = 900;
    const scrollTo = spyOn(free, 'scrollTo');
    await draw({ on: false, panel: 0 });
    // 2000 of columns in 800: 1200 is theirs, less the 300 the panel had reserved.
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('destroyed, leaves no mark on the board', async () => {
    await draw();
    const scroller = board();
    const box = host();
    fixture.destroy();
    expect(scroller.hasAttribute('tabindex')).toBeFalse();
    expect(scroller.hasAttribute('role')).toBeFalse();
    expect(box.style.getPropertyValue('--board-cover')).toBe('');
  });

  it('starts the filters after the board row only when they share a line', async () => {
    await draw();
    expect(style('--filter-left')).toBe('0px');
    await draw({ on: false, panel: 0 });
    await draw({ on: true, panel: 300, beside: true });
    expect(style('--filter-left')).toBe('200px');
  });

  it('measures rows that scrolled away where they stand at the top', async () => {
    await draw({ panel: 0 });
    board().scrollTop = 500;
    await draw({ panel: 300 });
    expect(style('--overlay-top')).toBe('70px');
  });

  it('starts over the rows rather than be shorter than 320 px', async () => {
    await draw({ row: 400 });
    expect(style('--overlay-top')).toBe('280px');
  });
});
