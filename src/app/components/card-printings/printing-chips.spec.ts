import { PrintingDto } from '../../models/card.models';
import { chipsPerRow, clampStart, MAX_PER_PAGE, printingLabel } from './printing-chips';

describe('printing chips', () => {
  describe('chipsPerRow', () => {
    // 94 px chips, 8 px apart: three take exactly 298 px.
    it('fits a chip that lands exactly on the row edge, and not one more pixel', () => {
      expect(chipsPerRow(298, 94, 8)).toBe(3);
      expect(chipsPerRow(297, 94, 8)).toBe(2);
    });

    it('never shows more than a page, however wide the row', () => {
      expect(MAX_PER_PAGE).toBe(5);
      expect(chipsPerRow(2000, 94, 8)).toBe(5);
    });

    it('always shows one, even on a row narrower than a chip', () => {
      expect(chipsPerRow(60, 94, 8)).toBe(1);
    });

    it('counts the gap only between chips', () => {
      expect(chipsPerRow(200, 100, 0)).toBe(2);
      expect(chipsPerRow(200, 96, 8)).toBe(2);
      expect(chipsPerRow(199, 96, 8)).toBe(1);
    });

    it('shows a full page until a chip has been measured', () => {
      expect(chipsPerRow(292, 0, 8)).toBe(5);
      expect(chipsPerRow(292, NaN, 8)).toBe(5);
      // Before layout the row and the gap read 0 too: still a full page, never NaN.
      expect(chipsPerRow(0, 0, 0)).toBe(5);
    });
  });

  describe('clampStart', () => {
    it('keeps a start that already shows a full page', () => {
      expect(clampStart(2, 5, 12)).toBe(2);
      expect(clampStart(7, 5, 12)).toBe(7);
    });

    it('pulls a start back so the last page ends on the last printing', () => {
      expect(clampStart(10, 5, 12)).toBe(7);
      expect(clampStart(8, 5, 12)).toBe(7);
    });

    it('starts at the first printing when they all fit, or for a negative start', () => {
      expect(clampStart(3, 5, 4)).toBe(0);
      expect(clampStart(-3, 5, 12)).toBe(0);
    });
  });

  describe('printingLabel', () => {
    const p = (overrides: Partial<PrintingDto>) =>
      ({ setCode: 'lea', setName: 'Limited Edition Alpha', ...overrides }) as PrintingDto;

    it('opens with the code and number the chip shows, then the set, then ownership', () => {
      expect(printingLabel(p({ collectorNumber: '161' }), true)).toBe(
        'LEA #161, Limited Edition Alpha, owned',
      );
    });

    it('leaves out a missing number and an unowned printing', () => {
      expect(printingLabel(p({ collectorNumber: null }), false)).toBe('LEA, Limited Edition Alpha');
    });
  });
});
