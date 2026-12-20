import { PrintingCodePipe, PrintingLabelPipe } from './printing-label.pipe';

describe('PrintingLabelPipe', () => {
  const pipe = new PrintingLabelPipe();

  it('starts with the visible set code, then the set name and the collector number', () => {
    expect(pipe.transform({ setCode: 'm11', setName: 'Magic 2011', collectorNumber: '149' })).toBe(
      'M11, Magic 2011 #149',
    );
  });

  it('says the code once when the set has no name', () => {
    expect(pipe.transform({ setCode: 'pm11', setName: '', collectorNumber: '3' })).toBe('PM11 #3');
  });

  it('leaves the number off when the printing has none', () => {
    expect(pipe.transform({ setCode: 'm11', setName: 'Magic 2011', collectorNumber: '' })).toBe(
      'M11, Magic 2011',
    );
  });

  it('begins with exactly what the thumb shows', () => {
    const p = { setCode: 'dd2', setName: 'Duel Decks: Jace vs. Chandra', collectorNumber: '9' };
    expect(pipe.transform(p).startsWith(new PrintingCodePipe().transform(p))).toBeTrue();
  });
});
