import { PrintingDto } from '../../models/card.models';
import { ScannedPrint, matchPrinting } from './printing-match';

describe('matchPrinting', () => {
  const print = (scryfallId: string, setName: string | undefined, collectorNumber: string) =>
    ({ scryfallId, setName, collectorNumber }) as PrintingDto;
  const list = [
    print('first', 'Alpha', '1'),
    print('number', 'Beta', '82'),
    print('set', 'Magic 2011', '5'),
    print('both', 'Magic 2011', '82'),
    print('unnamed', undefined, '9'),
  ];
  const picked = (scan: Partial<ScannedPrint>) =>
    matchPrinting(list, { scryfallId: null, setName: null, collectorNumber: null, ...scan })
      .scryfallId;

  it('takes the resolved printing over what was read', () => {
    expect(picked({ scryfallId: 'number', setName: 'Magic 2011', collectorNumber: '82' })).toBe(
      'number',
    );
  });

  it('takes set and number together before either alone', () => {
    expect(picked({ setName: 'magic 2011', collectorNumber: '0082' })).toBe('both');
  });

  it('takes the set, in either direction of a partial name, before the number', () => {
    expect(picked({ setName: 'Magic 2011', collectorNumber: '999' })).toBe('set');
    expect(picked({ setName: '2011' })).toBe('set');
    expect(picked({ setName: 'Magic 2011 Core Set' })).toBe('set');
  });

  it('takes the zero-padded number when no set was read', () => {
    expect(picked({ collectorNumber: '0082' })).toBe('number');
  });

  it('falls back to the first printing', () => {
    expect(picked({})).toBe('first');
    expect(picked({ setName: 'Zendikar', collectorNumber: '777' })).toBe('first');
  });
});
