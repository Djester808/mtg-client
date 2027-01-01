import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { CollectionImportComponent, READY_ROWS_SHOWN } from './collection-import.component';
import {
  CollectionImportPreviewDto,
  CollectionImportRowDto,
} from '../../models/collection-import.models';
import { clearAuth, saveAuth } from '../../services/auth-storage';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { PrintingsService } from '../../services/printings.service';
import { NO_OWNER_FIELDS, importPrinting, importRow } from '../../utils/collection-import.spec';
import { IMPORT_MAX_FILE_BYTES, IMPORT_PREVIEW_TIMEOUT_MS } from '../../utils/collection-import';

describe('Collection import sheet', () => {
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

  describe('unavailable printings', () => {
    const missing = (line: number) => ({
      ...importRow({ line, status: 'unmatched', reason: 'Different wording.', quantity: 2 }),
      reasonCode: 'printingUnavailable',
    });
    const url = '/api/collections/c1/import/preview';
    // A click in a test moves no focus, a press does.
    const retry = () => {
      button('Try again')?.focus();
      click('Try again');
      return http.expectOne((r) => r.url === url);
    };
    const group = () =>
      fixture.nativeElement.querySelector('[aria-labelledby="import-unavailable"]');
    const ready = importRow({ line: 2, match: clb });
    const partial = preview({ rows: [ready, missing(3)] });

    it('separates by code alone, counts skipped rows and names them in the result', () => {
      const old = importRow({
        line: 4,
        status: 'unmatched',
        oracleId: null,
        reason: "Printings didn't load. Try again.",
      });
      const ordinary = { ...old, line: 5, reasonCode: null };
      readFile('', preview({ rows: [...partial.rows, old, ordinary] }));
      expect(sheet.notFound().map((r) => r.line)).toEqual([4, 5]);
      expect(group()?.querySelector('button')?.textContent.trim()).toBe('Try again');
      expect(group()?.querySelectorAll('button').length).toBe(1);
      expect(group()?.textContent).toContain(
        'The names are right. Try again, or this card is skipped.',
      );
      expect(group()?.textContent).toContain('Line 3 · 2×');
      expect(text()).toContain("Skipped: 1 with printings that didn't load, 2 not found.");
      click('Import 1 card');
      const sent = http.expectOne('/api/collections/c1/import');
      expect(sent.request.body.lines.length).toBe(1);
      sent.flush({ created: 1, updated: 0, unchanged: 0, copies: 1 });
      fixture.detectChanges();
      // Copies, as "Saved N cards" counts them: the one row holds two.
      expect(text()).toContain("Left out 2 cards because their printings didn't load.");
    });

    it('re-reads the same file and source with a choice, a fixed name and a dropped row intact', () => {
      const body = preview({ rows: [...preview().rows, missing(6)] });
      const first = readFile('moxfield', body);
      sheet.choose(body.rows[1], 'm11');
      sheet.leaveOut(body.rows[0]);
      sheet.fixes.set(
        new Map([[4, { name: 'Lightning Bolt', busy: false, error: '', candidates: [clb] }]]),
      );
      sheet.choose(body.rows[2], 'clb');
      fixture.detectChanges();
      const request = retry();
      expect(request.request.urlWithParams).toBe(first.urlWithParams);
      expect(request.request.body.get('file').name).toBe(first.body.get('file').name);
      request.flush(preview({ rows: [...preview().rows, importRow({ line: 6, match: m11 })] }));
      http.expectOne('/api/collections/c1/rows').flush([]);
      fixture.detectChanges();
      expect(sheet.choices().get(3)?.scryfallId).toBe('m11');
      expect(sheet.choices().get(4)?.scryfallId).toBe('clb');
      expect(sheet.fixes().get(4)?.name).toBe('Lightning Bolt');
      expect(sheet.dropped().has(2)).toBeTrue();
      expect(sheet.tally().copies).toBe(4);
      expect(document.activeElement?.id).toBe('import-missing');
    });

    it('blocks another retry and Import while reading, and Close aborts it', () => {
      readFile('', partial);
      const request = retry();
      expect(button('Import 1 card')?.disabled).toBeTrue();
      sheet.commit();
      sheet.previewAgain();
      http.expectNone(url);
      http.expectNone('/api/collections/c1/import');
      const closed = spyOn(sheet.closed, 'emit');
      fixture.nativeElement.querySelector('[aria-label="Close import"]').click();
      expect(closed).toHaveBeenCalledTimes(1);
      expect(request.cancelled).toBeTrue();
      expect(sheet.reading()).toBeFalse();
    });

    it('holds for exactly 15 seconds after partial recovery without blocking Import', fakeAsync(() => {
      readFile('', preview({ rows: [missing(2), missing(3)] }));
      retry().flush(partial);
      fixture.detectChanges();
      expect(text()).toContain('Try again in 15 s');
      expect(text()).toContain('2 cards loaded, 2 still missing');
      expect(button('Import 1 card')?.disabled).toBeFalse();
      tick(14999);
      fixture.detectChanges();
      expect(text()).toContain('Try again in 1 s');
      const held = group().querySelector('button');
      expect(held.getAttribute('aria-disabled')).toBe('true');
      held.click();
      http.expectNone(url);
      tick(1);
      fixture.detectChanges();
      expect(button('Try again')?.hasAttribute('aria-disabled')).toBeFalse();
      retry().flush(preview({ rows: [ready, importRow({ line: 3, match: m11 })] }));
      fixture.detectChanges();
      expect(group()).toBeNull();
      expect(document.activeElement?.tagName).toBe('SUMMARY');
      expect(document.activeElement?.closest('.import-ready')).not.toBeNull();
      expect(text()).toContain('2 cards loaded, 0 still missing');
      expect(text()).not.toContain('Counts updated');
    }));

    it('shows the 429 detail and respects Retry-After even if its sentence rounds up', fakeAsync(() => {
      readFile('', partial);
      const detail = 'Too many imports. Try again in a minute.';
      retry().flush(
        { detail },
        { status: 429, statusText: 'Slow down', headers: { 'Retry-After': '23' } },
      );
      fixture.detectChanges();
      expect(group().querySelector('[role="alert"]')?.textContent.trim()).toBe('Too many imports.');
      tick(22999);
      fixture.detectChanges();
      group().querySelector('button').click();
      http.expectNone(url);
      tick(1);
      fixture.detectChanges();
      expect(text()).not.toContain('Too many imports.');
      expect(button('Try again')?.hasAttribute('aria-disabled')).toBeFalse();
    }));

    it('keeps the advice to choose a printing while a row still needs one', () => {
      const footnote = () =>
        fixture.nativeElement.querySelector('.import-footnote')?.textContent.trim();
      const open = importRow({ line: 4, status: 'ambiguous', candidates: [clb, m11] });
      readFile('', preview({ rows: [missing(3), open] }));
      expect(footnote()).toBe(
        'Nothing to import yet. Choose a printing for a row, or go back and pick another file.',
      );
      sheet.preview.set(
        preview({ rows: [missing(3), importRow({ line: 5, status: 'unmatched' })] }),
      );
      fixture.detectChanges();
      expect(footnote()).toBe('Nothing to import yet.');
    });

    it('ties the countdown to the held button as its description', fakeAsync(() => {
      readFile('', partial);
      const held = () => group().querySelector('button') as HTMLButtonElement;
      expect(held().hasAttribute('aria-describedby')).toBeFalse();
      retry().flush(partial);
      fixture.detectChanges();
      const note = fixture.nativeElement.querySelector(
        '#' + held().getAttribute('aria-describedby'),
      );
      expect(note?.textContent.trim()).toBe('in 15 s');
      tick(15000);
      fixture.detectChanges();
      expect(held().hasAttribute('aria-describedby')).toBeFalse();
    }));

    it('clears the hold when the sheet closes', fakeAsync(() => {
      readFile('', partial);
      retry().flush(partial);
      fixture.detectChanges();
      expect(text()).toContain('0 cards loaded, 2 still missing');
      sheet.close();
      fixture.detectChanges();
      expect(button('Try again')?.hasAttribute('aria-disabled')).toBeFalse();
      expect(text()).not.toContain('still missing');
    }));

    it('clears the hold on Back, so the next preview can try at once', fakeAsync(() => {
      readFile('', partial);
      retry().flush(partial);
      fixture.detectChanges();
      click('Back');
      click('Preview import');
      http.expectOne((r) => r.url === url).flush(partial);
      fixture.detectChanges();
      expect(button('Try again')?.hasAttribute('aria-disabled')).toBeFalse();
      expect(text()).not.toContain('Try again in');
    }));

    it('keeps a chosen and a matched row that fail to load on the second read', () => {
      const open = importRow({ line: 4, status: 'ambiguous', candidates: [clb, m11] });
      readFile('', preview({ rows: [ready, open, missing(6)] }));
      sheet.choose(open, 'm11');
      fixture.detectChanges();
      retry().flush(preview({ rows: [missing(2), missing(4), missing(6)] }));
      fixture.detectChanges();
      expect(sheet.unavailable().map((r) => r.line)).toEqual([6]);
      expect(sheet.choices().get(4)?.scryfallId).toBe('m11');
      expect(sheet.tally().ready).toBe(2);
    });

    it('keeps the new-location notice of a kept row, naming each location once', () => {
      const at = (line: number, location: string) => ({
        ...importRow({ line, match: clb }),
        location,
      });
      const rows = [at(2, 'Garage box A'), at(4, 'Garage box B'), missing(3)];
      readFile('', { ...preview({ rows }), newLocations: ['Garage box A', 'Garage box B'] });
      retry().flush({
        ...preview({ rows: [{ ...missing(2) }, at(4, 'Garage box B'), missing(3)] }),
        newLocations: ['garage BOX a', 'Garage box B'],
      });
      fixture.detectChanges();
      expect(
        fixture.nativeElement
          .querySelector('.import-locations')
          ?.textContent.replace(/\s+/g, ' ')
          .trim(),
      ).toBe('Creates 2 new locations: Garage box A, Garage box B.');
    });

    const conflict = () => {
      click('Import 1 card');
      http
        .expectOne('/api/collections/c1/import')
        .flush(
          { detail: 'The binder changed. Preview the file again.' },
          { status: 409, statusText: 'Conflict' },
        );
      fixture.detectChanges();
    };
    const limited = (request: TestRequest, headers: Record<string, string> = {}) => {
      request.flush(
        { detail: 'Too many imports. Try again in 20 seconds.' },
        { status: 429, statusText: 'Slow down', headers },
      );
      fixture.detectChanges();
    };

    it('leaves Preview again open while only Try again waits', fakeAsync(() => {
      readFile('', partial);
      retry().flush(partial);
      fixture.detectChanges();
      conflict();
      expect(button('Preview again')?.hasAttribute('aria-disabled')).toBeFalse();
      click('Preview again');
      http.expectOne((r) => r.url === url).flush(partial);
      fixture.detectChanges();
      // The hold still runs: Preview again did not end it.
      expect(text()).toContain('Try again in 15 s');
      expect(text()).toContain('Counts updated. Check them, then import.');
      tick(15000);
    }));

    it('holds both buttons after a 429 and clears its sentence when the wait ends', fakeAsync(() => {
      readFile('', preview({ rows: [ready] }));
      conflict();
      click('Preview again');
      limited(http.expectOne((r) => r.url === url));
      expect(button('Preview again')?.getAttribute('aria-disabled')).toBe('true');
      // No countdown on this screen, so the sentence says how long.
      expect(text()).toContain('Too many imports. Try again in 20 seconds.');
      tick(20000);
      fixture.detectChanges();
      expect(button('Preview again')?.hasAttribute('aria-disabled')).toBeFalse();
      expect(text()).not.toContain('Too many imports.');
    }));

    it('leaves the wait to the countdown in the sentence of a refused retry', fakeAsync(() => {
      readFile('', partial);
      limited(retry(), { 'Retry-After': '20' });
      const alert = group().querySelector('[role="alert"]');
      expect(alert.textContent.trim()).toBe('Too many imports.');
      expect(text()).toContain('Try again in 20 s');
      conflict();
      expect(button('Preview again')?.getAttribute('aria-disabled')).toBe('true');
      tick(20000);
    }));

    it('waits for the time in the sentence when a 429 has no Retry-After', fakeAsync(() => {
      readFile('', partial);
      limited(retry());
      expect(text()).toContain('Try again in 20 s');
      tick(20000);
    }));

    it('does not wait longer because the clock was set back', fakeAsync(() => {
      readFile('', partial);
      retry().flush(partial);
      let now = Date.now() - 60000;
      spyOn(Date, 'now').and.callFake(() => now);
      tick(1000);
      fixture.detectChanges();
      expect(text()).toContain('Try again in 15 s');
      now += 15000;
      tick(1000);
      fixture.detectChanges();
      expect(button('Try again')?.hasAttribute('aria-disabled')).toBeFalse();
    }));

    it('says why a retry failed, keeps the rows and offers it again at once', () => {
      readFile('', partial);
      retry().flush({ detail: 'The server is busy.' }, { status: 500, statusText: 'Error' });
      fixture.detectChanges();
      expect(group().querySelector('[role="alert"]')?.textContent).toContain('The server is busy.');
      expect(sheet.tally().copies).toBe(1);
      expect(button('Try again')?.hasAttribute('aria-disabled')).toBeFalse();
    });

    it('keeps an open section open when its count passes eight', () => {
      const eight = Array.from({ length: 8 }, (_, i) => importRow({ line: i + 10, match: clb }));
      readFile('', preview({ rows: [...eight, missing(3)] }));
      retry().flush(preview({ rows: [...eight, importRow({ line: 3, match: m11 })] }));
      fixture.detectChanges();
      expect(sheet.matchedCount()).toBe(9);
      expect(fixture.nativeElement.querySelector('.import-ready').open).toBeTrue();
    });

    it('leaves focus where the reader moved it while the retry was read', () => {
      readFile('', preview({ rows: [ready, missing(3)] }));
      const request = retry();
      const back = button('Back')!;
      back.focus();
      request.flush(preview({ rows: [ready, importRow({ line: 3, match: m11 })] }));
      fixture.detectChanges();
      expect(document.activeElement).toBe(back);
    });

    it('asks for a check when a retry finds other counts than the first read', () => {
      const owned = (nonfoil: number) =>
        importRow({ line: 2, match: { ...clb, owned: { nonfoil, foil: 0, etched: 0 } } });
      readFile('', preview({ rows: [owned(1), missing(3)] }));
      retry().flush(preview({ rows: [owned(2), missing(3)] }));
      fixture.detectChanges();
      expect(text()).toContain('Counts updated. Check them, then import.');
    });
  });

  it('asks for a file before reading, then uploads it with the source the user named', () => {
    expect(text()).toContain('TCGplayer Mass Entry');
    click('Preview import');
    expect(text()).toContain('Choose a CSV or TXT file to import.');
    http.expectNone('/api/collections/c1/import/preview');

    const request = readFile('moxfield');

    expect(request.method).toBe('POST');
    expect(request.params.get('source')).toBe('moxfield');
    expect((request.body as FormData).get('file')).toEqual(jasmine.any(File));
    expect(((request.body as FormData).get('file') as File).name).toBe('export.csv');
  });

  it("names this app's own Full CSV export first among the files it reads", () => {
    expect(text()).toContain('Full CSV, ManaBox, Moxfield, Archidekt or TCGplayer');
  });

  it('uploads a text list with the chosen source and shows why an exact match is nonfoil', () => {
    const input = fixture.nativeElement.querySelector('input[type=file]') as HTMLInputElement;
    expect(input.accept.split(',')).toEqual(['.csv', 'text/csv', '.txt', 'text/plain']);
    const files = new DataTransfer();
    files.items.add(new File(['6 Lightning Bolt [M11] 149'], 'cards.txt', { type: 'text/plain' }));
    input.files = files.files;
    input.dispatchEvent(new Event('change'));
    fixture.nativeElement.querySelector('.import-source .asm-btn').click();
    fixture.detectChanges();
    const option = Array.from(document.querySelectorAll<HTMLButtonElement>('.app-menu-item')).find(
      (item) => item.textContent?.trim() === 'Text list (TXT)',
    );
    expect(option).toBeDefined();
    option?.click();
    fixture.detectChanges();
    click('Preview import');
    const req = http.expectOne((r) => r.url.endsWith('/import/preview'));
    expect(req.request.params.get('source')).toBe('text');
    expect((req.request.body.get('file') as File).name).toBe('cards.txt');
    const reason = 'Finish not given; counted as regular.';
    req.flush({
      source: 'text',
      rows: [{ ...importRow({ match: m11, reason, quantity: 6 }), finishAssumed: true }],
    });
    fixture.detectChanges();
    expect(text()).toContain('Text list.');
    expect(text()).toContain('Import replaces the count of each listed finish.');
    expect(fixture.nativeElement.querySelector('.import-ready').textContent).toContain(reason);
    expect(text()).toContain('No finish given: 1 regular.');
  });

  it('counts implicit finishes past the 100-row limit and only for kept rows', () => {
    const rows = Array.from({ length: READY_ROWS_SHOWN + 1 }, (_, i) => ({
      ...importRow({ line: i + 1, match: m11 }),
      finishAssumed: i === READY_ROWS_SHOWN,
    }));
    const open = {
      ...importRow({ line: 102, status: 'ambiguous', candidates: [m11] }),
      finishAssumed: true,
    };
    const invalid = { ...importRow({ line: 103, status: 'invalid' }), finishAssumed: true };
    readFile('', preview({ rows: [...rows, open, invalid] }));
    const summary = () =>
      fixture.nativeElement.querySelector('.import-summary').innerText.replace(/\s+/g, ' ');
    expect(summary()).toContain('No finish given: 1 regular.');
    sheet.choose(open, m11.scryfallId);
    fixture.detectChanges();
    expect(summary()).toContain('No finish given: 2 regular.');
    sheet.skip(open);
    fixture.detectChanges();
    expect(summary()).toContain('No finish given: 1 regular.');
  });

  it('lets the header name the source when the user does not', () => {
    expect(readFile('').params.has('source')).toBeFalse();
  });

  it('shows each kind of row with what the file said, and skips rows without a printing', () => {
    readFile();

    expect(text()).toContain('Moxfield export.');
    expect(text()).toContain('1 row ready (3 cards).');
    expect(text()).toContain('Skipped: 1 needs a printing, 1 not found, 1 bad.');
    expect(text()).toContain('Line 3 · 2× foil');
    expect(text()).toContain('Lightnig Bolt');
    expect(text()).toContain('The finish is not normal, foil or etched.');
    expect(text()).toContain('Sol Ring');
    expect(button('Import 3 cards')?.disabled).toBeFalse();
  });

  it('names the new locations the kept rows create, and sends each row’s location (MtgEngine#440)', () => {
    const base = preview();
    const rows = base.rows.map((row) =>
      row.line === 2
        ? { ...row, location: 'Garage box A' }
        : row.line === 3
          ? { ...row, location: 'Garage box B' }
          : row,
    );
    readFile('', { ...base, rows, newLocations: ['Garage box A', 'Garage box B'] });
    const notice = () =>
      (fixture.nativeElement as HTMLElement)
        .querySelector('.import-locations')
        ?.textContent?.replace(/\s+/g, ' ')
        .trim();

    expect(notice()).toBe('Creates 1 new location: Garage box A.');
    sheet.choose(rows[1], 'm11');
    fixture.detectChanges();
    expect(notice()).toBe('Creates 2 new locations: Garage box A, Garage box B.');

    click('Import 5 cards');
    const commit = http.expectOne('/api/collections/c1/import');
    expect(
      (commit.request.body as { lines: { location: string | null }[] }).lines.map(
        (l) => l.location,
      ),
    ).toEqual(['Garage box A', 'Garage box B']);
    commit.flush({ created: 2, updated: 0, unchanged: 0, copies: 5 });
  });

  it('shows no location notice when the file creates none', () => {
    readFile('', preview({ newLocations: [] }));
    expect((fixture.nativeElement as HTMLElement).querySelector('.import-locations')).toBeNull();
  });

  /** The row names drawn in one section, by the id of its heading (or the ready list). */
  const section = (selector: string) =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(`${selector} .import-row-name`),
    ).map((n) => n.textContent?.trim());

  it('puts each row in the section for what it needs, and no other', () => {
    readFile();

    expect(section('[aria-labelledby="import-choose"]')).toEqual(['Lightning Bolt']);
    expect(section('[aria-labelledby="import-missing"]')).toEqual(['Lightnig Bolt']);
    expect(section('[aria-labelledby="import-bad"]')).toEqual(['Lightning Bolt']);
    expect(section('.import-ready')).toEqual(['Sol Ring']);
    expect(text()).toContain('Choose a printing 1');
    expect(text()).toContain('Not found 1');
    expect(text()).toContain('Bad rows 1');
    expect(text()).not.toContain('And 0 more');
  });

  it('offers each source by name, and finding it out from the file first', () => {
    const picker = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.import-source .asm-btn',
    )!;
    expect(picker.textContent?.trim()).toBe('Find out from the file');
    picker.click();
    fixture.detectChanges();
    // The open menu is lifted to <body>, out of the sheet's element.
    const options = Array.from(document.querySelectorAll<HTMLButtonElement>('.app-menu-item'));
    expect(options.map((o) => o.textContent?.trim())).toEqual([
      'Find out from the file',
      'Full CSV',
      'ManaBox',
      'Moxfield',
      'Archidekt',
      'TCGplayer',
      'Text list (TXT)',
    ]);
    options[1].click();
    fixture.detectChanges();
    // This app's own export is the `csv` source (MtgEngine#338).
    expect(sheet.source).toBe('csv');
    expect(picker.textContent?.trim()).toBe('Full CSV');
    for (const [source, name] of [
      ['csv', 'Full CSV'],
      ['manabox', 'ManaBox'],
      ['archidekt', 'Archidekt'],
      ['tcgplayer', 'TCGplayer'],
    ] as const) {
      sheet.preview.set({ ...preview(), source });
      fixture.detectChanges();
      expect(text()).toContain(`${name} export.`);
    }
  });

  it('clears a stale error when a file is chosen', () => {
    click('Preview import');
    expect(text()).toContain('Choose a CSV or TXT file to import.');
    sheet.pickFile({ files: [new File(['x'], 'x.csv')] } as unknown as HTMLInputElement);
    fixture.detectChanges();
    expect(text()).not.toContain('Choose a CSV or TXT file to import.');
    expect(text()).toContain('x.csv');
  });

  it('sends one request while one is running, and stays on the step it is on', () => {
    sheet.pickFile({ files: [new File(['x'], 'x.csv')] } as unknown as HTMLInputElement);
    sheet.read();
    sheet.read();
    http.expectOne('/api/collections/c1/import/preview').flush(preview());
    fixture.detectChanges();

    sheet.commit();
    sheet.commit();
    sheet.back();
    sheet.close();
    expect(sheet.step()).toBe('preview');
    http
      .expectOne('/api/collections/c1/import')
      .flush({ created: 1, updated: 0, unchanged: 0, copies: 3 });
    expect(sheet.step()).toBe('done');
  });

  it('keeps the preview and says why when the import cannot be saved', () => {
    let imported = 0;
    sheet.imported.subscribe(() => imported++);
    readFile();
    click('Import 3 cards');
    expect(button('Importing…')?.getAttribute('aria-disabled')).toBe('true');
    http
      .expectOne('/api/collections/c1/import')
      .flush({ detail: 'The collection is full.' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();

    expect(text()).toContain('The collection is full.');
    expect(button('Import 3 cards')?.disabled).toBeFalse();
    expect(sheet.step()).toBe('preview');
    expect(imported).toBe(0);
  });

  it('leaves another kind of Undo on the banner when an import offers none', () => {
    const banner = TestBed.inject(CollectionUndoService);
    const earlier = {
      token: 'add',
      expires: Date.now() + 60_000,
      collections: ['c1'],
      kind: 'add',
      owner: 'liliana',
      label: 'Added a card.',
    };
    banner.show(earlier);
    readFile();
    click('Import 3 cards');
    http
      .expectOne('/api/collections/c1/import')
      .flush({ created: 1, updated: 0, unchanged: 0, copies: 3 });
    fixture.detectChanges();

    expect(banner.offer()).toBe(earlier);
    expect(button('Undo import')).toBeUndefined();
    banner.hide();
  });

  it('says the hour has passed instead of asking the server to undo', () => {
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
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date(sheet.offer()!.expires));
      click('Undo import');
    } finally {
      jasmine.clock().uninstall();
    }

    http.expectNone('/api/collections/undo/tok');
    expect(text()).toContain('The hour to undo this import has passed.');
    expect(button('Undo import')).toBeUndefined();
  });

  const counts = () =>
    (fixture.nativeElement as HTMLElement)
      .querySelector('.import-counts')
      ?.textContent?.replace(/\s+/g, ' ');
  const bolt = { ...m11, owned: { nonfoil: 4, foil: 2, etched: 0 } };
  const empty = { ...clb, owned: { nonfoil: 0, foil: 0, etched: 0 } };

  it('sums repeated lines, replaces selected finishes, and updates on changing or skipping a choice', () => {
    const row = importRow({
      line: 4,
      status: 'ambiguous',
      candidates: [bolt, empty],
      finish: 'foil',
    });
    readFile(
      '',
      preview({
        rows: [
          importRow({ match: bolt, quantity: 2 }),
          importRow({ match: bolt, quantity: 4, line: 3 }),
          row,
          importRow({ line: 5, status: 'invalid', match: bolt }),
        ],
      }),
    );
    expect(counts()).toContain('Now · 6 copies (4 regular, 2 foil)');
    expect(counts()).toContain('After · 8 copies (6 regular, 2 foil)');
    sheet.choose(row, 'm11');
    fixture.detectChanges();
    expect(counts()).toContain('After · 7 copies (6 regular, 1 foil)');
    sheet.choose(row, 'clb');
    fixture.detectChanges();
    expect(counts()).toContain('Now · 0 copies');
    expect(counts()).not.toContain('0 copies ()');
    expect(counts()).toContain('After · 1 copy (1 foil)');
    sheet.skip(row);
    fixture.detectChanges();
    expect(counts()).not.toContain('CLB');
    expect(counts()).toContain('After · 8 copies');
  });

  it('separates language and board, keeps etched and blocks only over-limit finish totals', () => {
    const side = { ...m11, owned: { nonfoil: 0, foil: 0, etched: 1 } };
    const row = importRow({ status: 'ambiguous', candidates: [bolt], line: 6 });
    readFile(
      '',
      preview({
        rows: [
          importRow({ match: bolt, quantity: 9999 }),
          importRow({ match: side, board: 'side', line: 3 }),
          importRow({ match: side, language: 'de', line: 4, finish: 'etched', quantity: 5 }),
          importRow({ match: bolt, finish: 'foil', line: 5, quantity: 2 }),
          row,
        ],
      }),
    );
    // The board by the name the rest of the app gives it, not its code (MtgEngine#414).
    expect(counts()).toContain('M11 #149 · EN · Sideboard');
    expect(counts()).toContain('After · 2 copies (1 regular, 1 etched)');
    expect(counts()).toContain('M11 #149 · DE · Main deck');
    expect(counts()).not.toMatch(/· (main|side)\b/);
    expect(counts()).toContain('After · 5 copies (5 etched)');
    expect(counts()).toContain('After · 10,001 copies');
    sheet.choose(row, 'm11');
    fixture.detectChanges();
    expect(counts()).toContain('9,999');
    expect(counts()).not.toContain('After · 10,002');
    expect(button('Import 10,008 cards')?.disabled).toBeTrue();
    sheet.commit();
    http.expectNone('/api/collections/c1/import');
    sheet.skip(row);
    fixture.detectChanges();
    expect(button('Import 10,007 cards')?.disabled).toBeFalse();
  });

  // The Mass Entry round trip (MtgEngine#416): 4 nonfoil and 2 foil come back as 6 nonfoil, which
  // sets nonfoil to 6. "Imported 6 cards" read as 6 added; the line gives the totals instead.
  it('says the totals before and after when counts were replaced, not copies added', () => {
    readFile('', preview({ rows: [importRow({ match: bolt, quantity: 6 })] }));
    click('Import 6 cards');
    http
      .expectOne('/api/collections/c1/import')
      .flush({ created: 0, updated: 1, unchanged: 0, copies: 6 });
    fixture.detectChanges();

    const lead = (fixture.nativeElement as HTMLElement)
      .querySelector('[data-step-focus]')!
      .textContent!.replace(/\s+/g, ' ')
      .trim();
    expect(lead).toBe('Saved 6 cards into Binder. Copies of these printings: 6 before, 8 now.');
  });

  it('gives no totals when any printing had no current count, and names one card in the singular', () => {
    readFile(
      '',
      preview({
        rows: [importRow({ match: bolt }), importRow({ match: m11, line: 3, language: 'de' })],
      }),
    );
    click('Import 2 cards');
    http
      .expectOne('/api/collections/c1/import')
      .flush({ created: 1, updated: 1, unchanged: 0, copies: 1 });
    fixture.detectChanges();

    expect(text()).toContain(
      'Saved 1 card into Binder. Each listed finish now holds the count from the file.',
    );
    expect(text()).not.toContain('before');
  });

  it('offers every group past 100 without rendering all at once', () => {
    const rows = Array.from({ length: 101 }, (_, i) =>
      importRow({
        line: i + 1,
        match: { ...empty, scryfallId: String(i), collectorNumber: String(i) },
      }),
    );
    const extra = importRow({ status: 'ambiguous', line: 102, candidates: [bolt] });
    readFile('', preview({ rows: [...rows, extra] }));
    expect(counts()).toContain('CLB #99');
    expect(counts()).not.toContain('CLB #100');
    expect(counts()).toContain('1–100');
    expect(counts()).toContain('Copy counts');
    expect(sheet.pageOptions()).toEqual([
      { value: '0', label: '1–100' },
      { value: '1', label: '101–101' },
    ]);
    sheet.countPage.set(1);
    fixture.detectChanges();
    expect(counts()).toContain('CLB #100');
    expect(counts()).not.toContain('CLB #99');
    expect(sheet.countRows().length).toBe(1);
    sheet.choose(extra, 'm11');
    expect(sheet.countPage()).toBe(0);
    sheet.countPage.set(1);
    sheet.skip(extra);
    expect(sheet.countPage()).toBe(0);
    sheet.countPage.set(1);
    click('Back');
    expect(sheet.countPage()).toBe(0);
  });

  it('accepts a legacy manual row with default language, board and no etched count', () => {
    readFile('', preview({ rows: [preview().rows[2]] }));
    fixWith(
      'Lightning Bolt',
      [{ scryfallId: 'm11', setCode: 'm11' }],
      [{ scryfallId: 'm11', quantity: 2, quantityFoil: 1 }],
    );
    expect(counts()).toContain('Now · 3 copies (2 regular, 1 foil)');
    expect(counts()).toContain('After · 2 copies (1 regular, 1 foil)');
  });

  it('omits missing collector numbers, avoids assuming zero on older servers and ignores unresolved rows', () => {
    readFile(
      '',
      preview({
        rows: [
          importRow({ match: { ...m11, collectorNumber: null } }),
          importRow({ match: clb, board: 'maybe', line: 7 }),
          preview().rows[1],
        ],
      }),
    );
    expect(counts()).toContain('M11 · EN · Main deck');
    expect(counts()).toContain('CLB #187 · EN · Maybeboard');
    expect(counts()).toContain('Counts unavailable');
    expect(counts()).not.toContain('After');
    expect(sheet.comparisons().length).toBe(2);
  });

  it('uses only the corrected printing in the same language and board', () => {
    readFile('', preview({ rows: [preview().rows[2]] }));
    fixWith(
      'Lightning Bolt',
      [
        { scryfallId: 'clb', setCode: 'clb' },
        { scryfallId: 'm11', setCode: 'm11' },
      ],
      [
        {
          scryfallId: 'm11',
          board: 'main',
          language: 'en',
          quantity: 4,
          quantityFoil: 2,
          quantityEtched: 3,
        },
        { scryfallId: 'm11', board: 'side', language: 'en', quantity: 7 },
        { scryfallId: 'm11', board: 'main', language: 'ja', quantity: 5 },
      ],
    );
    expect(counts()).toContain('Now · 9 copies (4 regular, 2 foil, 3 etched)');
    expect(counts()).toContain('After · 6 copies (1 regular, 2 foil, 3 etched)');
    expect(text()).not.toContain('Fix it, or it is skipped.');
    expect(text()).toContain('Matched to Lightning Bolt');
    sheet.choose(sheet.notFound()[0], 'clb');
    fixture.detectChanges();
    expect(counts()).toContain('Now · 0 copies');
    sheet.skip(sheet.notFound()[0]);
    fixture.detectChanges();
    expect(text()).toContain('Fix it, or it is skipped.');
  });

  it('keeps corrections usable when counts are unavailable and cancels old requests on Back', () => {
    readFile('', preview({ rows: [preview().rows[2]] }));
    fixWith('Lightning Bolt', [{ scryfallId: 'm11', setCode: 'm11' }], null);
    expect(counts()).toContain('Counts unavailable');
    expect(counts()).not.toContain('0 copies');
    expect(sheet.tally().ready).toBe(1);
    sheet.find(sheet.notFound()[0]);
    const req = http.expectOne((r) => r.url === '/api/cards/by-name');
    sheet.back();
    expect(req.cancelled).toBeTrue();
  });

  /** Opens the fix on the not-found row, types `name`, and answers the lookups. */
  function fixWith(
    name: string,
    printings: { scryfallId: string; setCode: string }[],
    rows: object[] | null = [],
  ) {
    click('Fix name');
    sheet.rename(sheet.notFound()[0], name);
    click('Find card');
    expect(button('Finding…')?.getAttribute('aria-disabled')).toBe('true');
    sheet.find(sheet.notFound()[0]);
    http
      .expectOne((r) => r.url === '/api/cards/by-name')
      .flush({ oracleId: 'bolt', name: 'Lightning Bolt' });
    fixture.detectChanges();
    // Still finding: the printings are the second half of the lookup.
    const lookup = http.expectOne('/api/collections/c1/rows');
    expect(lookup.request.body).toEqual(['bolt']);
    if (rows) lookup.flush(rows);
    else lookup.flush({}, { status: 503, statusText: 'Unavailable' });
    expect(button('Finding…')?.getAttribute('aria-disabled')).toBe('true');
    expect(sheet.fixes().get(4)?.candidates).toEqual([]);
    http
      .expectOne('/api/cards/bolt/printings')
      .flush(
        printings.map((p) => ({ ...p, setName: p.setCode.toUpperCase(), collectorNumber: '1' })),
      );
    fixture.detectChanges();
  }

  it('takes the catalogue spelling, and picks the only printing there is', () => {
    readFile();
    fixWith('lightning bolt', [{ scryfallId: 'p-2xm', setCode: '2xm' }]);

    expect(sheet.fixes().get(4)?.name).toBe('Lightning Bolt');
    expect(button('Find card')?.disabled).toBeFalse();
    expect(fixture.nativeElement.querySelector('.import-row-error')).toBeNull();
    expect(sheet.choices().get(4)?.scryfallId).toBe('p-2xm');
    expect(
      sheet
        .options()
        .get(4)
        ?.map((o) => o.value),
    ).toEqual(['p-2xm']);
  });

  it('drops the earlier pick while a new name is being found', () => {
    readFile();
    fixWith('Lightning Bolt', [{ scryfallId: 'p-2xm', setCode: '2xm' }]);
    expect(sheet.choices().has(4)).toBeTrue();

    click('Find card');
    expect(sheet.choices().has(4)).toBeFalse();
    http
      .expectOne((r) => r.url === '/api/cards/by-name')
      .flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(text()).toContain("Couldn't look up that name. Try again.");
    expect(text()).not.toContain('Check the spelling.');
  });

  it('asks for the spelling when no card has the name', () => {
    readFile();
    fixWith('Lightning Bolt', [{ scryfallId: 'p-2xm', setCode: '2xm' }]);

    click('Find card');
    http
      .expectOne((r) => r.url === '/api/cards/by-name')
      .flush({ title: 'Not Found', status: 404 }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    expect(text()).toContain('No card has this name. Check the spelling.');
  });

  it('forgets a choice for a printing the row does not offer', () => {
    readFile();
    const row = sheet.toChoose()[0];
    expect(
      sheet
        .options()
        .get(row.line)
        ?.map((o) => o.value),
    ).toEqual(['clb', 'm11']);
    sheet.choose(row, 'm11');
    sheet.choose(row, 'not-offered');
    expect(sheet.choices().has(row.line)).toBeFalse();
  });

  it('says what failed in its own words when the server gives no reason', () => {
    sheet.pickFile({ files: [new File(['x'], 'x.csv')] } as unknown as HTMLInputElement);
    sheet.read();
    http
      .expectOne('/api/collections/c1/import/preview')
      .flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(text()).toContain('The file could not be read. Please try again.');

    // A retry that works clears the message and starts from no choices.
    sheet.read();
    http.expectOne('/api/collections/c1/import/preview').flush(preview());
    fixture.detectChanges();
    expect(text()).not.toContain('The file could not be read.');
    sheet.choose(sheet.toChoose()[0], 'm11');
    sheet.back();
    sheet.read();
    http.expectOne('/api/collections/c1/import/preview').flush(preview());
    expect(sheet.choices().size).toBe(0);

    sheet.commit();
    http
      .expectOne('/api/collections/c1/import')
      .flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(text()).toContain('The import could not be saved. Please try again.');
    sheet.back();
    fixture.detectChanges();
    expect(text()).not.toContain('could not be saved');
  });

  it('leaves the choice open when no printing is the one the file named', () => {
    readFile();
    fixWith('Lightning Bolt', [
      { scryfallId: 'p-2xm', setCode: '2xm' },
      { scryfallId: 'p-clb', setCode: 'clb' },
    ]);
    expect(sheet.choices().has(4)).toBeFalse();
    expect(sheet.fixes().get(4)?.candidates.length).toBe(2);
    expect(text()).not.toContain('No printing of this card is in the catalogue.');
  });

  it('distinguishes failed printings from an empty catalogue and retries Find card', () => {
    readFile();
    click('Fix name');
    sheet.rename(sheet.notFound()[0], 'Lightning Bolt');
    const find = () => {
      click('Find card');
      http
        .expectOne('/api/cards/by-name?name=Lightning%20Bolt')
        .flush({ oracleId: 'bolt', name: 'Lightning Bolt' });
      const rows = http.expectOne('/api/collections/c1/rows');
      expect(rows.request.body).toEqual(['bolt']);
      rows.flush([]);
      return http.expectOne('/api/cards/bolt/printings');
    };
    const detail = "Printings didn't load. Try again.";
    find().flush({ detail }, { status: 502, statusText: 'Bad Gateway' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.import-row-error').textContent.trim()).toBe(
      detail,
    );
    expect(text()).not.toContain('No printing of this card is in the catalogue.');
    expect(sheet.choices().has(4)).toBeFalse();
    find().flush([
      { scryfallId: 'm11', setCode: 'm11', setName: 'Magic 2011', collectorNumber: '149' },
    ]);
    fixture.detectChanges();
    expect(text()).not.toContain(detail);
    expect(sheet.choices().get(4)?.scryfallId).toBe('m11');
  });

  // The counts answer last, by when another screen's retry has cleared the noted failure.
  for (const [name, status, detail, shown] of [
    [
      'the failure that came with the list',
      429,
      'Too many requests. Try again in 3 seconds.',
      'Too many requests. Try again in 3 seconds.',
    ],
    ['the standard words for a failure with none', 400, '', "Printings didn't load. Try again."],
  ] as const) {
    it(`keeps ${name} after a later lookup succeeds`, () => {
      readFile();
      click('Fix name');
      sheet.rename(sheet.notFound()[0], 'Lightning Bolt');
      click('Find card');
      http
        .expectOne('/api/cards/by-name?name=Lightning%20Bolt')
        .flush({ oracleId: 'bolt', name: 'Lightning Bolt' });
      const rows = http.expectOne('/api/collections/c1/rows');
      http.expectOne('/api/cards/bolt/printings').flush({ detail }, { status, statusText: 'x' });
      TestBed.inject(PrintingsService).get('bolt').subscribe();
      http.expectOne('/api/cards/bolt/printings').flush([{ ...m11, scryfallId: 'found' }]);
      expect(TestBed.inject(PrintingsService).failure('bolt')).toBeNull();
      rows.flush([]);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.import-row-error').textContent.trim()).toBe(
        shown,
      );
    });
  }

  it('says so when the catalogue holds no printing of the card', () => {
    readFile();
    fixWith('Lightning Bolt', []);
    expect(text()).toContain('No printing of this card is in the catalogue.');
    expect(sheet.choices().has(4)).toBeFalse();
  });

  it('commits the matched rows and the chosen printing, then offers an hour of undo', () => {
    let imported = 0;
    sheet.imported.subscribe(() => imported++);
    readFile();
    sheet.choose(sheet.toChoose()[0], 'm11');
    fixture.detectChanges();
    expect(text()).toContain('2 rows ready (5 cards).');

    click('Import 5 cards');
    const commit = http.expectOne('/api/collections/c1/import');
    expect(commit.request.body).toEqual({
      lines: [
        {
          scryfallId: 'clb',
          language: 'en',
          finish: 'nonfoil',
          quantity: 3,
          condition: null,
          ...NO_OWNER_FIELDS,
        },
        {
          scryfallId: 'm11',
          language: 'en',
          finish: 'foil',
          quantity: 2,
          condition: null,
          ...NO_OWNER_FIELDS,
        },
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
    // The preview had no current counts for these printings, so the line says what the import
    // did to each finish instead of a before and after (MtgEngine#416).
    expect(text()).toContain(
      'Saved 5 cards into Binder. Each listed finish now holds the count from the file.',
    );
    expect(text()).not.toContain('Imported');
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
    http.expectOne('/api/collections/c1/rows').flush([]);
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
    expect(text()).toContain('2 rows ready (4 cards).');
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
    expect(button('Reading file…')?.getAttribute('aria-disabled')).toBe('true');
    http
      .expectOne('/api/collections/c1/import/preview')
      .flush({ detail: 'The file has no header row.' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();

    expect(text()).toContain('The file has no header row.');
    expect(text()).toContain('x.csv');
    expect(button('Preview import')?.hasAttribute('aria-disabled')).toBeFalse();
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

  const pressEscape = () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    fixture.detectChanges();
  };
  const smallFile = () =>
    sheet.pickFile({ files: [new File(['x'], 'x.csv')] } as unknown as HTMLInputElement);
  const closeButton = () =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.modal-close-btn')!;

  it('closes on Escape, dropping a preview in flight, but not while an import is saving', () => {
    let closed = 0;
    sheet.closed.subscribe(() => closed++);
    smallFile();
    sheet.read();
    const pending = http.expectOne('/api/collections/c1/import/preview');

    pressEscape();

    expect(closed).toBe(1);
    expect(pending.cancelled).toBeTrue();
    expect(sheet.reading()).toBeFalse();

    readFile();
    click('Import 3 cards');
    pressEscape();
    expect(closed).toBe(1);
    http
      .expectOne('/api/collections/c1/import')
      .flush({ created: 1, updated: 0, unchanged: 0, copies: 3 });
  });

  it('closes only the printing picker on Escape, and keeps the preview', () => {
    let closed = 0;
    sheet.closed.subscribe(() => closed++);
    readFile();
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('[aria-labelledby="import-choose"] .asm-btn')!
      .click();
    fixture.detectChanges();
    expect(document.querySelector('.app-menu-item:not([data-leaving] *)'))
      .withContext('menu open')
      .toBeTruthy();

    pressEscape();

    expect(document.querySelector('.app-menu-item:not([data-leaving] *)'))
      .withContext('menu closed')
      .toBeNull();
    expect(closed).toBe(0);
    expect(sheet.step()).toBe('preview');
    expect(text()).toContain('Lightnig Bolt');

    // An Escape a layer above the sheet already used, whichever listener heard it first.
    const handled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    handled.preventDefault();
    sheet.escape(handled);
    expect(closed).toBe(0);

    pressEscape();
    expect(closed).toBe(1);
  });

  it('refuses a file over 2 MB before sending it, and says so as soon as it is chosen', () => {
    sheet.pickFile({
      files: [new File([new Uint8Array(IMPORT_MAX_FILE_BYTES + 1)], 'big.csv')],
    } as unknown as HTMLInputElement);
    fixture.detectChanges();
    expect(text()).toContain('The file is larger than 2 MB. Split it and import each part.');

    click('Preview import');

    http.expectNone('/api/collections/c1/import/preview');
    expect(text()).toContain('The file is larger than 2 MB. Split it and import each part.');
    expect(button('Preview import')?.hasAttribute('aria-disabled')).toBeFalse();
    expect(button('Cancel')?.disabled).toBeFalse();
  });

  it('keeps Cancel and Close live while a file is read, and Cancel drops the request', () => {
    let closed = 0;
    sheet.closed.subscribe(() => closed++);
    smallFile();
    fixture.detectChanges();
    click('Preview import');
    const pending = http.expectOne('/api/collections/c1/import/preview');
    expect(button('Reading file…')?.getAttribute('aria-disabled')).toBe('true');
    expect(closeButton().disabled).toBeFalse();

    click('Cancel');

    expect(pending.cancelled).toBeTrue();
    expect(closed).toBe(1);
  });

  it('stops waiting for a preview that never answers, and frees the sheet', fakeAsync(() => {
    smallFile();
    fixture.detectChanges();
    click('Preview import');
    const pending = http.expectOne('/api/collections/c1/import/preview');

    tick(IMPORT_PREVIEW_TIMEOUT_MS - 1);
    expect(pending.cancelled).toBeFalse();
    tick(1);
    fixture.detectChanges();

    expect(pending.cancelled).toBeTrue();
    expect(text()).toContain('The server did not answer in time. Please try again.');
    expect(button('Preview import')?.hasAttribute('aria-disabled')).toBeFalse();
    expect(closeButton().disabled).toBeFalse();
  }));

  it('forgets the file and the error when the file picker is cancelled', () => {
    sheet.pickFile({
      files: [new File([new Uint8Array(IMPORT_MAX_FILE_BYTES + 1)], 'big.csv')],
    } as unknown as HTMLInputElement);
    sheet.pickFile({ files: null } as unknown as HTMLInputElement);
    fixture.detectChanges();

    expect(sheet.file()).toBeNull();
    expect(sheet.error()).toBe('');
    expect(text()).toContain('Choose CSV or TXT file');
  });

  it('drops a preview in flight when the sheet is taken down', () => {
    smallFile();
    sheet.read();
    const pending = http.expectOne('/api/collections/c1/import/preview');

    fixture.destroy();

    expect(pending.cancelled).toBeTrue();
  });

  it('takes an Undo answer that comes after the sheet closed without drawing it', fakeAsync(() => {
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
    fixture.destroy();

    // Drawing a destroyed view throws; the throw would surface from the timer queue here.
    http.expectOne('/api/collections/undo/tok').flush(null);
    expect(() => flush()).not.toThrow();
  }));

  it('opens no name editor from an earlier preview after Back and a second file', () => {
    readFile();
    click('Fix name');
    sheet.rename(sheet.notFound()[0], 'Lightning Blot');
    expect(fixture.nativeElement.querySelector('.import-fix input')).not.toBeNull();

    click('Back');
    readFile();

    expect(sheet.fixes().size).toBe(0);
    expect(fixture.nativeElement.querySelector('.import-fix')).toBeNull();
    expect(button('Fix name')).toBeTruthy();
  });

  it('keeps focus on Preview while the file is read, and refuses a second press', () => {
    smallFile();
    fixture.detectChanges();
    const previewButton = button('Preview import')!;
    previewButton.focus();

    previewButton.click();
    fixture.detectChanges();

    expect(document.activeElement).toBe(previewButton);
    expect(previewButton.textContent?.trim()).toBe('Reading file…');
    expect(previewButton.getAttribute('aria-disabled')).toBe('true');
    previewButton.click();
    http.expectOne('/api/collections/c1/import/preview').flush(preview());
  });

  it("moves focus to the new step's status line after preview, import and undo", () => {
    const focused = () => document.activeElement as HTMLElement;
    readFile();
    expect(focused().classList).toContain('import-summary');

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
    expect(focused().textContent).toContain('Saved 3 cards into Binder.');

    click('Undo import');
    http.expectOne('/api/collections/undo/tok').flush(null);
    expect(focused().textContent).toContain('The import was undone.');
  });

  describe('finishes (MtgEngine#998)', () => {
    const el = () => fixture.nativeElement as HTMLElement;
    const summary = () => el().querySelector('.import-summary')!.textContent!.replace(/\s+/g, ' ');
    const given = (line: number, finish: 'nonfoil' | 'foil' | 'etched', assumed = true) => ({
      ...importRow({ line, finish, match: importPrinting('p' + line, 'clb', String(line)) }),
      finishAssumed: assumed,
    });
    const only = (rows: ReturnType<typeof importRow>[]) =>
      readFile('', preview({ source: 'text', rows }));
    const printing = (id: string, setCode: string, finishes: string[]) => ({
      scryfallId: id,
      setCode,
      setName: setCode.toUpperCase() + ' set',
      collectorNumber: '1',
      finishes,
    });
    const unmatched = (over: Partial<CollectionImportRowDto> = {}) =>
      importRow({
        line: 4,
        status: 'unmatched',
        name: 'Lightnig Bolt',
        reason: 'No card has this name.',
        oracleId: null,
        ...over,
      });
    const findBolt = (printings: ReturnType<typeof printing>[]) => {
      click('Fix name');
      click('Find card');
      http
        .expectOne((r) => r.url === '/api/cards/by-name')
        .flush({ oracleId: 'bolt', name: 'Lightning Bolt' });
      http.expectOne('/api/collections/c1/rows').flush([]);
      http.expectOne('/api/cards/bolt/printings').flush(printings);
      fixture.detectChanges();
    };
    const offered = () => (sheet.options().get(4) ?? []).map((o) => o.label);

    it('names every assumed finish with its number', () => {
      only([given(2, 'nonfoil'), given(3, 'nonfoil'), given(4, 'foil'), given(5, 'etched')]);
      expect(summary()).toContain('No finish given: 2 regular, 1 foil, 1 etched.');
    });

    it('names a single assumed finish, and says nothing for stated finishes', () => {
      only([given(2, 'foil'), given(3, 'foil'), given(4, 'nonfoil', false)]);
      expect(summary()).toContain('No finish given: 2 foil.');
      expect(summary()).not.toContain('regular');
    });

    it('says regular where the server says nonfoil', () => {
      only([
        importRow({
          line: 2,
          status: 'invalid',
          reason: "This printing doesn't come in nonfoil.",
        }),
      ]);
      expect(text()).toContain("This printing doesn't come in regular.");
      expect(text()).not.toContain('nonfoil');
    });

    it('leaves out Fix name printings that lack the stated finish', () => {
      only([unmatched({ finish: 'foil' })]);
      findBolt([printing('a', 'aaa', ['nonfoil']), printing('b', 'bbb', ['nonfoil', 'foil'])]);
      expect(offered()).toEqual(['BBB #1 · BBB set']);
      // The only other printing was left out, so nothing is picked for the reader.
      expect(sheet.choices().has(4)).toBeFalse();
    });

    it('says so when no printing comes in the stated finish', () => {
      only([unmatched({ finish: 'etched' })]);
      findBolt([printing('a', 'aaa', ['nonfoil']), printing('b', 'bbb', ['foil'])]);
      expect(offered()).toEqual([]);
      expect(text()).toContain(
        'No printing of this card comes in etched. Change the finish in the file and import it again.',
      );
    });

    it('counts a picked foil-only printing as foil when the file gave no finish', () => {
      only([{ ...unmatched(), finishAssumed: true }]);
      findBolt([printing('a', 'aaa', ['foil']), printing('b', 'bbb', ['nonfoil', 'foil'])]);
      expect(offered()).toEqual(['AAA #1 · AAA set · counts as foil', 'BBB #1 · BBB set']);

      sheet.choose(sheet.notFound()[0], 'a');
      fixture.detectChanges();
      expect(text()).toContain('Matched to Lightning Bolt. Finish not given; counted as foil.');
      expect(text()).toContain('Line 4 · 1× foil');
      expect(summary()).toContain('No finish given: 1 foil.');
      expect(counts()).toContain('After · 1 copy (1 foil)');
      click('Import 1 card');
      const commit = http.expectOne('/api/collections/c1/import');
      expect(commit.request.body.lines[0].finish).toBe('foil');
      commit.flush({ created: 1, updated: 0, unchanged: 0, copies: 1 });
    });

    const refuse = (detail: string) => {
      click(
        Array.from(el().querySelectorAll('.import-actions button'))
          .map((b) => b.textContent!.trim())
          .find((label) => label.startsWith('Import '))!,
      );
      http
        .expectOne('/api/collections/c1/import')
        .flush({ detail }, { status: 400, statusText: 'Bad Request' });
      fixture.detectChanges();
    };
    const row = (line: number) => el().querySelector<HTMLElement>('[data-line="' + line + '"]')!;

    it('takes the reader to a refused ready row, and leaves it out on request', () => {
      const rows = [given(2, 'nonfoil'), given(3, 'nonfoil')];
      rows[1].match = { ...rows[1].match!, name: 'Sol Ring', setCode: 'pfdn' };
      only(rows);
      refuse("Sol Ring (PFDN 3) doesn't come in nonfoil.");

      expect(document.activeElement).toBe(row(3));
      expect(row(3).textContent!.replace(/\s+/g, ' ')).toContain(
        "Doesn't come in regular. Leave it out, or fix the file.",
      );
      expect(row(2).textContent).not.toContain("Doesn't come in");
      expect(footer()).toBe('Nothing imported. See line 3.');

      row(3).querySelector('button')!.click();
      fixture.detectChanges();
      expect(row(3)).toBeNull();
      expect(el().querySelector('.import-error')).toBeNull();
      expect(summary()).toContain('Skipped: 1 left out.');
      click('Import 1 card');
      const commit = http.expectOne('/api/collections/c1/import');
      expect(commit.request.body.lines.map((l: { scryfallId: string }) => l.scryfallId)).toEqual([
        'p2',
      ]);
      commit.flush({ created: 1, updated: 0, unchanged: 0, copies: 1 });
    });

    it('draws a refused ready row that lies past the first hundred', () => {
      const rows = Array.from({ length: 300 }, (_, i) => given(i + 2, 'nonfoil'));
      only(rows);
      expect(row(250)).toBeNull();
      refuse("Lightning Bolt (CLB 250) doesn't come in nonfoil.");
      expect(document.activeElement).toBe(row(250));
    });

    it('tells the reader to choose again for a refused picked printing', () => {
      const pick = importRow({
        line: 7,
        status: 'ambiguous',
        reason: 'Choose which printing.',
        candidates: [clb, m11],
        finish: 'foil',
      });
      only([pick]);
      sheet.choose(pick, 'm11');
      fixture.detectChanges();
      refuse("Lightning Bolt (M11 149) doesn't come in foil.");

      expect(document.activeElement).toBe(row(7));
      expect(row(7).textContent!.replace(/\s+/g, ' ')).toContain(
        "Doesn't come in foil. Choose another printing or skip it.",
      );
      sheet.skip(pick);
      fixture.detectChanges();
      expect(row(7).textContent).not.toContain("Doesn't come in");
      expect(el().querySelector('.import-error')).toBeNull();
    });

    const footer = () =>
      el().querySelector('.import-error')?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const flushDom = () => fixture.detectChanges();
    const leave = (line: number) => {
      row(line).querySelector('button')!.click();
      flushDom();
    };
    /** Ready rows of one regular printing, so one refusal names them all. */
    const sameRegular = (lines: number[]) =>
      lines.map((line) => ({ ...given(line, 'nonfoil'), match: importPrinting('p', 'clb', '7') }));
    const refuseSame = () => refuse("Lightning Bolt (CLB 7) doesn't come in nonfoil.");

    it('follows the refused rows that are left after each Leave out', () => {
      only([...sameRegular([2, 4, 5]), given(3, 'foil')]);
      refuseSame();
      expect(document.activeElement).toBe(row(2));
      expect(footer()).toBe('Nothing imported. 3 rows need a change, from line 2.');

      leave(2);
      expect(document.activeElement).toBe(row(4));
      expect(footer()).toBe('Nothing imported. 2 rows need a change, from line 4.');
      leave(4);
      expect(document.activeElement).toBe(row(5));
      expect(footer()).toBe('Nothing imported. See line 5.');
      leave(5);
      expect(document.activeElement!.classList).toContain('import-summary');
      expect(footer()).toBeNull();
    });

    it('keeps the footer to one short line when 300 rows are refused', () => {
      only(sameRegular(Array.from({ length: 300 }, (_, i) => i + 2)));
      refuseSame();
      expect(footer()).toBe('Nothing imported. 300 rows need a change, from line 2.');
    });

    it('marks only the refused finish of a printing', () => {
      const [regular] = sameRegular([2]);
      only([regular, { ...regular, line: 3, finish: 'foil' }]);
      refuseSame();
      expect(footer()).toBe('Nothing imported. See line 2.');
      expect(row(3).textContent).not.toContain("Doesn't come in");
    });

    it('does not say a refused row is counted as the finish it does not come in', () => {
      only(
        sameRegular([2, 3]).map((r) => ({ ...r, reason: 'Finish not given; counted as regular.' })),
      );
      expect(row(2).textContent).toContain('counted as regular');
      refuseSame();
      expect(row(2).textContent).not.toContain('counted as');
      leave(2);
      expect(row(3).textContent).not.toContain('counted as');
    });

    const picks = () =>
      [7, 8, 9].map((line) =>
        importRow({
          line,
          status: 'ambiguous',
          reason: 'Choose which printing. Finish not given; counted as foil.',
          candidates: [clb, m11],
          finish: 'foil',
        }),
      );
    const refusePicks = (lines = [7, 8, 9]) => {
      const rows = picks();
      only([...rows, { ...rows[0], line: 10 }]);
      for (const r of sheet.toChoose()) sheet.choose(r, r.line === 10 ? 'clb' : 'm11');
      flushDom();
      refuse("Lightning Bolt (M11 149) doesn't come in foil.");
      expect(footer()).toBe(`Nothing imported. ${lines.length} rows need a change, from line 7.`);
    };
    const open = (line: number) => sheet.toChoose().find((r) => r.line === line)!;
    const marked = () =>
      Array.from(el().querySelectorAll('.is-refused')).map((r) =>
        Number(r.getAttribute('data-line')),
      );

    it('keeps the other marks when a refused row is skipped, and goes to the next', () => {
      refusePicks();
      expect(row(7).textContent).not.toContain('counted as');

      sheet.skip(open(8));
      flushDom();
      expect(marked()).toEqual([7, 9]);
      expect(document.activeElement).toBe(row(7));
      expect(footer()).toBe('Nothing imported. 2 rows need a change, from line 7.');

      sheet.skip(open(9));
      flushDom();
      expect(document.activeElement).toBe(row(7));
      expect(footer()).toBe('Nothing imported. See line 7.');
      sheet.skip(open(7));
      flushDom();
      expect(document.activeElement!.classList).toContain('import-summary');
      expect(footer()).toBeNull();
    });

    it('keeps the other marks when a refused row gets another printing, and goes to the next', () => {
      refusePicks();

      sheet.choose(open(7), 'clb');
      flushDom();
      expect(marked()).toEqual([8, 9]);
      expect(document.activeElement).toBe(row(8));
      expect(footer()).toBe('Nothing imported. 2 rows need a change, from line 8.');
      sheet.choose(open(8), 'clb');
      flushDom();
      expect(document.activeElement).toBe(row(9));
      expect(footer()).toBe('Nothing imported. See line 9.');
      sheet.choose(open(9), 'clb');
      flushDom();
      expect(document.activeElement!.classList).toContain('import-summary');
    });

    it('stays on a row that was not refused when it is skipped, with the marks kept', () => {
      refusePicks();
      sheet.skip(open(10));
      flushDom();
      expect(marked()).toEqual([7, 8, 9]);
      expect(document.activeElement).toBe(row(10));
      expect(footer()).toBe('Nothing imported. 3 rows need a change, from line 7.');
    });

    it('asks for another file when the only row is left out', () => {
      only(sameRegular([2]));
      refuseSame();
      leave(2);
      expect(text()).toContain('Nothing to import. Go back and pick another file.');
      expect(text()).not.toContain('Choose a printing for a row');
    });

    it('leaves the parts that are zero out of the summary', () => {
      only([importRow({ line: 2, status: 'invalid', reason: 'The line names no card.' })]);
      expect(summary().trim()).toBe('Text list. Skipped: 1 bad.');
      expect(text()).toContain('Nothing to import. Go back and pick another file.');
    });

    it('says nothing about a finish for a card it did not find', () => {
      only([
        { ...unmatched(), reason: 'No card has this name. Finish not given; counted as regular.' },
      ]);
      expect(text()).toContain('No card has this name. Fix it, or it is skipped.');
      expect(text()).not.toContain('counted as');
    });

    describe('refused lines the API lists (MtgEngine#1023)', () => {
      type Finish = 'nonfoil' | 'foil' | 'etched';
      /** The answer as AiExceptionHandler writes it: the sentence, the lines and their total. */
      const refusedBody = (indexes: number[], count = indexes.length) => ({
        title: 'Invalid request',
        status: 400,
        detail:
          count === 1
            ? "Wastes (CMM 1056) doesn't come in nonfoil."
            : `${count} lines can't be imported. First: Wastes (CMM 1056) doesn't come in nonfoil.`,
        refusedLines: indexes.map((index) => ({
          index,
          scryfallId: 'p' + index,
          finish: 'nonfoil',
          finishes: ['foil'],
        })),
        refusedLineCount: count,
      });
      const press = () =>
        click(
          Array.from(el().querySelectorAll('.import-actions button'))
            .map((b) => b.textContent!.trim())
            .find((label) => label.startsWith('Import '))!,
        );
      const answer = (body: unknown, status = 400) => {
        press();
        const request = http.expectOne('/api/collections/c1/import');
        request.flush(body as object, { status, statusText: 'x' });
        fixture.detectChanges();
        return request.request.body.lines as { scryfallId: string }[];
      };
      const marks = () =>
        Array.from(el().querySelectorAll('.is-refused'))
          .map((r) => Number(r.getAttribute('data-line')))
          .sort((a, b) => a - b);
      const why = (line: number) =>
        row(line).querySelector('.import-row-error')!.textContent!.trim();
      const rowsOf = (finishes: Finish[]) => finishes.map((f, i) => given(i + 1, f));

      it('marks every refused line, each with its own finish, and opens their group', () => {
        const finishes: Finish[] = Array(12).fill('nonfoil');
        finishes[4] = 'etched';
        finishes[7] = 'foil';
        only(rowsOf(finishes));
        const group = el().querySelector<HTMLDetailsElement>('.import-ready')!;
        expect(group.open).toBeFalse();

        answer(refusedBody([2, 4, 7]));

        expect(marks()).toEqual([3, 5, 8]);
        expect([3, 5, 8].map(why)).toEqual([
          "Doesn't come in regular. Leave it out, or fix the file.",
          "Doesn't come in etched. Leave it out, or fix the file.",
          "Doesn't come in foil. Leave it out, or fix the file.",
        ]);
        expect(footer()).toBe('Nothing imported. 3 rows need a change, from line 3.');
        expect(document.activeElement).toBe(row(3));
        expect(group.open).toBeTrue();
      });

      // MtgEngine#1070: the API names why each line is refused.
      it('words each line by its reason, and keeps it through Leave out and Undo', () => {
        const pick = importRow({ line: 4, status: 'ambiguous', candidates: [clb, m11] });
        only([given(1, 'foil'), given(2, 'nonfoil'), given(3, 'etched'), pick]);
        sheet.choose(pick, 'm11');
        flushDom();
        const body = refusedBody([0, 1, 2, 3]);
        const reasons = ['tags', 'finish', undefined, 'tags'];
        body.refusedLines = body.refusedLines.map((l, i) => ({ ...l, reason: reasons[i] }));
        answer(body);

        const tags = 'Your copy has over 20 tags, too many for a new finish.';
        const said = [
          `${tags} Leave it out, or remove some tags first.`,
          "Doesn't come in regular. Leave it out, or fix the file.",
          "Doesn't come in etched. Leave it out, or fix the file.",
        ];
        expect([1, 2, 3].map(why)).toEqual(said);
        expect(why(4)).toBe(`${tags} Choose another printing or skip it.`);

        click('Leave out 4');
        click('Undo');
        expect([1, 2, 3].map(why)).toEqual(said);
      });

      it('does not blame the finish for a reason it does not know', () => {
        const pick = importRow({ line: 2, status: 'ambiguous', candidates: [clb, m11] });
        only([given(1, 'foil'), pick]);
        sheet.choose(pick, 'm11');
        flushDom();
        const body = refusedBody([0, 1]);
        body.refusedLines = body.refusedLines.map((l) => ({ ...l, reason: 'locked' }));
        answer(body);

        const refused = 'The import did not accept this row.';
        expect(why(1)).toBe(`${refused} Leave it out, or fix the file.`);
        expect(why(2)).toBe(`${refused} Choose another printing or skip it.`);
      });

      it('reads an index as the place in the sent lines, past skipped, bad and left out rows', () => {
        only([
          importRow({ line: 1, status: 'ambiguous', candidates: [clb, m11] }),
          importRow({ line: 2, status: 'invalid', match: clb }),
          given(3, 'nonfoil'),
          given(4, 'nonfoil'),
          given(5, 'nonfoil'),
          given(6, 'nonfoil'),
        ]);
        answer(refusedBody([1, 3]));
        expect(marks()).toEqual([4, 6]);

        leave(4);
        expect(marks()).toEqual([6]);
        const sent = answer(refusedBody([1]));
        expect(sent.map((l) => l.scryfallId)).toEqual(['p3', 'p5', 'p6']);
        expect(marks()).toEqual([5]);
        expect(footer()).toBe('Nothing imported. See line 5.');
        expect(document.activeElement).toBe(row(5));
      });

      it('counts every refused line when the API lists only the first 500', () => {
        const rows = Array.from({ length: 501 }, (_, i) => given(i + 1, 'nonfoil'));
        only(rows);
        answer(
          refusedBody(
            Array.from({ length: 500 }, (_, i) => i),
            501,
          ),
        );
        expect(marks().length).toBe(500);
        expect(footer()).toBe('Nothing imported. 500 of 501 rows marked.');
      });

      it('counts down the marked rows, then says how many more there are', () => {
        only([given(1, 'nonfoil'), given(2, 'nonfoil'), given(3, 'nonfoil')]);
        answer(refusedBody([0, 1], 4));
        expect(footer()).toBe('Nothing imported. 2 of 4 rows marked.');
        leave(1);
        expect(footer()).toBe('Nothing imported. 1 of 3 rows marked.');
        leave(2);
        expect(footer()).toBe(
          'Nothing imported. 2 more rows need a change. Import again to see them.',
        );
        expect(document.activeElement!.classList).toContain('import-summary');
        // The next Import is a new answer: the old total goes with it.
        press();
        expect(footer()).toBeNull();
        http
          .expectOne('/api/collections/c1/import')
          .flush({ created: 1, updated: 0, unchanged: 0, copies: 1 });
      });

      it('words one unmarked line in the singular', () => {
        only([given(1, 'nonfoil'), given(2, 'nonfoil')]);
        answer(refusedBody([0], 2));
        leave(1);
        expect(footer()).toBe(
          'Nothing imported. 1 more row needs a change. Import again to see it.',
        );
      });

      it('takes the mark off a row the reader chooses again, and keeps the rest', () => {
        const pick = (line: number) =>
          importRow({
            line,
            status: 'ambiguous',
            reason: 'Choose which printing.',
            candidates: [clb, m11],
            finish: 'foil',
          });
        only([pick(7), pick(8)]);
        for (const r of sheet.toChoose()) sheet.choose(r, 'm11');
        flushDom();
        answer(refusedBody([0, 1]));
        expect(marks()).toEqual([7, 8]);
        expect(why(7)).toBe("Doesn't come in foil. Choose another printing or skip it.");

        sheet.choose(sheet.toChoose()[0], 'clb');
        flushDom();
        expect(marks()).toEqual([8]);
        expect(document.activeElement).toBe(row(8));
      });

      it('marks the right rows again after "Preview again"', () => {
        const rows = [1, 2, 3].map((line) => given(line, 'nonfoil'));
        only(rows);
        answer(refusedBody([0]));
        leave(1);
        answer({ detail: 'Preview the file again.' }, 409);
        click('Preview again');
        http
          .expectOne('/api/collections/c1/import/preview')
          .flush(preview({ source: 'text', rows }));
        fixture.detectChanges();
        expect(marks()).toEqual([]);

        answer(refusedBody([1]));
        expect(marks()).toEqual([3]);
      });

      // Odd or empty fields: the sentence is all there is, so it is read as before.
      const odd: [string, object][] = [
        ['not a list', { refusedLines: 'x', refusedLineCount: 3 }],
        ['an empty list', { refusedLines: [], refusedLineCount: 0 }],
        ['a null entry', { refusedLines: [null] }],
        ['an index that names no line', { refusedLines: [{ index: 9 }, { index: -1 }] }],
        ['an index that is not a number', { refusedLines: [{ index: 'length' }, { index: '0' }] }],
        ['no index', { refusedLines: [{}] }],
      ];
      for (const [name, fields] of odd) {
        it(`shows the server's sentence and marks nothing for ${name}`, () => {
          only([given(1, 'nonfoil')]);
          answer({ detail: 'Something the client cannot read.', ...fields });
          expect(marks()).toEqual([]);
          expect(footer()).toBe('Something the client cannot read.');
        });
      }

      it('falls back to the sentence when no listed line can be read', () => {
        only([{ ...given(1, 'nonfoil'), match: importPrinting('p', 'cmm', '1056') }]);
        answer({ ...refusedBody([]), refusedLines: [{ index: 'x' }] });
        expect(marks()).toEqual([1]);
      });

      it('takes no total from a count that is not a whole number or is too small', () => {
        only([given(1, 'nonfoil'), given(2, 'nonfoil')]);
        answer({ ...refusedBody([0]), refusedLineCount: 'many' });
        expect(footer()).toBe('Nothing imported. See line 1.');
        answer({ ...refusedBody([0, 1]), refusedLineCount: 1 });
        expect(footer()).toBe('Nothing imported. 2 rows need a change, from line 1.');
      });

      it('keeps the sheet when the answer has no body', () => {
        only([given(1, 'nonfoil')]);
        answer(null, 500);
        expect(marks()).toEqual([]);
        expect(footer()).toBe('The import could not be saved. Please try again.');
      });
    });
  });

  describe('a binder that changed after the preview (#997)', () => {
    const counts = (nonfoil: number) => ({ nonfoil, foil: 0, etched: 0 });
    const read = (now: number) => {
      const ring = { ...clb, name: 'Sol Ring', owned: counts(now) };
      const choices = [clb, m11].map((p) => ({ ...p, owned: counts(now) }));
      return preview({
        rows: [
          importRow({ line: 2, name: 'Sol Ring', match: ring, quantity: 3 }),
          importRow({ line: 3, status: 'ambiguous', candidates: choices, quantity: 2 }),
          importRow({ line: 4, status: 'unmatched', name: 'Lightnig Bolt', oracleId: null }),
        ],
      });
    };
    const commit = () => {
      click('Import 5 cards');
      return http.expectOne('/api/collections/c1/import');
    };
    const refuse = (detail = 'Preview the file again.') => {
      commit().flush({ detail }, { status: 409, statusText: 'Conflict' });
      fixture.detectChanges();
    };
    const previewAgain = () => {
      click('Preview again');
      return http.expectOne('/api/collections/c1/import/preview');
    };
    const sentSeen = () => {
      const request = commit();
      const lines = request.request.body.lines as { scryfallId: string; seen?: unknown }[];
      const sent = lines.map((l) => [l.scryfallId, l.seen]);
      request.flush({ created: 0, updated: 2, unchanged: 0, copies: 5 });
      fixture.detectChanges();
      return sent;
    };

    it('sends each line the counts the preview showed', () => {
      readFile('', read(4));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      expect(sentSeen()).toEqual([
        ['clb', counts(4)],
        ['m11', counts(4)],
      ]);
    });

    it('offers to read the file again, keeps the choices, and sends the new counts', () => {
      readFile('', read(4));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse();
      expect(text()).toContain('Preview the file again.');
      expect(button('Import 5 cards')).toBeUndefined();

      const request = previewAgain();
      expect((request.request.body.get('file') as File).name).toBe('export.csv');
      expect(button('Reading file…')?.getAttribute('aria-disabled')).toBe('true');
      request.flush(read(6));
      fixture.detectChanges();

      expect(text()).not.toContain('Preview the file again.');
      expect(text()).toContain('Counts updated. Check them, then import.');
      expect(document.activeElement?.textContent?.trim()).toBe('Import 5 cards');
      expect(sentSeen()).toEqual([
        ['clb', counts(6)],
        ['m11', counts(6)],
      ]);
    });

    it('reads the counts of a fixed name again too', () => {
      readFile('', read(4));
      click('Fix name');
      sheet.rename(sheet.notFound()[0], 'Lightning Bolt');
      click('Find card');
      http
        .expectOne((r) => r.url === '/api/cards/by-name')
        .flush({ oracleId: 'bolt', name: 'Lightning Bolt' });
      const owned = (quantity: number) => [
        { id: 'x', scryfallId: 'p-m11', quantity, quantityFoil: 0 },
      ];
      http.expectOne('/api/collections/c1/rows').flush(owned(1));
      http
        .expectOne('/api/cards/bolt/printings')
        .flush([{ scryfallId: 'p-m11', setCode: 'm11', setName: 'Magic 2011' }]);
      fixture.detectChanges();
      click('Import 4 cards');
      http
        .expectOne('/api/collections/c1/import')
        .flush({ detail: 'Preview the file again.' }, { status: 409, statusText: 'Conflict' });
      fixture.detectChanges();

      previewAgain().flush(read(4));
      const rows = http.expectOne('/api/collections/c1/rows');
      expect(rows.request.body).toEqual(['bolt']);
      rows.flush(owned(9));
      fixture.detectChanges();

      expect(sheet.choices().get(4)?.scryfallId).toBe('p-m11');
      click('Import 4 cards');
      const request = http.expectOne('/api/collections/c1/import');
      expect(request.request.body.lines[1].seen).toEqual(counts(9));
      request.flush({ created: 0, updated: 2, unchanged: 0, copies: 4 });
    });

    it('keeps the choices and the button when reading again fails', () => {
      readFile('', read(4));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse();
      previewAgain().flush({}, { status: 500, statusText: 'Down' });
      fixture.detectChanges();

      expect(sheet.choices().get(3)?.scryfallId).toBe('m11');
      expect(button('Preview again')).toBeDefined();
      expect(fixture.nativeElement.querySelector('.import-error')).not.toBeNull();
      previewAgain().flush(read(4));
    });

    it('drops the old refusal while the file is read again', () => {
      readFile('', read(4));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse();
      const request = previewAgain();
      expect(fixture.nativeElement.querySelector('.import-error')).toBeNull();
      request.flush(read(4));
    });

    it('asks for the counts of more than 100 fixed names in groups of 100', () => {
      readFile('', read(4));
      const candidates = Array.from({ length: 101 }, (_, i) => ({ ...clb, oracleId: 'o' + i }));
      sheet.fixes.set(new Map([[4, { name: 'x', busy: false, error: '', candidates }]]));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse();
      previewAgain().flush(read(4));
      const asked = http.match('/api/collections/c1/rows');
      expect(asked.map((r) => r.request.body.length)).toEqual([100, 1]);
      asked.forEach((r) => r.flush([]));
      fixture.detectChanges();
      expect(text()).toContain('Counts updated.');
    });

    it('keeps Import after another refusal', () => {
      readFile('', read(4));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse('You can have at most 50 locations.');
      expect(button('Preview again')).toBeUndefined();
      expect(button('Import 5 cards')).toBeDefined();
    });

    it('forgets the refusal when the reader goes back', () => {
      readFile('', read(4));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse();
      click('Back');
      expect(text()).not.toContain('Preview the file again.');
      readFile('', read(4));
      expect(button('Preview again')).toBeUndefined();
    });

    const el = () => fixture.nativeElement as HTMLElement;
    /** The preview with the new counts on screen, after a refused commit. */
    const reread = (first = read(4), second = read(4)) => {
      readFile('', first);
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse();
      previewAgain().flush(second);
      fixture.detectChanges();
    };

    it('says the counts were updated only until the next Import or Back', () => {
      readFile('', read(4));
      expect(text()).not.toContain('Counts updated.');
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse();
      previewAgain().flush(read(4));
      fixture.detectChanges();
      expect(text()).toContain('Counts updated.');
      const next = commit();
      fixture.detectChanges();
      expect(text()).not.toContain('Counts updated.');
      next.flush({ detail: 'No.' }, { status: 400, statusText: 'Bad' });
      fixture.detectChanges();

      sheet.recounted.set(true);
      click('Back');
      readFile('', read(4));
      expect(text()).not.toContain('Counts updated.');
    });

    it('drops the updated-counts note while the file is read once more', () => {
      reread();
      refuse();
      const request = previewAgain();
      expect(sheet.recounted()).toBeFalse();
      request.flush(read(4));
    });

    it('asks for a new preview only when the message ends by asking for one', () => {
      readFile('', read(4));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse('Preview the file again. Or not.');
      expect(button('Preview again')).toBeUndefined();
      refuse('The counts changed. Preview the file again.');
      expect(button('Preview again')).toBeDefined();
    });

    it('focuses Preview again without moving the list', () => {
      readFile('', read(4));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      const focus = spyOn(HTMLElement.prototype, 'focus').and.callThrough();
      refuse();
      expect(document.activeElement?.textContent?.trim()).toBe('Preview again');
      expect(focus.calls.mostRecent().args).toEqual([{ preventScroll: true }]);

      previewAgain().flush(read(4));
      fixture.detectChanges();
      expect(document.activeElement?.textContent?.trim()).toBe('Import 5 cards');
      expect(focus.calls.mostRecent().args).toEqual([{ preventScroll: true }]);
    });

    it('focuses the summary after a new read that leaves Import off', () => {
      const none = preview({ rows: [importRow({ line: 9, status: 'invalid' })] });
      reread(read(4), none);
      expect(document.activeElement).toBe(el().querySelector('[data-step-focus]'));
    });

    it('takes the new counts of a fixed name’s printings', () => {
      readFile('', read(4));
      const fix = { name: 'x', busy: false, error: '', candidates: [{ ...clb, owned: counts(1) }] };
      sheet.fixes.set(new Map([[4, fix]]));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse();
      previewAgain().flush(read(4));
      http
        .expectOne('/api/collections/c1/rows')
        .flush([{ id: 'x', scryfallId: 'clb', quantity: 7, quantityFoil: 0 }]);
      fixture.detectChanges();
      expect(sheet.fixes().get(4)!.candidates[0].owned).toEqual(counts(7));
    });

    it('reads once while a read runs, with no file, or while an import saves', () => {
      readFile('', read(4));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse();
      const first = previewAgain();
      sheet.previewAgain();
      http.expectNone('/api/collections/c1/import/preview');
      first.flush(read(4));
      expect(sheet.reading()).toBeFalse();

      const saving = commit();
      sheet.previewAgain();
      http.expectNone('/api/collections/c1/import/preview');
      saving.flush({ detail: 'Preview the file again.' }, { status: 409, statusText: 'Conflict' });

      sheet.file.set(null);
      sheet.previewAgain();
      http.expectNone('/api/collections/c1/import/preview');
    });

    it('sends the chosen source again, and no source when the file names it', () => {
      sheet.source = 'moxfield';
      readFile('moxfield', read(4));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      refuse();
      click('Preview again');
      const named = http.expectOne((r) => r.url === '/api/collections/c1/import/preview');
      expect(named.request.params.get('source')).toBe('moxfield');
      named.flush(read(4));
      fixture.detectChanges();
      refuse();
      sheet.source = '';
      const found = previewAgain();
      expect(found.request.params.has('source')).toBeFalse();
      found.flush(read(4));
    });
  });

  describe('a row the reader settles or leaves (MtgEngine#1023)', () => {
    const el = () => fixture.nativeElement as HTMLElement;
    const open = (line: number) => importRow({ line, status: 'ambiguous', candidates: [clb, m11] });

    it('keeps focus on a skipped row that was never refused, without moving the list', () => {
      readFile('', preview({ rows: [open(3)] }));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
      const focus = spyOn(HTMLElement.prototype, 'focus').and.callThrough();
      sheet.skip(sheet.toChoose()[0]);
      expect(document.activeElement).toBe(el().querySelector('[data-line="3"]'));
      expect(focus.calls.mostRecent().args).toEqual([{ preventScroll: true }]);
      // The Skip button left the screen with the choice.
      expect(el().querySelector('[data-line="3"] button.import-secondary')).toBeNull();
    });

    it('scrolls a refused row, its reason and its buttons into view', () => {
      readFile(
        '',
        preview({ rows: [importRow({ line: 2, match: importPrinting('p', 'clb', '7') })] }),
      );
      const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView');
      click('Import 1 card');
      http
        .expectOne('/api/collections/c1/import')
        .flush({ detail: 'x', refusedLines: [{ index: 0 }] }, { status: 400, statusText: 'Bad' });
      const row = el().querySelector<HTMLElement>('[data-line="2"]')!;
      expect(scroll.calls.allArgs()).toEqual([
        [{ block: 'center' }],
        [{ block: 'nearest' }],
        [{ block: 'nearest' }],
      ]);
      expect(scroll.calls.all().map((c) => c.object)).toEqual([
        row,
        row.querySelector('.import-row-error')!,
        row.querySelector('.import-row-actions')!,
      ]);
    });

    it('forgets the left-out rows and the marks when another file is previewed', () => {
      const rows = [1, 2].map((line) => importRow({ line, match: clb }));
      readFile('', preview({ rows }));
      click('Import 2 cards');
      http
        .expectOne('/api/collections/c1/import')
        .flush(
          { detail: 'x', refusedLines: [{ index: 0 }, { index: 1 }] },
          { status: 400, statusText: 'Bad' },
        );
      fixture.detectChanges();
      el().querySelector<HTMLElement>('[data-line="1"] button')!.click();
      fixture.detectChanges();
      click('Back');
      expect(el().querySelector('.import-error')).toBeNull();
      readFile('', preview({ rows }));
      expect(el().querySelectorAll('[data-line]').length).toBe(2);
      expect(el().querySelector('.is-refused')).toBeNull();
    });
  });

  describe('while the import is being sent (MtgEngine#1023)', () => {
    const el = () => fixture.nativeElement as HTMLElement;
    const counts = (nonfoil: number) => ({ nonfoil, foil: 0, etched: 0 });
    const old = { ...clb, owned: counts(1) };
    const core = { ...m11, owned: counts(7) };
    const rows = () => [
      importRow({ line: 1, match: { ...importPrinting('p1', 'lea', '1'), owned: counts(0) } }),
      importRow({ line: 2, status: 'ambiguous', candidates: [old, core] }),
    ];
    const send = () => {
      click('Import 2 cards');
      return http.expectOne('/api/collections/c1/import');
    };
    const ready = () => {
      readFile('', preview({ rows: rows() }));
      sheet.choose(sheet.toChoose()[0], 'm11');
      fixture.detectChanges();
    };
    const saved = { copies: 2, created: 2, updated: 0, unchanged: 0 };
    const refusal = (refusedLines: unknown[], refusedLineCount = refusedLines.length) => ({
      detail: "Sol Ring (LEA 1) doesn't come in regular.",
      refusedLines,
      refusedLineCount,
    });
    const refuse = (body: object) => ({ body, status: { status: 400, statusText: 'Bad' } });
    const marks = () =>
      Array.from(el().querySelectorAll('.is-refused')).map((r) => r.getAttribute('data-line'));
    const footer = () => el().querySelector('.import-error')?.textContent?.trim();

    it('turns the row controls off until the answer is in', () => {
      ready();
      const skip = () => button('Skip')!;
      const request = send();
      fixture.detectChanges();
      skip().focus();
      expect(document.activeElement).not.toBe(skip());

      const { body, status } = refuse({ detail: 'Broke.' });
      request.flush(body, status);
      fixture.detectChanges();
      skip().focus();
      expect(document.activeElement).toBe(skip());
    });

    it('changes, skips and leaves out nothing, and counts what was sent after a success', () => {
      ready();
      const before = sheet.totals();
      const request = send();

      sheet.choose(sheet.toChoose()[0], 'clb');
      sheet.skip(sheet.toChoose()[0]);
      sheet.leaveOut(rows()[0]);

      expect(sheet.choices().get(2)?.scryfallId).toBe('m11');
      expect(sheet.dropped().size).toBe(0);
      request.flush(saved);
      fixture.detectChanges();
      expect(before).not.toBeNull();
      expect(sheet.totals()).toEqual(before);
    });

    it('waits for a running lookup before it imports, so its answer is in what is sent', () => {
      readFile();
      click('Fix name');
      sheet.rename(sheet.notFound()[0], 'Lightning Bolt');
      click('Find card');

      expect(button('Import 3 cards')!.disabled).toBeTrue();
      sheet.commit();
      http.expectNone('/api/collections/c1/import');

      http
        .expectOne((r) => r.url === '/api/cards/by-name')
        .flush({ oracleId: 'bolt', name: 'Lightning Bolt' });
      http.expectOne('/api/collections/c1/rows').flush([]);
      http.expectOne('/api/cards/bolt/printings').flush([{ ...m11, scryfallId: 'found' }]);
      fixture.detectChanges();
      click('Import 4 cards');
      const request = http.expectOne('/api/collections/c1/import');
      expect(request.request.body.lines.length).toBe(2);
      request.flush(saved);
    });

    it('starts no lookup during a send', () => {
      readFile();
      click('Fix name');
      sheet.rename(sheet.notFound()[0], 'Lightning Bolt');
      click('Import 3 cards');

      sheet.find(sheet.notFound()[0]);

      http.expectNone((r) => r.url === '/api/cards/by-name');
      http.expectOne('/api/collections/c1/import').flush(saved);
    });

    it('gives up a lookup that never answers, so Import is not held for good', fakeAsync(() => {
      readFile();
      click('Fix name');
      sheet.rename(sheet.notFound()[0], 'Lightning Bolt');
      click('Find card');
      const lookup = http.expectOne((r) => r.url === '/api/cards/by-name');

      tick(IMPORT_PREVIEW_TIMEOUT_MS);
      fixture.detectChanges();

      expect(lookup.cancelled).toBeTrue();
      expect(button('Import 3 cards')!.disabled).toBeFalse();
      flush();
    }));

    // The handlers refuse changes during a send; these set the state behind them.
    const changes: [string, () => void][] = [
      ['another printing', () => sheet.choices.set(new Map([[2, old]]))],
      ['another finish', () => sheet.choices.set(new Map([[2, { ...core, finish: 'etched' }]]))],
      ['skipped', () => sheet.choices.set(new Map())],
    ];
    for (const [what, change] of changes) {
      it(`leaves a listed row unmarked when it is now ${what}`, () => {
        ready();
        const request = send();
        change();
        const { body, status } = refuse(refusal([{ index: 0 }, { index: 1 }]));
        request.flush(body, status);
        fixture.detectChanges();

        expect(marks()).toEqual(['1']);
        expect(footer()).toBe('Nothing imported. See line 1.');
      });
    }

    it('shows the sentence, and marks nothing, when no listed row is still as sent', () => {
      ready();
      const request = send();
      sheet.choices.set(new Map());
      const { body, status } = refuse(refusal([{ index: 1 }]));
      request.flush(body, status);
      fixture.detectChanges();

      expect(marks()).toEqual([]);
      expect(footer()).toBe("Sol Ring (LEA 1) doesn't come in regular.");
    });

    it('keeps an unreadable entry in the total', () => {
      ready();
      const request = send();
      const { body, status } = refuse(refusal([{ index: 0 }, {}, null]));
      request.flush(body, status);
      fixture.detectChanges();

      expect(footer()).toBe('Nothing imported. 1 of 3 rows marked.');
    });
  });

  describe('leaving out every refused row (MtgEngine#1048)', () => {
    const el = () => fixture.nativeElement as HTMLElement;
    const ready = (line: number) =>
      importRow({
        line,
        finish: 'nonfoil',
        match: importPrinting('p' + line, 'clb', String(line)),
      });
    const footer = () =>
      el().querySelector('.import-error')?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const said = () => el().querySelector('.import-actions [role=status]')!.textContent!.trim();
    const bulk = () => el().querySelector<HTMLButtonElement>('.import-bulk');
    const marks = () =>
      Array.from(el().querySelectorAll('.is-refused'))
        .map((r) => Number(r.getAttribute('data-line')))
        .sort((a, b) => a - b);
    const press = () => {
      bulk()!.focus();
      bulk()!.click();
      fixture.detectChanges();
    };
    const send = () => {
      el().querySelector<HTMLButtonElement>('.import-actions .import-primary')!.click();
      fixture.detectChanges();
      return http.expectOne('/api/collections/c1/import');
    };
    const ids = (request: ReturnType<typeof send>) =>
      request.request.body.lines.map((l: { scryfallId: string }) => l.scryfallId);
    /** Refuses the request's lines at these places, as the API lists them. */
    const refuse = (indexes: number[], count = indexes.length) => {
      send().flush(
        {
          detail: `${count} lines can't be imported.`,
          refusedLines: indexes.map((index) => ({ index })),
          refusedLineCount: count,
        },
        { status: 400, statusText: 'Bad' },
      );
      fixture.detectChanges();
    };
    const saved = { created: 1, updated: 0, unchanged: 0, copies: 1 };

    it('leaves out 6 marked rows and no other, and Undo gives back exactly those', () => {
      const picked = importRow({ line: 10, status: 'ambiguous', candidates: [clb, m11] });
      readFile(
        '',
        preview({ rows: [...Array.from({ length: 9 }, (_, i) => ready(i + 1)), picked] }),
      );
      sheet.choose(picked, 'clb');
      fixture.detectChanges();
      expect(bulk()).toBeNull();
      refuse([2, 3, 4, 5, 6, 7, 8, 9]);
      // One left out by hand, one fixed: neither is part of the step.
      sheet.leaveOut(ready(3));
      sheet.choose(picked, 'm11');
      fixture.detectChanges();
      expect(marks()).toEqual([4, 5, 6, 7, 8, 9]);
      expect(bulk()!.textContent!.trim()).toBe('Leave out 6');

      const button = bulk()!;
      press();

      expect(marks()).toEqual([]);
      expect([...sheet.dropped()].sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 8, 9]);
      expect(footer()).toBeNull();
      expect(said()).toBe('Left out 6 rows.');
      expect(bulk()).toBe(button);
      expect(document.activeElement).toBe(button);
      expect(button.textContent!.trim()).toBe('Undo');
      http.expectNone('/api/collections/c1/import');

      press();

      expect(marks()).toEqual([4, 5, 6, 7, 8, 9]);
      expect([...sheet.dropped()]).toEqual([3]);
      expect(footer()).toBe('Nothing imported. 6 rows need a change, from line 4.');
      expect(said()).toBe('');
      expect(document.activeElement).toBe(button);
      expect(button.textContent!.trim()).toBe('Leave out 6');

      press();
      const request = send();
      expect(ids(request)).toEqual(['p1', 'p2', 'm11']);
      request.flush(saved);
    });

    it('offers the button for one marked row too, so no row has to be touched', () => {
      readFile('', preview({ rows: [ready(1), ready(2)] }));
      expect(bulk()).toBeNull();
      refuse([1]);
      expect(marks()).toEqual([2]);
      expect(bulk()!.textContent!.trim()).toBe('Leave out 1 row');
      press();
      expect(said()).toBe('Left out 1 row.');
    });

    it('says more may follow when 501 rows are refused, and leaves out the 500 marked', () => {
      readFile('', preview({ rows: Array.from({ length: 502 }, (_, i) => ready(i + 1)) }));
      refuse(
        Array.from({ length: 500 }, (_, i) => i + 1),
        501,
      );
      expect(footer()).toBe('Nothing imported. 500 of 501 rows marked.');
      expect(bulk()!.textContent!.trim()).toBe('Leave out 500');

      press();

      expect(said()).toBe('Left out 500 rows. More may follow.');
      expect(footer()).toBeNull();
      expect(sheet.dropped().size).toBe(500);
      const request = send();
      expect(ids(request)).toEqual(['p1', 'p502']);
      request.flush(
        { detail: 'x', refusedLines: [{ index: 1 }], refusedLineCount: 1 },
        { status: 400, statusText: 'Bad' },
      );
      fixture.detectChanges();
      // A new refusal ends the earlier step.
      expect(bulk()!.textContent!.trim()).toBe('Leave out 1 row');
      expect(said()).toBe('');
      expect(footer()).toBe('Nothing imported. See line 502.');
    });

    it('gives back the 500 rows and the count of the unlisted one on Undo', () => {
      readFile('', preview({ rows: Array.from({ length: 502 }, (_, i) => ready(i + 1)) }));
      refuse(
        Array.from({ length: 500 }, (_, i) => i + 1),
        501,
      );
      press();
      press();
      expect(sheet.dropped().size).toBe(0);
      expect(marks().length).toBe(500);
      expect(footer()).toBe('Nothing imported. 500 of 501 rows marked.');
    });

    it('keeps Undo through a try that could not be saved, and holds it while one is sent', () => {
      readFile('', preview({ rows: [ready(1), ready(2), ready(3)] }));
      refuse([1, 2]);
      press();
      const request = send();
      expect(bulk()!.getAttribute('aria-disabled')).toBe('true');
      press();
      expect(sheet.dropped().size).toBe(2);
      request.flush({ detail: 'Broke.' }, { status: 500, statusText: 'x' });
      fixture.detectChanges();
      expect(footer()).toBe('Broke.');
      expect(bulk()!.hasAttribute('aria-disabled')).toBeFalse();
      press();
      expect(marks()).toEqual([2, 3]);
      expect(sheet.dropped().size).toBe(0);
    });

    it('forgets the step when the reader goes back', () => {
      readFile('', preview({ rows: [ready(1), ready(2), ready(3)] }));
      refuse([1, 2]);
      press();
      click('Back');
      readFile('', preview({ rows: [ready(1), ready(2), ready(3)] }));
      expect(bulk()).toBeNull();
      expect(said()).toBe('');
    });

    it('keeps Import focusable while it sends, and focused after a failure', () => {
      readFile('', preview({ rows: [ready(1)] }));
      const primary = el().querySelector<HTMLButtonElement>('.import-actions .import-primary')!;
      primary.focus();
      const request = send();
      expect(primary.disabled).toBeFalse();
      expect(primary.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(primary);
      request.flush({ detail: 'Broke.' }, { status: 500, statusText: 'x' });
      fixture.detectChanges();
      expect(primary.hasAttribute('aria-disabled')).toBeFalse();
      expect(document.activeElement).toBe(primary);
    });

    const undoHeaders = {
      'X-Compleat-Undo': 'tok',
      'X-Compleat-Undo-Expires': new Date(Date.now() + 3_600_000).toISOString(),
      'X-Compleat-Undo-Collections': 'c1',
      'X-Compleat-Undo-Kind': 'import',
    };
    for (const [what, headers] of [
      ['with no Undo offered', {}],
      ['that offers "Undo import"', undoHeaders],
    ] as const) {
      it(`drops the step on the done screen after an import ${what}`, () => {
        readFile('', preview({ rows: [ready(1), ready(2), ready(3)] }));
        refuse([1, 2]);
        press();
        const totals = sheet.totals();
        send().flush(saved, { headers });
        fixture.detectChanges();

        expect(sheet.step()).toBe('done');
        expect(!!button('Undo import')).toBe('X-Compleat-Undo' in headers);
        expect(bulk()).toBeNull();
        expect(said()).toBe('');
        expect(sheet.totals()).toEqual(totals);
      });
    }

    it('has only the footer status speak for a press, and the summary again after a row', () => {
      readFile('', preview({ rows: [ready(1), ready(2), ready(3)] }));
      const summary = () => el().querySelector('.import-summary')!;
      expect(summary().getAttribute('role')).toBe('status');
      expect(summary().hasAttribute('aria-live')).toBeFalse();
      refuse([1, 2]);
      press();
      expect(summary().getAttribute('aria-live')).toBe('off');
      press();
      expect(summary().getAttribute('aria-live')).toBe('off');
      sheet.leaveOut(ready(2));
      fixture.detectChanges();
      expect(summary().hasAttribute('aria-live')).toBeFalse();
    });

    // Looking again drops the row's picked printing, so the summary's count changes with it.
    it('speaks the count that Find card changes after "Leave out" (MtgEngine#1070)', () => {
      const lost = importRow({ line: 4, status: 'unmatched', candidates: [clb, m11] });
      readFile('', preview({ rows: [ready(1), ready(2), lost] }));
      sheet.choose(lost, 'm11');
      fixture.detectChanges();
      refuse([0]);
      press();
      const summary = () => el().querySelector('.import-summary')!;
      const before = summary().textContent!.trim();
      expect(summary().getAttribute('aria-live')).toBe('off');
      click('Fix name');
      click('Find card');
      http
        .expectOne((r) => r.url === '/api/cards/by-name')
        .flush(null, { status: 404, statusText: 'x' });
      fixture.detectChanges();
      expect(summary().textContent!.trim()).not.toBe(before);
      expect(summary().hasAttribute('aria-live')).toBeFalse();
    });

    it('keeps focus on Find card while it looks', () => {
      readFile();
      click('Fix name');
      sheet.rename(sheet.notFound()[0], 'Lightning Bolt');
      fixture.detectChanges();
      const find = button('Find card')!;
      find.focus();
      find.click();
      fixture.detectChanges();
      expect(find.disabled).toBeFalse();
      expect(find.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(find);
      const input = el().querySelector<HTMLInputElement>('.import-fix input')!;
      expect(input.disabled).toBeFalse();
      expect(input.readOnly).toBeTrue();
      http
        .expectOne((r) => r.url === '/api/cards/by-name')
        .flush(null, { status: 404, statusText: 'x' });
      fixture.detectChanges();
      expect(find.hasAttribute('aria-disabled')).toBeFalse();
      expect(input.readOnly).toBeFalse();
    });

    const lookUp = () => {
      readFile();
      click('Fix name');
      sheet.rename(sheet.notFound()[0], 'Lightning Bolt');
      click('Find card');
      return http.expectOne((r) => r.url === '/api/cards/by-name');
    };
    const card = { oracleId: 'bolt', name: 'Lightning Bolt' };

    it('says in the footer why Import waits during a lookup', () => {
      const name = lookUp();
      expect(said()).toBe('Looking up a card name. Import waits for it.');
      expect(el().querySelector('.import-actions')!.textContent).toContain('Import waits for it.');
      name.flush(null, { status: 404, statusText: 'x' });
      fixture.detectChanges();
      expect(said()).toBe('');
    });

    it('offers the printings without counts when only the copy counts hang', fakeAsync(() => {
      lookUp().flush(card);
      const counts = http.expectOne('/api/collections/c1/rows');
      http.expectOne('/api/cards/bolt/printings').flush([{ ...m11, scryfallId: 'found' }]);
      tick(IMPORT_PREVIEW_TIMEOUT_MS);
      fixture.detectChanges();

      expect(counts.cancelled).toBeTrue();
      expect(sheet.options().get(4)?.length).toBe(1);
      expect(text()).not.toContain("Couldn't look up that name");
      flush();
    }));

    it('limits the name and the printings apart, not together', fakeAsync(() => {
      const name = lookUp();
      tick(IMPORT_PREVIEW_TIMEOUT_MS - 1000);
      name.flush(card);
      tick(IMPORT_PREVIEW_TIMEOUT_MS - 1000);
      http.expectOne('/api/collections/c1/rows').flush([]);
      http.expectOne('/api/cards/bolt/printings').flush([{ ...m11, scryfallId: 'found' }]);
      fixture.detectChanges();

      expect(sheet.options().get(4)?.length).toBe(1);
      flush();
    }));

    it('gives up when the printings never answer', fakeAsync(() => {
      lookUp().flush(card);
      http.expectOne('/api/collections/c1/rows').flush([]);
      // The printings service shares its request, so giving up does not cancel it.
      http.expectOne('/api/cards/bolt/printings');
      tick(IMPORT_PREVIEW_TIMEOUT_MS);
      fixture.detectChanges();

      expect(text()).toContain("Couldn't look up that name");
      flush();
    }));
  });
});
