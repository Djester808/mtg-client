import { fakeAsync, tick } from '@angular/core/testing';
import { NEVER, Observable, TimeoutError, of } from 'rxjs';
import { CollectionImportPreviewDto } from '../models/collection-import.models';
import { CollectionCardDto } from '../models/collection.models';
import { IMPORT_PREVIEW_TIMEOUT_MS } from './collection-import';
import { importPrinting } from './collection-import.spec';
import { rereadImport } from './import-reread';

describe('rereadImport', () => {
  const preview = { source: 'text', rows: [] } as unknown as CollectionImportPreviewDto;
  const file = new File(['x'], 'list.txt');
  const fixesOf = (...oracleIds: string[][]) =>
    new Map(
      oracleIds.map((ids, line) => [
        line,
        {
          candidates: ids.map((oracleId) => ({ ...importPrinting('p', 's', '1'), oracleId })),
        },
      ]),
    );
  const card = (id: string) => ({ id }) as CollectionCardDto;

  function run(
    fixes: ReturnType<typeof fixesOf>,
    lookup = (ids: string[]): Observable<CollectionCardDto[]> => of([card(ids[0])]),
    previewed: Observable<CollectionImportPreviewDto> = of(preview),
  ) {
    const asked: string[][] = [];
    const out: { cards?: CollectionCardDto[]; error?: unknown } = {};
    rereadImport(
      {
        previewImport: () => previewed,
        lookupRows: (_: string, ids: string[]) => {
          asked.push(ids);
          return lookup(ids);
        },
      },
      'c1',
      file,
      null,
      () => fixes,
    ).subscribe({
      next: ({ cards }) => (out.cards = cards),
      error: (error: unknown) => (out.error = error),
    });
    return { asked, out };
  }

  const ids = (n: number) => Array.from({ length: n }, (_, i) => 'o' + i);

  it('looks up each fixed card once, however many printings and lines name it', () => {
    const { asked, out } = run(fixesOf(['a', 'a', 'b'], ['b', 'c']));
    expect(asked).toEqual([['a', 'b', 'c']]);
    expect(out.cards).toEqual([card('a')]);
  });

  it('looks nothing up without a fixed name', () => {
    const { asked, out } = run(fixesOf());
    expect(asked).toEqual([]);
    expect(out.cards).toEqual([]);
  });

  for (const [n, sizes] of [
    [100, [100]],
    [101, [100, 1]],
    [200, [100, 100]],
    [201, [100, 100, 1]],
  ] as const) {
    it(`asks for ${n} ids in groups of ${sizes.join(', ')} and joins the answers`, () => {
      const { asked, out } = run(fixesOf(ids(n)));
      expect(asked.map((group) => group.length)).toEqual([...sizes]);
      expect(out.cards!.length).toBe(sizes.length);
    });
  }

  it('stops waiting for a preview or a lookup that never answers', fakeAsync(() => {
    const stuckPreview = run(fixesOf(), undefined, NEVER);
    const stuckLookup = run(fixesOf(['a']), () => NEVER);
    tick(IMPORT_PREVIEW_TIMEOUT_MS - 1);
    expect(stuckPreview.out.error).toBeUndefined();
    expect(stuckLookup.out.error).toBeUndefined();
    tick(1);
    expect(stuckPreview.out.error).toEqual(jasmine.any(TimeoutError));
    expect(stuckLookup.out.error).toEqual(jasmine.any(TimeoutError));
  }));
});
