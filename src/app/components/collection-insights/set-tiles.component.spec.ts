import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { CollectionInsightsComponent } from './collection-insights.component';
import { CollectionSetMenuService } from '../../collection/collection-detail/collection-set-menu.service';
import { BreakpointsService } from '../../shared/breakpoints.service';

describe('Set tiles in Insights', () => {
  it('combines only the smallest name with the server tail and restores it after refresh', async () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{ provide: BreakpointsService, useValue: { isPhone: () => false } }],
    });
    const fixture = TestBed.createComponent(CollectionInsightsComponent);
    const root: HTMLElement = fixture.nativeElement;
    const render = async (last: string) => {
      fixture.componentRef.setInput('summary', [
        {
          title: 'Sets',
          tailLabels: 140,
          points: ['AAA', 'BBB', 'CCC', 'DDD', last, 'Other'].map((label, i) => ({
            label,
            value: [30, 25, 20, 12, 8, 5][i],
          })),
        },
      ]);
      for (let i = 0; i < 5; i++) {
        fixture.detectChanges();
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      return root.querySelector('.layout:not([inert]) .tail')?.getAttribute('aria-label');
    };
    const long = 'E'.repeat(200);
    expect(await render(long)).toBe(`141 other sets, 13, 13% (${long} and 140 more sets)`);
    expect(await render('EEE')).toBe('140 other sets, 5, 5%');
  });
  it('switches to bars when only the second name overflows and restores the map', async () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{ provide: BreakpointsService, useValue: { isPhone: () => false } }],
    });
    const fixture = TestBed.createComponent(CollectionInsightsComponent);
    const root: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('summary', [
      {
        title: 'Sets',
        points: [
          { label: 'ABC', value: 6 },
          { label: 'DEF', value: 4 },
        ],
      },
    ]);
    fixture.detectChanges();
    const title = root.querySelector<HTMLElement>('.set-tile:nth-child(2) strong')!;
    const settle = async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      fixture.detectChanges();
    };
    title.style.width = '3000px';
    await settle();
    expect(root.querySelectorAll('.sc-label').length).toBe(2);
    const trigger = root.querySelector<HTMLButtonElement>('app-view-menu button')!;
    expect(trigger.ariaLabel).toBe('Sets view, Bars');
    trigger.click();
    fixture.detectChanges();
    const tiles = document.querySelector<HTMLButtonElement>('[role=menuitemradio]')!;
    expect(tiles.disabled).toBeTrue();
    expect(tiles.textContent).toContain('Too little room');
    title.style.width = '';
    await settle();
    expect(root.querySelector('.measuring')).toBeNull();
    expect(trigger.ariaLabel).toBe('Sets view, Tiles');
    expect(tiles.disabled).toBeFalse();
    tiles.focus();
    title.style.width = '3000px';
    await settle();
    expect(document.activeElement).toBe(tiles.nextElementSibling);
    expect(tiles.disabled).toBeTrue();
    (tiles.nextElementSibling as HTMLButtonElement).click();
    fixture.detectChanges();
    title.style.width = '';
    await settle();
    expect(trigger.ariaLabel).toBe('Sets view, Bars');
    trigger.click();
    fixture.detectChanges();
    expect(document.querySelector<HTMLButtonElement>('[role=menuitemradio]')!.disabled).toBeFalse();
    localStorage.removeItem('pref.guest.display');
  });
  it('retains focus by code, shows exact counts and switches to named ranked bars', () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: CollectionSetMenuService, useValue: { name: () => 'Modern Horizons 3' } },
        { provide: BreakpointsService, useValue: { isPhone: () => false } },
      ],
    });
    const fixture = TestBed.createComponent(CollectionInsightsComponent);
    const root: HTMLElement = fixture.nativeElement;
    function render(tail: number, copies = 10) {
      fixture.componentRef.setInput('copies', copies);
      fixture.componentRef.setInput('summary', [
        {
          title: 'Sets',
          tailLabels: 3,
          points: [
            { label: 'MH3', value: copies - tail },
            { label: 'Other', value: tail },
          ],
        },
      ]);
      fixture.detectChanges();
    }
    render(4);
    const first = root.querySelector<HTMLElement>('.set-tile')!;
    expect(first?.getAttribute('aria-label')).toBe('Modern Horizons 3, 6, 60%');
    expect(first.querySelector('small')?.textContent?.trim()).toBe('6 cards');
    expect(root.querySelector('.tail small')?.textContent?.trim()).toBe('4');
    first.focus();
    render(3);
    expect(document.activeElement).toBe(first);
    expect(root.querySelector('[role=tooltip]')?.textContent?.trim()).toBe(
      'Modern Horizons 3, 7, 70%',
    );
    render(499, 500);
    expect(root.querySelector('.set-tile')).toBeNull();
    expect(Array.from(root.querySelectorAll('.sc-label'), (e) => e.textContent?.trim())).toEqual([
      'Modern Horizons 3',
      '3 other sets',
    ]);
    const rows = root.querySelectorAll('.sc-bar-row');
    expect(rows[0].getAttribute('aria-label')).toBe('Modern Horizons 3, 1, <1%');
    expect(rows[1].getAttribute('aria-label')).toBe('3 other sets, 499, >99%');
    const fills = Array.from(
      rows,
      (row) => getComputedStyle(row.querySelector('.sc-fill')!).backgroundColor,
    );
    expect(fills).toEqual(['rgb(160, 90, 180)', 'rgb(125, 125, 136)']);
  });
});
