import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { makeCard } from '../../testing/test-factories';
import { CommanderChartsComponent } from './commander-charts.component';

describe('Commander charts — Compleat branding', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CommanderChartsComponent, HttpClientTestingModule, RouterTestingModule],
    });
  });

  it('renders finite coordinates for one history point and a zero-weight average', () => {
    const c = TestBed.createComponent(CommanderChartsComponent).componentInstance;
    c.history = [{ month: '2026-10', deckCount: 2 }];
    expect(c.historyAreaPath).not.toContain('NaN');
    expect(c.historyLinePath).not.toContain('NaN');
    c.cards = [
      { card: makeCard(), deckCount: 0, totalDecks: 0, inclusionPercent: 0, isGameChanger: false },
    ];
    expect(c.avgManaValue()).toBe(0);
  });
  it('switches all three charts and uses the same purple in the ring and legend', () => {
    const fixture = TestBed.createComponent(CommanderChartsComponent);
    fixture.componentRef.setInput('cards', [
      {
        card: makeCard(),
        deckCount: 1,
        totalDecks: 1,
        inclusionPercent: 100,
        isGameChanger: false,
      },
    ]);
    fixture.componentInstance.historyLoading = false;
    fixture.componentInstance.history = [{ month: '2026-10', deckCount: 2 }];
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.typeDistData = [
      { name: 'Creature', value: 30 },
      { name: 'Land', value: 70 },
    ];
    const groups = fixture.nativeElement.querySelectorAll('app-chart-type-toggle');
    expect(groups.length).toBe(3);
    const expected = [
      ['Mana Curve', 'Vertical bars', 'Horizontal bars'],
      ['Card Types', 'Horizontal bars', 'Ring chart'],
      ['Popularity History', 'Vertical bars', 'Area chart'],
    ];
    expected.forEach(([label, first, second], i) => {
      const group = groups[i].querySelector('[role=radiogroup]');
      expect(group.getAttribute('aria-label')).toBe(label + ' chart type');
      const choices = group.querySelectorAll('[role=radio]');
      expect(Array.from(choices, (button: Element) => button.getAttribute('aria-label'))).toEqual([
        first,
        second,
      ]);
      choices[1].click();
    });
    expect(component.curveMode).toBe('bar-h');
    expect(component.typeMode).toBe('ring');
    expect(component.historyMode).toBe('area');
    fixture.detectChanges();
    expect(component.ringGradient).toContain('#b800e0 0.0% 30.0%');
    const dot: HTMLElement = fixture.nativeElement.querySelector('.ring-dot');
    const ring: HTMLElement = fixture.nativeElement.querySelector('.ring');
    expect(dot.style.background).toBe('rgb(184, 0, 224)');
    expect(ring.style.background).toContain('rgb(184, 0, 224)');
    fixture.destroy();
  });

  it('does not invent a chart when no cards are available', () => {
    const fixture = TestBed.createComponent(CommanderChartsComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.ringGradient).toBe('');
    fixture.destroy();
  });
});
