import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideAnimations } from '@angular/platform-browser/animations';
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

// Columns that are together wider than the chart, each already as narrow as its text, are drawn as
// horizontal bars: nothing is cut and nothing scrolls sideways (MtgEngine#731).
describe('StatsChartComponent columns that do not fit (MtgEngine#731)', () => {
  let fixture: ComponentFixture<StatsChartComponent>;
  let el: HTMLElement;

  beforeEach(() => {
    // As the app runs: the animations renderer takes old columns out after the check, not in it.
    TestBed.configureTestingModule({ providers: [provideAnimations()] });
    fixture = TestBed.createComponent(StatsChartComponent);
    el = document.body.appendChild(fixture.nativeElement as HTMLElement);
    el.style.width = '200px';
    fixture.componentRef.setInput('type', 'vbar');
  });

  afterEach(() => {
    fixture.destroy();
    el.remove();
  });

  /** Two frames: the resize is reported in one and answered in the next. */
  const resized = async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
  };

  /** `n` columns of a four-digit count: about 30 px each at 100% text. */
  const draw = async (n: number, value = 1234) => {
    fixture.componentRef.setInput(
      'data',
      Array.from({ length: n }, (_, i) => ({ label: `Type ${i}`, value })),
    );
    fixture.detectChanges();
    await resized();
  };
  const drawn = () =>
    `${el.querySelectorAll('.sc-vbar-col').length} columns, ${el.querySelectorAll('.sc-bar-row').length} rows`;

  it('replaces crowded columns with whole icon labels and stacks counts only while needed', async () => {
    await draw(12);
    expect(drawn()).toBe('0 columns, 12 rows');
    el.style.width = '254px';
    el.style.fontFamily = 'DejaVu Sans';
    fixture.componentRef.setInput('type', 'icons');
    fixture.componentRef.setInput('insights', true);
    fixture.componentRef.setInput('data', [
      { label: 'Enchantment', value: 12345 },
      { label: 'Land', value: 2 },
    ]);
    fixture.detectChanges();
    await resized();
    const [first, second] = Array.from(el.querySelectorAll<HTMLElement>('.type-tile'));
    const name = first.querySelector('span')!;
    const count = first.querySelector('strong')!;
    for (const width of [254, 440, 254]) {
      el.style.width = width + 'px';
      await resized();
      expect(first.offsetTop).toBe(second.offsetTop);
      const range = document.createRange();
      range.selectNodeContents(name);
      expect(range.getClientRects().length).toBe(1);
      const box = name.getBoundingClientRect();
      const number = count.getBoundingClientRect();
      if (width === 254) {
        expect(number.top).toBeGreaterThanOrEqual(box.bottom);
        expect(number.left).toBe(box.left);
      } else expect(number.top).toBe(box.top);
    }
    el.style.width = '309px';
    el.style.fontFamily = 'Arial';
    await resized();
    el.style.setProperty('--text-scale', '2');
    await resized();
    expect(first.scrollWidth).toBe(first.clientWidth);
    expect(second.offsetTop).toBeGreaterThan(first.offsetTop);
    // One column has room for the count beside the name again.
    expect(count.getBoundingClientRect().top).toBe(name.getBoundingClientRect().top);
    // Not when that pair is wider than the grid: then the count stays under the name.
    el.style.width = '200px';
    await resized();
    expect(count.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      name.getBoundingClientRect().bottom,
    );
    expect(first.scrollWidth).toBe(first.clientWidth);
  });

  it('draws columns that fit and horizontal bars for those that do not', async () => {
    await draw(3);
    expect(drawn()).toBe('3 columns, 0 rows');
    await draw(12);
    expect(drawn()).toBe('0 columns, 12 rows');
  });

  it('measures the new columns alone when the entries change', async () => {
    await draw(4);
    // Four more labels: the four old columns and these four together would not fit.
    fixture.componentRef.setInput(
      'data',
      ['W', 'U', 'B', 'R'].map((label) => ({ label, value: 1234 })),
    );
    fixture.detectChanges();
    await resized();
    expect(drawn()).toBe('4 columns, 0 rows');
  });

  it('turns to rows when the counts outgrow their columns, and back when they shrink', async () => {
    await draw(7, 1);
    expect(drawn()).toBe('7 columns, 0 rows');
    await draw(7);
    expect(drawn()).toBe('0 columns, 7 rows');
    await draw(7, 1);
    expect(drawn()).toBe('7 columns, 0 rows');
  });

  it('follows the chart as it narrows and widens', async () => {
    el.style.width = '600px';
    await draw(12);
    expect(drawn()).toBe('12 columns, 0 rows');
    el.style.width = '500px';
    await resized();
    expect(drawn()).toBe('12 columns, 0 rows');
    el.style.width = '200px';
    await resized();
    expect(drawn()).toBe('0 columns, 12 rows');
    el.style.width = '600px';
    await resized();
    expect(drawn()).toBe('12 columns, 0 rows');
  });

  it('goes back to columns at the very width they need', async () => {
    const drawing = draw(12);
    // Still columns until the next frame, so what they need can be read.
    const needed = el.querySelector('.sc-vbars')!.scrollWidth;
    await drawing;
    expect(drawn()).toBe('0 columns, 12 rows');
    el.style.width = `${needed}px`;
    await resized();
    expect(drawn()).toBe('12 columns, 0 rows');
  });

  it('follows the text size, which changes what the columns need', async () => {
    await draw(4);
    expect(drawn()).toBe('4 columns, 0 rows');
    // The page body's text at 200%, as the reader's setting draws it.
    el.style.setProperty('--text-scale', '2');
    el.style.fontSize = '30px';
    await resized();
    expect(drawn()).toBe('0 columns, 4 rows');
    el.style.setProperty('--text-scale', '1');
    el.style.fontSize = '15px';
    await resized();
    expect(drawn()).toBe('4 columns, 0 rows');
  });

  it('keeps its rows when the parent hands in the same entries again', async () => {
    await draw(12);
    const row = el.querySelector('.sc-bar-row');
    await draw(12);
    expect(el.querySelector('.sc-bar-row')).toBe(row);
  });

  it('draws the pie that is chosen in place of columns that did not fit', async () => {
    await draw(12);
    fixture.componentRef.setInput('type', 'pie');
    fixture.detectChanges();
    expect(drawn()).toBe('0 columns, 0 rows');
    expect(el.querySelector('app-pie-chart')).not.toBeNull();
  });

  it('draws nothing more once it is destroyed', async () => {
    el.style.width = '600px';
    await draw(12);
    const redraw = spyOn(window, 'getComputedStyle').and.callThrough();
    el.style.width = '200px';
    // The resize is reported and its frame booked, then the chart goes.
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    // New entries book it once more, so there are two bookings to drop.
    void draw(5);
    fixture.destroy();
    redraw.calls.reset();
    await resized();
    expect(redraw).not.toHaveBeenCalled();
  });

  it('draws no bar for a count of zero', async () => {
    await draw(2, 0);
    expect(el.querySelectorAll('.sc-vbar-track').length).toBe(2);
    expect(el.querySelectorAll('.sc-vbar-fill').length).toBe(0);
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
  const textSizes = (type: 'bar' | 'vbar' | 'pie', data: ChartEntry[]) => {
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

      it("draws the pie's labels and shares at the floor", () => {
        expect(textSizes('pie', DATA)).toEqual([
          'pc-total: ' + (scale === 1 ? 24 : 26) + 'px',
          `pc-label: ${px}`,
          `pc-count: ${px}`,
          `pc-pct: ${px}`,
          `pc-label: ${px}`,
          `pc-count: ${px}`,
          `pc-pct: ${px}`,
        ]);
      });

      it('draws "No data" at the floor', () => {
        expect(textSizes('vbar', [])).toEqual([`sc-empty: ${px}`]);
      });
    });
});

describe('Insights chart marks', () => {
  function bars(data: ChartEntry[]) {
    const fixture = TestBed.createComponent(StatsChartComponent);
    fixture.componentRef.setInput('type', 'bar');
    fixture.componentRef.setInput('insights', true);
    fixture.componentRef.setInput('data', data);
    fixture.detectChanges();
    return fixture;
  }

  it('scales sub-dollar bars to the largest amount', () => {
    const fixture = bars([
      { label: 'A', value: 0.25, amount: '$0.25' },
      { label: 'B', value: 0.5, amount: '$0.50' },
    ]);
    const el = fixture.nativeElement as HTMLElement;
    expect(
      Array.from(el.querySelectorAll<HTMLElement>('.sc-fill'), (fill) => fill.style.width),
    ).toEqual(['50%', '100%']);
  });

  it('keeps a finite zero width and omits the fill for zero money', () => {
    const fixture = bars([{ label: 'A', value: 0, amount: '$0.00' }]);
    expect(fixture.componentInstance.barPct(0)).toBe(0);
    expect(fixture.nativeElement.querySelector('.sc-bar-row')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.sc-fill')).toBeNull();
  });

  it('keeps a minimum scale of one for counts', () => {
    const fixture = bars([{ label: 'A', value: 0.5 }]);
    expect(fixture.nativeElement.querySelector('.sc-fill').style.width).toBe('50%');
  });

  it('moves the focused row and its tooltip with the key when labels match', () => {
    const a = { label: 'Same', key: 'a', value: 1 };
    const b = { label: 'Same', key: 'b', value: 3 };
    const fixture = bars([a, b]);
    const el = fixture.nativeElement as HTMLElement;
    const rows = () => el.querySelectorAll<HTMLElement>('.sc-bar-row');
    const [first, second] = Array.from(rows());
    second.focus();
    fixture.detectChanges();
    expect(second.querySelector('[role=tooltip]')?.textContent).toBe('Same, 3, 75%');
    expect(first.querySelector('[role=tooltip]')).toBeNull();
    fixture.componentRef.setInput('data', [{ ...b }, { ...a }]);
    fixture.detectChanges();
    expect(rows()[0]).toBe(second);
    expect(document.activeElement).toBe(second);
    expect(rows()[1]).toBe(first);
    first.focus();
    fixture.detectChanges();
    expect(first.querySelector('[role=tooltip]')?.textContent).toBe('Same, 1, 25%');
    expect(second.querySelector('[role=tooltip]')).toBeNull();
  });

  it('keeps full counts, prices and zeros beside insight bars', () => {
    const fixture = TestBed.createComponent(StatsChartComponent);
    fixture.componentRef.setInput('insights', true);
    fixture.componentRef.setInput('data', [
      { label: 'Creature', value: 12345 },
      { label: 'Card', value: 1234.56, amount: '$1,234.56' },
      { label: 'Artifact', value: 0 },
    ]);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(Array.from(el.querySelectorAll('.sc-val'), (e) => e.textContent)).toEqual([
      '12,345',
      '$1,234.56',
      '0',
    ]);
  });

  it('shows the full count on focus while shortening the column and keeping month labels upright', () => {
    const fixture = TestBed.createComponent(StatsChartComponent);
    fixture.componentRef.setInput('type', 'vbar');
    fixture.componentRef.setInput('insights', true);
    fixture.componentRef.setInput('data', [
      { label: 'Dec', value: 12001 },
      { label: 'Jan', value: 0 },
    ]);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.sc-vbars--sideways')).toBeNull();
    expect(el.querySelector('.sc-vbar-val')?.textContent?.trim()).toBe('12K');
    const col = el.querySelector<HTMLElement>('.sc-vbar-col')!;
    expect(col.getAttribute('aria-label')).toBe('Dec, 12,001, 100%');
    col.focus();
    fixture.detectChanges();
    expect(el.querySelector('[role=tooltip]')?.textContent?.trim()).toBe('Dec, 12,001, 100%');
    expect(el.querySelector('.sc-vbar-col:last-child')?.getAttribute('aria-label')).toBe(
      'Jan, 0, 0%',
    );
  });
});
