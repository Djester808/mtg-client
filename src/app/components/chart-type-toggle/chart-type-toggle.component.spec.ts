import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChartType, ChartTypeToggleComponent } from './chart-type-toggle.component';

@Component({
  standalone: true,
  imports: [ChartTypeToggleComponent],
  template: `
    <app-chart-type-toggle label="Card Types" [chart]="chart" (chartChange)="chart = $event" />
  `,
})
class HostComponent {
  chart: ChartType = 'bar';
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

  it('is a group named for its section', () => {
    const group: HTMLElement = fixture.nativeElement.querySelector('[role="group"]');
    expect(group.getAttribute('aria-label')).toBe('Card Types chart type');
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

  it('draws horizontal bars until told otherwise', () => {
    const bare = TestBed.createComponent(ChartTypeToggleComponent);
    bare.componentRef.setInput('label', 'Mana Curve');
    bare.detectChanges();
    const pressed = bare.nativeElement.querySelectorAll('button[aria-pressed="true"]');
    expect(pressed.length).toBe(1);
    expect(pressed[0].getAttribute('aria-label')).toBe('Horizontal bars');
  });

  it('presses only the chart drawn now', () => {
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    host.chart = 'pie';
    fixture.detectChanges();
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'true',
    ]);
  });

  it('reports the chart a press picks and moves the pressed state to it', () => {
    buttons()[1].click();
    fixture.detectChanges();
    expect(host.chart).toBe('vbar');
    expect(buttons()[1].getAttribute('aria-pressed')).toBe('true');
    expect(buttons()[0].getAttribute('aria-pressed')).toBe('false');
  });

  it('slides the accent thumb under the chart drawn now', () => {
    const thumb: HTMLElement = fixture.nativeElement.querySelector('.ctl-seg-thumb');
    thumb.style.transition = 'none';
    const charts: ChartType[] = ['bar', 'vbar', 'pie'];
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
    const frame = getComputedStyle(fixture.nativeElement.querySelector('[role="group"]'));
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
