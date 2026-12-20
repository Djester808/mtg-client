import { PrintingLabelPipe } from './printing-label.pipe';

describe('PrintingLabelPipe', () => {
  const pipe = new PrintingLabelPipe();

  it('is the set name and the collector number, without the set code', () => {
    const label = pipe.transform({ setCode: 'm11', setName: 'Magic 2011', collectorNumber: '149' });
    expect(label).toBe('Magic 2011 #149');
    expect(label.toLowerCase()).not.toContain('m11');
  });

  it('falls back to the set code when the set has no name', () => {
    expect(pipe.transform({ setCode: 'pm11', setName: '', collectorNumber: '3' })).toBe('pm11 #3');
  });

  it('leaves the number off when the printing has none', () => {
    expect(pipe.transform({ setCode: 'm11', setName: 'Magic 2011', collectorNumber: '' })).toBe(
      'Magic 2011',
    );
  });
});
