import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { insightRows, InsightChart } from '../../services/collection-insights.service';
import { ChartGroupDirective, MarkActions } from './chart-actions';
import { InsightTableComponent } from './insight-table.component';

const chart = (counts: number[]): InsightChart => ({
  title: 'Mana curve',
  points: counts.map((value, i) => ({ label: String(i), value })),
});

@Component({
  standalone: true,
  imports: [ChartGroupDirective, InsightTableComponent],
  template: `<app-insight-table [appChart]="section()" [actions]="actions" [rows]="rows()" />`,
})
class HostComponent {
  readonly section = signal(chart([0, 2, 0, 4]));
  actions!: MarkActions;
  rows = () => insightRows(this.section(), undefined, undefined);
}

describe('chart marks with no count', () => {
  function setup(skipEmpty: boolean) {
    const fixture = TestBed.createComponent(HostComponent);
    // The third mana value is chosen though nothing has it.
    fixture.componentInstance.actions = {
      chosen: (_, p) => p.label === '2',
      choose: () => {},
      lookup: () => {},
      skipEmpty,
    };
    fixture.detectChanges();
    document.body.append(fixture.nativeElement);
    const marks = () =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('tbody span[aria-label]'));
    const read = (name: string) => marks().map((m) => m.getAttribute(name));
    const press = (key: string) =>
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key }));
    return { fixture, marks, read, press };
  }

  it('is no button and no stop where asked, unless it is the chosen one', () => {
    const { read } = setup(true);
    expect(read('role')).toEqual(['img', 'button', 'button', 'button']);
    expect(read('tabindex')).toEqual([null, '0', '-1', '-1']);
    expect(read('aria-pressed')).toEqual([null, 'false', 'true', 'false']);
  });

  it('stays a button everywhere else', () => {
    const { read } = setup(false);
    expect(read('role')).toEqual(['button', 'button', 'button', 'button']);
    expect(read('tabindex')).toEqual(['0', '-1', '-1', '-1']);
  });

  it('is passed over by the arrow keys', () => {
    const { marks, press } = setup(true);
    marks()[1].focus();
    press('ArrowLeft');
    expect(document.activeElement).toBe(marks()[3]);
    press('ArrowRight');
    expect(document.activeElement).toBe(marks()[1]);
  });

  it('does not move the tab stop when the counts are redrawn', () => {
    const { fixture, marks, read } = setup(true);
    marks()[3].focus();
    fixture.componentInstance.section.set(chart([0, 3, 0, 5]));
    fixture.detectChanges();
    expect(read('tabindex')).toEqual([null, '-1', '-1', '0']);
  });
});
