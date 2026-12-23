import { TestBed } from '@angular/core/testing';
import { MoversListComponent } from './movers-list.component';

describe('MoversListComponent', () => {
  // Supply zero directly because the rankings normally discard unchanged prices.
  for (const [name, values, centre, starts, widths] of [
    ['mixed changes', [4, -2], true, [50, 25], [50, 25]],
    ['gains', [4, 2], false, [0, 0], [100, 50]],
    ['losses', [-2, -4], false, [0, 0], [50, 100]],
    ['a gain and zero', [4, 0], false, [0, 0], [100, 0]],
    ['zero and a loss', [0, -4], false, [0, 0], [0, 100]],
  ] as const) {
    it('positions each bar and the zero line for ' + name, () => {
      const fixture = TestBed.createComponent(MoversListComponent);
      fixture.componentRef.setInput('section', {
        title: 'Movers since added',
        max: 4,
        points: values.map((value) => ({ label: String(value), value })),
      });
      fixture.detectChanges();

      const root: HTMLElement = fixture.nativeElement;
      const tracks = root.querySelectorAll('.insight-track');
      expect(tracks.length).toBe(values.length);
      tracks.forEach((track, i) => {
        const { left, width } = track.getBoundingClientRect();
        expect(width).toBeGreaterThan(0);
        const line = track.querySelector('.centre');
        if (centre) {
          const rect = line!.getBoundingClientRect();
          expect(rect.width).toBeGreaterThan(0);
          expect(rect.height).toBeGreaterThan(0);
          expect(rect.left).toBeCloseTo(left + width / 2, 1);
        } else {
          expect(line).toBeNull();
        }
        const bar = track.querySelector('.fill')!.getBoundingClientRect();
        expect(bar.left).toBeCloseTo(left + (width * starts[i]) / 100, 1);
        expect(bar.width).toBeCloseTo((width * widths[i]) / 100, 1);
      });
    });
  }
});
