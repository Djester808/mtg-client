import { signal } from '@angular/core';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionInsightsComponent } from './collection-insights.component';
import { CollectionInsight } from '../../services/collection-insights.service';
import { UiPreferencesService } from '../../services/ui-preferences.service';

// The binder's Insights panel (MtgEngine#427, #435), laid out by the real stylesheet in a
// real browser. Only the value-history request is faked.
describe('CollectionInsightsComponent', () => {
  let fixture: ComponentFixture<CollectionInsightsComponent>;
  let http: HttpTestingController;

  const el = (): HTMLElement => fixture.nativeElement;
  const titles = () =>
    Array.from(el().querySelectorAll('article h3'), (h) => h.textContent!.trim());
  const phone = signal(false);
  const chart = (title: string, labels = ['A', 'B']): CollectionInsight => ({
    title,
    points: labels.map((label) => ({ label, value: 2 })),
  });
  function render(summary: CollectionInsight[] | null, copies = 4) {
    fixture.componentRef.setInput('summary', summary);
    fixture.componentRef.setInput('copies', copies);
    fixture.detectChanges();
  }
  beforeEach(() => {
    phone.set(false);
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [CollectionInsightsComponent],
      providers: [
        { provide: BreakpointsService, useValue: { isPhone: phone } },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const preferences = TestBed.inject(UiPreferencesService);
    preferences.state.set({ ...preferences.state(), hideCollectionValue: false });
    fixture = TestBed.createComponent(CollectionInsightsComponent);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  it('uses only the server summary and renders a single empty state', () => {
    fixture.componentRef.setInput('collectionId', 'id');
    for (const summary of [null, [], [{}], [chart('Mana curve', [])]]) {
      render(summary, 0);
      expect(titles()).toEqual([]);
      expect(el().querySelectorAll('[role=status]').length).toBe(1);
      expect(el().querySelector('.summary')?.textContent?.trim()).toBe(
        'Insights appear once cards are added.',
      );
    }
  });

  it('says a populated binder has no summary, and still charts its value over time', () => {
    fixture.componentRef.setInput('collectionId', 'id');
    render([chart('Mana curve', [])], 5);
    http.expectOne((r) => r.url.includes('value-history')).flush([]);
    expect(el().querySelector('.summary[role=status]')?.textContent?.trim()).toBe(
      'No collection insights available.',
    );
    expect(titles()).toEqual(['Value over time']);
  });

  it('labels the donut total and emphasizes the shared answers', () => {
    render(
      [
        { ...chart('Color identity', ['B', 'G']), buckets: chart('Colors', ['B', 'G']).points },
        chart('Types', ['Creature']),
        chart('Rarity', ['rare']),
      ],
      4,
    );
    expect(el().querySelector('.pc-wrap')?.textContent).toMatch(/4\s*cards/);
    render([chart('Types', ['Creature']), chart('Rarity', ['rare'])], 2);
    expect(el().querySelector('.summary strong')?.textContent).toBe('rare creatures');
  });

  it('shows a signed full-width gain for a single penny', () => {
    render([{ title: 'Movers since added', max: 1, points: [{ label: 'Island', value: 0.01 }] }]);
    expect(el().querySelector('.insight-label strong')?.textContent?.trim()).toBe('+$0.01');
    expect(el().querySelector<HTMLElement>('.insight-track > div')?.style.width).toBe('100%');
  });

  it('keeps the identity symbols and set icons on older servers and omits missing lands', () => {
    render([
      chart('Colors', ['B', 'W']),
      chart('Color identity', ['GB', 'Colorless']),
      chart('Sets', ['HOB', 'Other']),
      chart('Mana curve', ['0', '3']),
    ]);
    expect(titles()).toEqual(['Colors', 'Mana curve', 'Sets']);
    expect(el().querySelectorAll('.ms-b, .ms-g, .ms-c').length).toBe(3);
    expect(el().querySelector('.sc-label')?.textContent?.trim()).toBe('Black, Green');
    expect(el().querySelectorAll('app-set-icon').length).toBe(1);
    expect(el().textContent).not.toContain('includes');
  });

  it('folds five charts on phones, remembers expansion and keeps the focused mark on refresh', () => {
    phone.set(true);
    const data = [
      chart('Types'),
      chart('Rarity'),
      chart('Finish'),
      chart('Most valuable'),
      chart('Movers since added'),
      chart('Sets'),
      chart('Acquisitions', ['2001-01', '2001-02']),
      { ...chart('Mana curve', ['0', '1']), lands: 2 },
      { ...chart('Color identity', ['G', 'B']), buckets: chart('Colors', ['G', 'B']).points },
    ];
    render(data);
    expect(titles()).toEqual(['Colors', 'Mana curve', 'Most valuable']);
    const toggle = el().querySelector<HTMLButtonElement>('button')!;
    expect(toggle.textContent).toContain('Show all charts (5 more)');
    toggle.click();
    fixture.detectChanges();
    expect(titles()).toEqual([
      'Movers since added',
      'Colors',
      'Mana curve',
      'Types',
      'Sets',
      'Rarity and finish',
      'Most valuable',
      'Cards added',
    ]);
    expect(el().textContent).toContain('0 includes 2 lands');
    expect(el().textContent).toContain('No cards added in the last 12 months.');
    const mark = el().querySelector<HTMLElement>('.pc-legend-row')!;
    mark.focus();
    render(structuredClone(data));
    expect(document.activeElement).toBe(mark);
    fixture.destroy();
    fixture = TestBed.createComponent(CollectionInsightsComponent);
    render(data);
    expect(titles().length).toBe(8);
  });

  it('never leaks amounts or names from money sections when hidden, even without a money flag', () => {
    const prefs = TestBed.inject(UiPreferencesService);
    prefs.state.set({ ...prefs.state(), hideCollectionValue: true });
    render([chart('Most valuable', ['Secret']), chart('Movers since added', ['Secret'])], 2);
    expect(el().textContent).not.toContain('Secret');
    expect(el().textContent).not.toContain('$');
    expect(titles()).toEqual(['Movers since added', 'Most valuable']);
  });
});
