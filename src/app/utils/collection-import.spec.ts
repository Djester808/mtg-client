import {
  CollectionImportPrintingDto,
  CollectionImportRowDto,
} from '../models/collection-import.models';
import { PrintingDto } from '../models/card.models';
import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';
import {
  IMPORT_MAX_FILE_BYTES,
  IMPORT_TOO_LARGE,
  candidateOptions,
  importCandidates,
  importFileError,
  importLines,
  importNewLocations,
  importRowMeta,
  importSkipNote,
  importTally,
  namedCandidate,
  previewErrorText,
} from './collection-import';

export function importPrinting(
  id: string,
  setCode: string,
  collectorNumber: string | null,
  setName = setCode.toUpperCase() + ' set',
): CollectionImportPrintingDto {
  return {
    scryfallId: id,
    oracleId: 'oracle',
    name: 'Lightning Bolt',
    setCode,
    setName,
    collectorNumber,
    imageUriSmall: null,
  };
}

export function importRow(over: Partial<CollectionImportRowDto>): CollectionImportRowDto {
  return {
    line: 2,
    status: 'matched',
    reason: null,
    name: 'Lightning Bolt',
    setCode: null,
    collectorNumber: null,
    finish: 'nonfoil',
    quantity: 1,
    language: 'en',
    condition: null,
    oracleId: 'oracle',
    match: null,
    candidates: [],
    ...NO_OWNER_FIELDS,
    ...over,
  };
}

/** What a source other than the full CSV reads for the owner's fields. */
export const NO_OWNER_FIELDS = {
  board: 'main',
  purchasePrice: null,
  currency: null,
  tags: null,
  notes: null,
  location: null,
} as const;

describe('collection import rows', () => {
  const clb = importPrinting('clb', 'clb', '187'),
    m11 = importPrinting('m11', 'm11', '149');
  const rows = [
    importRow({
      line: 2,
      match: clb,
      quantity: 4,
      finish: 'foil',
      language: 'ja',
      condition: 'LP',
    }),
    importRow({ line: 3, status: 'ambiguous', candidates: [clb, m11], quantity: 2 }),
    importRow({ line: 4, status: 'unmatched', name: 'Bolt', quantity: 3 }),
    importRow({ line: 5, status: 'invalid', quantity: 0, reason: 'Bad quantity.' }),
    importRow({ line: 6, status: 'invalid', match: clb, quantity: 9 }),
  ];

  it('commits matched rows and chosen printings, in file order, and skips the rest', () => {
    const bolt = {
      scryfallId: 'clb',
      language: 'ja',
      finish: 'foil',
      quantity: 4,
      condition: 'LP',
    } as const;
    expect(importLines(rows, new Map())).toEqual([{ ...bolt, ...NO_OWNER_FIELDS }]);
    expect(
      importLines(
        rows,
        new Map([
          [4, m11],
          [3, clb],
          [5, m11],
        ]),
      ),
    ).toEqual([
      { ...bolt, ...NO_OWNER_FIELDS },
      {
        scryfallId: 'clb',
        language: 'en',
        finish: 'nonfoil',
        quantity: 2,
        condition: null,
        ...NO_OWNER_FIELDS,
      },
      {
        scryfallId: 'm11',
        language: 'en',
        finish: 'nonfoil',
        quantity: 3,
        condition: null,
        ...NO_OWNER_FIELDS,
      },
    ]);
  });

  it('sends back the board, purchase price, currency, tags, note and location the full CSV row carried (MtgEngine#338, #440)', () => {
    const owned = {
      board: 'side',
      purchasePrice: 1.25,
      currency: 'EUR',
      tags: ['+1 deck', 'burn'],
      notes: 'from a trade\nsecond line',
      location: 'Garage box A',
    } as const;
    const [line] = importLines(
      [importRow({ match: clb, ...owned, tags: [...owned.tags] })],
      new Map(),
    );

    expect(line).toEqual({
      scryfallId: 'clb',
      language: 'en',
      finish: 'nonfoil',
      quantity: 1,
      condition: null,
      ...owned,
      tags: ['+1 deck', 'burn'],
    });
  });

  it('counts ready rows and their copies, rows needing a printing, rows not found, and bad rows', () => {
    const assumed = { nonfoil: 0, foil: 0, etched: 0 };
    expect(importTally(rows, new Map())).toEqual({
      ready: 1,
      assumed,
      copies: 4,
      open: 1,
      unavailable: 0,
      notFound: 1,
      invalid: 2,
    });
    expect(importTally(rows, new Map([[3, m11]]))).toEqual({
      ready: 2,
      assumed,
      copies: 6,
      open: 0,
      unavailable: 0,
      notFound: 1,
      invalid: 2,
    });
    expect(importTally(rows, new Map([[4, m11]]))).toEqual({
      ready: 2,
      assumed,
      copies: 7,
      open: 1,
      unavailable: 0,
      notFound: 0,
      invalid: 2,
    });
  });

  it('lists only the new locations a kept line names, matching A to Z without case (MtgEngine#440)', () => {
    const line = (location: string | null) =>
      importLines([importRow({ match: clb, location })], new Map())[0];
    const kept = [line('garage BOX a '), line(null), line('Ärmel'), line('Shelf')];

    expect(importNewLocations(['Garage box A', 'Garage box B', 'ärmel', 'Shelf'], kept)).toEqual([
      'Garage box A',
      'Shelf',
    ]);
    expect(importNewLocations(null, kept)).toEqual([]);
    expect(importNewLocations(['Garage box A'], [])).toEqual([]);
  });

  it('words each unresolved count in the words of its own section', () => {
    const assumed = { nonfoil: 0, foil: 0, etched: 0 };
    const tally = {
      ready: 0,
      assumed,
      copies: 0,
      open: 0,
      unavailable: 0,
      notFound: 0,
      invalid: 0,
    };
    expect(importSkipNote(tally)).toBe('');
    expect(importSkipNote({ ...tally, open: 1, notFound: 1, invalid: 1 }, 1)).toBe(
      'Skipped: 1 needs a printing, 1 not found, 1 bad, 1 left out.',
    );
    expect(importSkipNote({ ...tally, open: 3 })).toBe('Skipped: 3 need a printing.');
    expect(importSkipNote({ ...tally, notFound: 5000 })).toBe('Skipped: 5,000 not found.');
    expect(importSkipNote({ ...tally, invalid: 2 })).toBe('Skipped: 2 bad.');
    expect(importSkipNote(tally, 2)).toBe('Skipped: 2 left out.');
  });

  it('keeps a printing whose finishes are unknown, with the row’s own finish', () => {
    const unknown = { scryfallId: 'p1', setCode: 'lea' } as PrintingDto;
    for (const row of [
      { finish: 'nonfoil' as const, finishAssumed: true },
      { finish: 'etched' as const },
    ]) {
      const [candidate, ...rest] = importCandidates('Lightning Bolt', 'o1', [unknown], row);
      expect(rest).toEqual([]);
      expect(candidate.scryfallId).toBe('p1');
      expect(candidate.finish).toBeUndefined();
    }
  });

  it('turns catalogue printings into candidates for a fixed row', () => {
    const printing = {
      scryfallId: 'p1',
      setCode: 'lea',
      setName: 'Limited Edition Alpha',
      collectorNumber: '161',
      imageUriSmall: 'small.jpg',
    } as PrintingDto;
    const row = { finish: 'foil' as const };
    expect(importCandidates('Lightning Bolt', 'o1', [printing], row)).toEqual([
      {
        scryfallId: 'p1',
        oracleId: 'o1',
        name: 'Lightning Bolt',
        setCode: 'lea',
        setName: 'Limited Edition Alpha',
        collectorNumber: '161',
        imageUriSmall: 'small.jpg',
      },
    ]);
  });

  it('picks the candidate the file named only when exactly one fits', () => {
    const clb401 = importPrinting('clb401', 'clb', '401');
    const candidates = [clb, clb401, m11];
    expect(namedCandidate(importRow({ setCode: 'CLB', collectorNumber: '187' }), candidates)).toBe(
      clb,
    );
    expect(namedCandidate(importRow({ setCode: 'm11' }), candidates)).toBe(m11);
    expect(namedCandidate(importRow({ setCode: 'clb' }), candidates)).toBeNull();
    expect(
      namedCandidate(importRow({ setCode: 'clb', collectorNumber: '9' }), candidates),
    ).toBeNull();
    expect(namedCandidate(importRow({}), candidates)).toBeNull();

    // The List's numbers carry letters, in whatever case the export wrote them, and a printing
    // without a number is passed over rather than failing the match.
    const list = importPrinting('plst', 'plst', 'DDC-49'),
      unnumbered = importPrinting('plst-x', 'plst', null);
    expect(
      namedCandidate(importRow({ setCode: 'PLST', collectorNumber: 'ddc-49' }), [unnumbered, list]),
    ).toBe(list);
  });

  it('labels each candidate with its set name, which a phone cannot show on hover', () => {
    expect(candidateOptions([clb]).map((o) => [o.label, o.buttonLabel])).toEqual([
      ['CLB #187 · CLB set', 'CLB #187'],
    ]);
    expect(candidateOptions([importPrinting('x', 'plst', null, 'The List')])[0]).toEqual(
      jasmine.objectContaining({
        value: 'x',
        label: 'PLST · The List',
        buttonLabel: 'PLST',
        iconCode: 'plst',
        title: 'The List',
      }),
    );
  });

  it('describes a row by line, copies, finish, language and printing', () => {
    expect(importRowMeta(rows[0])).toBe('Line 2 · 4× foil · JA · CLB #187');
    expect(importRowMeta(importRow({ line: 9, setCode: 'mid', collectorNumber: '2' }))).toBe(
      'Line 9 · 1× · MID #2',
    );
    expect(importRowMeta(importRow({ setCode: 'mid', finish: 'etched', quantity: 2 }))).toBe(
      'Line 2 · 2× etched · MID',
    );
    expect(importRowMeta(rows[3])).toBe('Line 5');
  });

  // A line is a place in the reader's file, and editors show it plain; the copies are a count.
  it('leaves a line number plain beside a grouped copy count', () => {
    expect(importRowMeta(importRow({ line: 1234, quantity: 1234 }))).toBe('Line 1234 · 1,234×');
  });
});

describe('collection import file checks', () => {
  const sized = (bytes: number) => new File([new Uint8Array(bytes)], 'export.csv');

  it('asks for a file, takes one of exactly 2 MB, and refuses one byte more before sending', () => {
    expect(importFileError(null)).toBe('Choose a CSV or TXT file to import.');
    expect(importFileError(sized(IMPORT_MAX_FILE_BYTES))).toBe('');
    expect(importFileError(sized(IMPORT_MAX_FILE_BYTES + 1))).toBe(
      'The file is larger than 2 MB. Split it and import each part.',
    );
    expect(IMPORT_MAX_FILE_BYTES).toBe(2_097_152);
  });

  it('says a stalled preview timed out, a 413 is the file size, and keeps the server reason', () => {
    const http = (status: number, error: unknown = null) =>
      new HttpErrorResponse({ status, error, statusText: 'x' });

    expect(previewErrorText(new TimeoutError())).toBe(
      'The server did not answer in time. Please try again.',
    );
    // Kestrel's own 413 says only "The request body is too large."
    expect(previewErrorText(http(413, { detail: 'The request body is too large.' }))).toBe(
      IMPORT_TOO_LARGE,
    );
    expect(previewErrorText(http(400, { detail: 'The file has no header row.' }))).toBe(
      'The file has no header row.',
    );
    expect(previewErrorText(http(500))).toBe('The file could not be read. Please try again.');
    expect(previewErrorText(http(0))).toBe('Cannot reach the server');
  });
});
