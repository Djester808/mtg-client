import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionImportComponent, READY_ROWS_SHOWN } from './collection-import.component';
import { CollectionImportPreviewDto } from '../../models/collection-import.models';
import { clearAuth, saveAuth } from '../../services/auth-storage';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { importPrinting, importRow } from '../../utils/collection-import.spec';

describe('Collection CSV import sheet', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<CollectionImportComponent>;
  let sheet: CollectionImportComponent;
  const clb = importPrinting('clb', 'clb', '187'),
    m11 = importPrinting('m11', 'm11', '149');

  const preview = (over: Partial<CollectionImportPreviewDto> = {}): CollectionImportPreviewDto => ({
    source: 'moxfield',
    matched: 1,
    ambiguous: 1,
    unmatched: 1,
    invalid: 1,
    rows: [
      importRow({ line: 2, name: 'Sol Ring', match: { ...clb, name: 'Sol Ring' }, quantity: 3 }),
      importRow({
        line: 3,
        status: 'ambiguous',
        reason: 'Choose which printing.',
        candidates: [clb, m11],
        quantity: 2,
        finish: 'foil',
      }),
      importRow({
        line: 4,
        status: 'unmatched',
        reason: 'No card has this name.',
        name: 'Lightnig Bolt',
        setCode: 'm11',
        oracleId: null,
      }),
      importRow({
        line: 5,
        status: 'invalid',
        reason: 'The finish is not normal, foil or etched.',
      }),
    ],
    ...over,
  });

  beforeEach(() => {
    saveAuth('token', 'liliana', true);
    TestBed.configureTestingModule({
      imports: [CollectionImportComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CollectionImportComponent);
    sheet = fixture.componentInstance;
    sheet.collectionId = 'c1';
    sheet.collectionName = 'Binder';
    fixture.detectChanges();
  });

  afterEach(() => {
    // A commit and its undo both refresh which cards the user owns elsewhere in the app.
    http.match('/api/collections/owned').forEach((r) => r.flush([]));
    http.verify();
    fixture.destroy();
    clearAuth();
  });

  const text = () => (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
  const button = (label: string) =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === label,
    ) as HTMLButtonElement | undefined;
  const click = (label: string) => {
    const target = button(label);
    expect(target).withContext(label).toBeTruthy();
    target!.click();
    fixture.detectChanges();
  };

  function readFile(source: '' | 'moxfield' = '', body = preview()) {
    sheet.pickFile({
      files: [new File(['Count,Name'], 'export.csv')],
    } as unknown as HTMLInputElement);
    sheet.source = source;
    fixture.detectChanges();
    click('Preview import');
    const request = http.expectOne((r) => r.url === '/api/collections/c1/import/preview');
    request.flush(body);
    fixture.detectChanges();
    return request.request;
  }

  it('asks for a file before reading, then uploads it with the source the user named', () => {
    expect(text()).toContain("Each card in the file is set to the file's count.");
    click('Preview import');
    expect(text()).toContain('Choose a CSV file to import.');
    http.expectNone('/api/collections/c1/import/preview');

    const request = readFile('moxfield');

    expect(request.method).toBe('POST');
    expect(request.params.get('source')).toBe('moxfield');
    expect((request.body as FormData).get('file')).toEqual(jasmine.any(File));
    expect(((request.body as FormData).get('file') as File).name).toBe('export.csv');
  });

  it('lets the header name the source when the user does not', () => {
    expect(readFile('').params.has('source')).toBeFalse();
  });

  it('shows each kind of row with what the file said, and skips rows without a printing', () => {
    readFile();

    expect(text()).toContain('Moxfield export.');
    expect(text()).toContain('1 row is ready (3 cards).');
    expect(text()).toContain('2 rows need a printing and are skipped until you choose one.');
    expect(text()).toContain('1 bad row is skipped.');
    expect(text()).toContain('Line 3 · 2× foil');
    expect(text()).toContain('Lightnig Bolt');
    expect(text()).toContain('The finish is not normal, foil or etched.');
    expect(text()).toContain('Sol Ring');
    expect(button('Import 3 cards')?.disabled).toBeFalse();
  });

  it('commits the matched rows and the chosen printing, then offers an hour of undo', () => {
    let imported = 0;
    sheet.imported.subscribe(() => imported++);
    readFile();
    sheet.choose(sheet.toChoose()[0], 'm11');
    fixture.detectChanges();
    expect(text()).toContain('2 rows are ready (5 cards).');

    click('Import 5 cards');
    const commit = http.expectOne('/api/collections/c1/import');
    expect(commit.request.body).toEqual({
      lines: [
        { scryfallId: 'clb', language: 'en', finish: 'nonfoil', quantity: 3, condition: null },
        { scryfallId: 'm11', language: 'en', finish: 'foil', quantity: 2, condition: null },
      ],
    });
    commit.flush(
      { created: 1, updated: 1, unchanged: 0, copies: 5 },
      {
        headers: {
          'X-Compleat-Undo': 'tok',
          'X-Compleat-Undo-Expires': new Date(Date.now() + 3_600_000).toISOString(),
          'X-Compleat-Undo-Collections': 'c1',
          'X-Compleat-Undo-Kind': 'import',
        },
      },
    );
    fixture.detectChanges();

    // The sheet's own Undo stands in for the banner, which would cover the sheet's actions.
    expect(TestBed.inject(CollectionUndoService).offer()).toBeNull();
    expect(imported).toBe(1);
    expect(text()).toContain('Imported 5 cards into Binder.');
    expect(
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.import-result div')).map(
        (d) =>
          d.querySelector('dt')?.textContent?.trim() + ' ' + d.querySelector('dd')?.textContent,
      ),
    ).toEqual(['New rows 1', 'Updated 1', 'Already up to date 0']);

    click('Undo import');
    http.expectOne('/api/collections/undo/tok').flush(null);
    fixture.detectChanges();

    expect(imported).toBe(2);
    expect(text()).toContain('The import was undone.');
    expect(button('Undo import')).toBeUndefined();
  });

  it('says why undo failed and stops offering it', () => {
    readFile();
    click('Import 3 cards');
    http.expectOne('/api/collections/c1/import').flush(
      { created: 1, updated: 0, unchanged: 0, copies: 3 },
      {
        headers: {
          'X-Compleat-Undo': 'tok',
          'X-Compleat-Undo-Expires': new Date(Date.now() + 3_600_000).toISOString(),
          'X-Compleat-Undo-Collections': 'c1',
          'X-Compleat-Undo-Kind': 'import',
        },
      },
    );
    fixture.detectChanges();

    click('Undo import');
    http
      .expectOne('/api/collections/undo/tok')
      .flush(
        { detail: 'The collection changed after this import.' },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();

    expect(text()).toContain('The collection changed after this import.');
    expect(text()).not.toContain('The import was undone.');
    expect(button('Undo import')).toBeUndefined();
  });

  it('fixes a not-found name and picks the printing the file named', () => {
    readFile();
    const row = sheet.notFound()[0];
    click('Fix name');
    sheet.rename(row, ' Lightning Bolt ');
    click('Find card');

    const byName = http.expectOne((r) => r.url === '/api/cards/by-name');
    expect(byName.request.params.get('name')).toBe('Lightning Bolt');
    byName.flush({ oracleId: 'bolt', name: 'Lightning Bolt' });
    http.expectOne('/api/cards/bolt/printings').flush([
      { scryfallId: 'p-m11', setCode: 'm11', setName: 'Magic 2011', collectorNumber: '149' },
      {
        scryfallId: 'p-clb',
        setCode: 'clb',
        setName: "Battle for Baldur's Gate",
        collectorNumber: '187',
      },
    ]);
    fixture.detectChanges();

    expect(sheet.choices().get(4)?.scryfallId).toBe('p-m11');
    expect(text()).toContain('2 rows are ready (4 cards).');
    click('Skip');
    expect(sheet.choices().has(4)).toBeFalse();
  });

  it('reports a name the catalogue does not hold on the row', () => {
    readFile();
    click('Fix name');
    sheet.rename(sheet.notFound()[0], '   ');
    click('Find card');
    expect(text()).toContain('Type the card name.');

    sheet.rename(sheet.notFound()[0], 'Nope');
    click('Find card');
    http
      .expectOne((r) => r.url === '/api/cards/by-name')
      .flush({ detail: 'Card not found.' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(text()).toContain('Card not found.');
    expect(button('Find card')?.disabled).toBeFalse();
  });

  it('keeps the server reason when the file cannot be read, and the file for another try', () => {
    sheet.pickFile({ files: [new File(['x'], 'x.csv')] } as unknown as HTMLInputElement);
    fixture.detectChanges();
    click('Preview import');
    expect(button('Reading file…')?.disabled).toBeTrue();
    http
      .expectOne('/api/collections/c1/import/preview')
      .flush({ detail: 'The file has no header row.' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();

    expect(text()).toContain('The file has no header row.');
    expect(text()).toContain('x.csv');
    expect(button('Preview import')?.disabled).toBeFalse();
  });

  it('cannot import a file with nothing ready, and says what to do instead', () => {
    readFile('', preview({ rows: [preview().rows[1]] }));

    expect(button('Import 0 cards')?.disabled).toBeTrue();
    expect(text()).toContain('Nothing to import yet.');
    sheet.commit();
    http.expectNone('/api/collections/c1/import');
    click('Back');
    expect(button('Preview import')).toBeTruthy();
  });

  it('draws at most 100 ready rows and counts the rest', () => {
    const many = Array.from({ length: READY_ROWS_SHOWN + 5 }, (_, i) =>
      importRow({ line: i + 2, match: clb }),
    );
    readFile('', preview({ rows: many }));

    expect(fixture.nativeElement.querySelectorAll('.import-ready .import-row').length).toBe(
      READY_ROWS_SHOWN,
    );
    expect(text()).toContain('And 5 more rows.');
    expect(fixture.nativeElement.querySelector('.import-ready').open).toBeFalse();
  });

  it('hands an unused Undo back to the banner when it closes', () => {
    const banner = TestBed.inject(CollectionUndoService);
    readFile();
    click('Import 3 cards');
    http.expectOne('/api/collections/c1/import').flush(
      { created: 1, updated: 0, unchanged: 0, copies: 3 },
      {
        headers: {
          'X-Compleat-Undo': 'tok',
          'X-Compleat-Undo-Expires': new Date(Date.now() + 3_600_000).toISOString(),
          'X-Compleat-Undo-Collections': 'c1',
          'X-Compleat-Undo-Kind': 'import',
        },
      },
    );
    fixture.detectChanges();
    expect(banner.offer()).toBeNull();

    click('Done');

    expect(banner.offer()?.token).toBe('tok');
    expect(banner.offer()?.label).toBe('Imported cards into Binder.');
  });

  it('closes on Escape unless it is busy', () => {
    let closed = 0;
    sheet.closed.subscribe(() => closed++);
    sheet.escape();
    expect(closed).toBe(1);
    sheet.pickFile({ files: [new File(['x'], 'x.csv')] } as unknown as HTMLInputElement);
    sheet.read();
    sheet.escape();
    expect(closed).toBe(1);
    http.expectOne('/api/collections/c1/import/preview').flush(preview());
  });
});
