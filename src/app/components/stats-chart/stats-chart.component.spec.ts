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

  // "7+" at 200% text is wider than a column of a chart that narrow (MtgEngine#731). The host's
  // text is the page body's at 200% (15 px doubled), as the reader's setting draws it.
  const at200 = () => {
    const host: HTMLElement = fixture.nativeElement;
    host.style.setProperty('--text-scale', '2');
    host.style.fontSize = '30px';
  };

  it('turns a narrow chart of short text labels at 200% text', () => {
    at200();
    draw(['0', '7+']);
    expect(labels()).toEqual([
      { mode: 'sideways-lr', cut: false },
      { mode: 'sideways-lr', cut: false },
    ]);
  });

  it('keeps a narrow chart with a mana symbol upright at 200% text', () => {
    at200();
    draw([{ label: 'G', manaSymbol: 'g' }, '7+']);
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

// Every word and count the chart draws is at least the app's type floor (`--type-min`, 12 px),
// on the reader's text size (MtgEngine#731): labels and counts were 9 to 11 px.
describe('StatsChartComponent type floor (MtgEngine#731)', () => {
  let host: HTMLElement;

  beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'));
    host.style.width = '300px';
  });

  afterEach(() => host.remove());

  /** The font size of every element that draws text of its own, by its class. */
  const textSizes = (type: 'bar' | 'vbar', data: ChartEntry[]) => {
    const fixture = TestBed.createComponent(StatsChartComponent);
    host.appendChild(fixture.nativeElement);
    fixture.componentRef.setInput('type', type);
    fixture.componentRef.setInput('data', data);
    fixture.detectChanges();
    const all = Array.from(fixture.nativeElement.querySelectorAll('*') as NodeListOf<HTMLElement>);
    return all
      .filter((el) =>
        Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim()),
      )
      .map(
        (el) =>
          `${el.className.split(' ')[0] || el.parentElement!.className}: ${getComputedStyle(el).fontSize}`,
      );
  };

  const DATA: ChartEntry[] = [
    { label: 'Creatures', value: 31 },
    { label: '7+', value: 4 },
  ];

  for (const scale of [1, 2])
    describe(`at ${scale * 100}% text`, () => {
      beforeEach(() => host.style.setProperty('--text-scale', String(scale)));
      const px = `${12 * scale}px`;

      it('draws horizontal-bar labels and counts at the floor', () => {
        expect(textSizes('bar', DATA)).toEqual([
          `sc-label: ${px}`,
          `sc-val: ${px}`,
          `sc-label: ${px}`,
          `sc-val: ${px}`,
        ]);
      });

      it('draws vertical-bar counts and labels at the floor', () => {
        expect(textSizes('vbar', DATA)).toEqual([
          `sc-vbar-val: ${px}`,
          `sc-vbar-label: ${px}`,
          `sc-vbar-val: ${px}`,
          `sc-vbar-label: ${px}`,
        ]);
      });

      it('draws "No data" at the floor', () => {
        expect(textSizes('vbar', [])).toEqual([`sc-empty: ${px}`]);
      });
    });
});
