import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { CollectionInsightsComponent } from './collection-insights.component';
import { BreakpointsService } from '../../shared/breakpoints.service';

describe('Split bars in Insights', () => {
  for (const title of ['Finish', 'Rarity']) {
    it('keeps ' + title + ' when its partner collapses and preserves focus on refresh', () => {
      TestBed.configureTestingModule({
        imports: [HttpClientTestingModule],
        providers: [{ provide: BreakpointsService, useValue: { isPhone: () => false } }],
      });
      const fixture = TestBed.createComponent(CollectionInsightsComponent);
      const root: HTMLElement = fixture.nativeElement;
      function render() {
        fixture.componentRef.setInput('copies', 200);
        fixture.componentRef.setInput(
          'summary',
          ['Rarity', 'Finish'].map((t) => {
            const [a, b] = t === 'Rarity' ? ['common', 'rare'] : ['Nonfoil', 'Etched'];
            return {
              title: t,
              points:
                t === title
                  ? [
                      { label: a, value: 199 },
                      { label: b, value: 1 },
                    ]
                  : [{ label: a, value: 200 }],
            };
          }),
        );
        fixture.detectChanges();
      }
      render();
      expect(root.querySelector('h3')?.textContent).toBe(title);
      expect(root.querySelectorAll('.stack').length).toBe(1);
      const last = root.querySelectorAll<HTMLElement>('.stack [role=img]')[1];
      const name = (title === 'Finish' ? 'Etched' : 'Rare') + ', 1, <1%';
      expect(last?.getAttribute('aria-label')).toBe(name);
      last.focus();
      render();
      expect(document.activeElement).toBe(last);
      expect(root.querySelector('[role=tooltip]')?.textContent?.trim()).toBe(name);
    });
  }
});
