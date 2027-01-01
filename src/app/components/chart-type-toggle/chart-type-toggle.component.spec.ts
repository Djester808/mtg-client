import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { checkedAt, pressKey, radioGroup, radioStates, radios } from '../../testing/radio-group';
import { ChartTypeToggleComponent } from './chart-type-toggle.component';

type Chart = 'bar' | 'vbar' | 'pie';
const OPTIONS = [
  { type: 'bar', name: 'Horizontal bars', icon: 'bi-bar-chart-fill bar-sideways' },
  { type: 'vbar', name: 'Vertical bars', icon: 'bi-bar-chart-fill' },
  { type: 'pie', name: 'Pie chart', icon: 'bi-pie-chart-fill' },
] as const;

@Component({
  standalone: true,
  imports: [ChartTypeToggleComponent],
  template: `
    <app-chart-type-toggle
      label="Card Types"
      [options]="options"
      [chart]="chart"
      (chartChange)="chart = $event"
    />
  `,
})
class HostComponent {
  readonly options = OPTIONS;
  chart: Chart = 'bar';
}

describe('ChartTypeToggleComponent (MtgEngine#494)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const buttons = (): HTMLButtonElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('button'));

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => fixture.nativeElement.remove());

  const group = (): HTMLElement => radioGroup(fixture.nativeElement, 'Card Types chart type');

  it('positions the thumb using the supplied order and length', () => {
    const toggle = TestBed.createComponent(ChartTypeToggleComponent<Chart>);
    toggle.componentRef.setInput('chart', 'bar');
    toggle.componentRef.setInput('options', OPTIONS.slice(0, 2).reverse());
    toggle.detectChanges();
    const el = toggle.nativeElement.querySelector('[role=radiogroup]');
    expect(el.querySelectorAll('button').length).toBe(2);
    expect(el.style.getPropertyValue('--seg-count')).toBe('2');
    expect(el.style.getPropertyValue('--seg-index')).toBe('1');
  });

  it('is a radio group named for its section, every option a radio in it', () => {
    expect(radios(group())).toEqual(buttons());
  });

  it('names each button by the chart it draws, not by a title alone', () => {
    expect(buttons().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Horizontal bars',
      'Vertical bars',
      'Pie chart',
    ]);
  });

  it('draws a sideways bar glyph, an upright bar glyph and a pie glyph', () => {
    const glyphs = buttons().map((b) => b.querySelector('i')!);
    expect(glyphs.map((g) => g.classList.contains('bi-bar-chart-fill'))).toEqual([
      true,
      true,
      false,
    ]);
    expect(glyphs[2].classList.contains('bi-pie-chart-fill')).toBeTrue();
    expect(glyphs.map((g) => g.classList.contains('bar-sideways'))).toEqual([true, false, false]);
    expect(getComputedStyle(glyphs[0]).transform).not.toBe('none');
    expect(getComputedStyle(glyphs[1]).transform).toBe('none');
  });

  it('checks only the chart drawn now, and only it is a Tab stop', () => {
    expect(radioStates(group())).toEqual(checkedAt(0, 3));
    host.chart = 'pie';
    fixture.detectChanges();
    expect(radioStates(group())).toEqual(checkedAt(2, 3));
  });

  it('reports the chart a click picks and moves the check and the Tab stop to it', () => {
    buttons()[1].click();
    fixture.detectChanges();
    expect(host.chart).toBe('vbar');
    expect(radioStates(group())).toEqual(checkedAt(1, 3));
  });

  it('chooses with the arrow keys, wrapping at both ends', () => {
    buttons()[0].focus();
    pressKey('ArrowLeft');
    fixture.detectChanges();
    expect(host.chart).toBe('pie');
    expect(document.activeElement).toBe(buttons()[2]);
    pressKey('ArrowDown');
    fixture.detectChanges();
    expect(host.chart).toBe('bar');
    expect(radioStates(group())).toEqual(checkedAt(0, 3));
  });

  it('slides the accent thumb under the chart drawn now', () => {
    const thumb: HTMLElement = fixture.nativeElement.querySelector('.ctl-seg-thumb');
    thumb.style.transition = 'none';
    const charts: Chart[] = ['bar', 'vbar', 'pie'];
    charts.forEach((chart, i) => {
      host.chart = chart;
      fixture.detectChanges();
      const under = thumb.getBoundingClientRect();
      const option = buttons()[i].getBoundingClientRect();
      expect(Math.round(under.left)).withContext(chart).toBe(Math.round(option.left));
      expect(Math.round(under.width)).withContext(chart).toBe(Math.round(option.width));
    });
  });

  it('draws the options inside the one segmented frame, not as framed buttons', () => {
    for (const button of buttons()) {
      expect(getComputedStyle(button).borderTopWidth).toBe('0px');
    }
    const frame = getComputedStyle(group());
    expect(frame.borderTopWidth).toBe('1px');
  });

  it('measures --ctl-h square: 36 px with a mouse, 44 px on touch or a phone', () => {
    const ctlH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctl-h'));
    expect([36, 44]).toContain(ctlH);
    for (const button of buttons()) {
      const box = button.getBoundingClientRect();
      expect(box.width).toBe(ctlH);
      expect(box.height).toBe(ctlH);
    }
  });

  it('keeps the shared focus ring', () => {
    const button = buttons()[0];
    button.focus();
    expect(getComputedStyle(button).outlineStyle).toBe('solid');
  });
});
