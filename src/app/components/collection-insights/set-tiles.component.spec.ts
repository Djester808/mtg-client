import { TestBed } from '@angular/core/testing';
import { CollectionInsightsComponent } from './collection-insights.component';
import { CollectionSetMenuService } from '../../collection/collection-detail/collection-set-menu.service';
import { BreakpointsService } from '../../shared/breakpoints.service';

describe('Set tiles in Insights', () => {
  it('retains focus by code, shows exact counts and switches to named ranked bars', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: CollectionSetMenuService, useValue: { name: () => 'Modern Horizons 3' } },
        { provide: BreakpointsService, useValue: { isPhone: () => false } },
      ],
    });
    const fixture = TestBed.createComponent(CollectionInsightsComponent);
    const root: HTMLElement = fixture.nativeElement;
    function render(tail: number) {
      fixture.componentRef.setInput('copies', 10);
      fixture.componentRef.setInput('summary', [
        {
          title: 'Sets',
          tailLabels: 3,
          points: [
            { label: 'MH3', value: 10 - tail },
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
    render(5);
    expect(root.querySelector('.set-tile')).toBeNull();
    expect(Array.from(root.querySelectorAll('.sc-label'), (e) => e.textContent?.trim())).toEqual([
      'Modern Horizons 3',
      '3 other sets',
    ]);
  });
});
