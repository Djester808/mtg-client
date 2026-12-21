import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChartEntry, StatsChartComponent } from './stats-chart.component';

@Component({
  standalone: true,
  imports: [StatsChartComponent],
  template: `<div style="width: 300px"><app-stats-chart [data]="data" type="vbar" /></div>`,
})
class HostComponent {
  data: ChartEntry[] = [];
}

// Vertical bars draw a word label turned a quarter, so it is read whole under a narrow column,
// and keep a chart of mana symbols and short numbers upright (MtgEngine#686).
describe('StatsChartComponent vertical bar labels (MtgEngine#686)', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
  });

  afterEach(() => fixture.nativeElement.remove());

  const draw = (labels: (string | { label: string; manaSymbol: string })[]) => {
    fixture.componentInstance.data = labels.map((l) =>
      typeof l === 'string' ? { label: l, value: 3 } : { ...l, value: 3 },
    );
    fixture.detectChanges();
  };

  /** How each label is drawn: its writing mode, and whether its text is cut. */
  const labels = () =>
    Array.from(
      fixture.nativeElement.querySelectorAll('.sc-vbar-label') as NodeListOf<HTMLElement>,
    ).map((el) => ({
      mode: getComputedStyle(el).writingMode,
      cut: el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight,
    }));

  it('turns every label of a chart with a word label, read whole', () => {
    draw(['Creatures', 'Enchantments', 'Planeswalkers']);
    expect(labels()).toEqual([
      { mode: 'sideways-lr', cut: false },
      { mode: 'sideways-lr', cut: false },
      { mode: 'sideways-lr', cut: false },
    ]);
  });

  it('turns a chart whose longest label is three characters', () => {
    draw(['7+', 'Elf']);
    expect(labels().map((l) => l.mode)).toEqual(['sideways-lr', 'sideways-lr']);
  });

  it('keeps labels of two characters or fewer upright', () => {
    draw(['0', '1', '7+']);
    expect(labels().map((l) => l.mode)).toEqual([
      'horizontal-tb',
      'horizontal-tb',
      'horizontal-tb',
    ]);
  });

  it('keeps a chart of mana symbols upright, whatever their names', () => {
    draw([
      { label: 'Multi', manaSymbol: 'm' },
      { label: 'G', manaSymbol: 'g' },
    ]);
    expect(labels().map((l) => l.mode)).toEqual(['horizontal-tb', 'horizontal-tb']);
  });

  it('turns the labels upright again when the chart is given short labels', () => {
    draw(['Creatures']);
    draw(['1', '2']);
    expect(labels().map((l) => l.mode)).toEqual(['horizontal-tb', 'horizontal-tb']);
  });

  it('draws "No data" and no bars when given no data', () => {
    const bare = TestBed.createComponent(StatsChartComponent);
    bare.componentRef.setInput('type', 'vbar');
    bare.detectChanges();
    const el: HTMLElement = bare.nativeElement;
    expect(el.querySelectorAll('.sc-vbar-col').length).toBe(0);
    expect(el.querySelector('.sc-empty')?.textContent?.trim()).toBe('No data');
  });

  it('keeps every bar one height whatever its turned label is', () => {
    draw(['Elf', 'Assembly-Worker']);
    const tracks = Array.from(
      fixture.nativeElement.querySelectorAll('.sc-vbar-track') as NodeListOf<HTMLElement>,
    ).map((t) => t.getBoundingClientRect());
    expect(tracks[0].height).toBeGreaterThan(40);
    expect(tracks[1].height).toBe(tracks[0].height);
    expect(tracks[1].bottom).toBe(tracks[0].bottom);
  });
});
