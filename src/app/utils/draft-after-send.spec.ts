import { draftAfterSend } from './draft-after-send';

describe('draftAfterSend (MtgEngine#1090)', () => {
  const cases: [string, string, string][] = [
    ['ok', 'ok', ''],
    ['  ok \n', 'ok', ''],
    ['ok and more', 'ok', 'and more'],
    ['  ok\nmore\n', 'ok', 'more\n'],
    ['okay then', 'ok', 'okay then'],
    ['so ok', 'ok', 'so ok'],
    ['xx more', 'ok', 'xx more'],
    ['', 'ok', ''],
  ];
  for (const [draft, sent, left] of cases) {
    it(`leaves ${JSON.stringify(left)} of ${JSON.stringify(draft)}`, () => {
      expect(draftAfterSend(draft, sent)).toBe(left);
    });
  }
});
