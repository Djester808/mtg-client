import { TestBed } from '@angular/core/testing';
import { HttpHeaders, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { CollectionToolsComponent } from './collection-tools.component';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CollectionDetailDto } from '../../models/card.models';
import { UI_PREFERENCES_KEY, UiPreferencesService } from '../../services/ui-preferences.service';
import { CollectionExportPresetLimits } from '../../services/collection-api.service';
describe('Collection value and exports', () => {
  let http: HttpTestingController;
  /** Fixtures put in the document so focus can move; removed after each spec. */
  const attached: HTMLElement[] = [];
  /** Only the specs that reopen the dialog cancel a request; every other spec verifies strictly. */
  let ignoreCancelled = false;
  beforeEach(() => {
    ignoreCancelled = false;
    localStorage.removeItem(UI_PREFERENCES_KEY);
    TestBed.configureTestingModule({
      imports: [CollectionToolsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideMockStore()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  it('opens the import sheet beside the exports and reloads the collection after an import', () => {
    const f = setup(),
      store = TestBed.inject(MockStore),
      dispatch = spyOn(store, 'dispatch');
    const button = Array.from((f.nativeElement as HTMLElement).querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Import CSV',
    ) as HTMLButtonElement;
    button.click();
    f.detectChanges();
    const sheet = document.querySelector('app-collection-import');
    expect(sheet?.querySelector('h2')?.textContent).toBe('Import CSV');
    expect(sheet?.textContent).toContain('All cards');
    f.componentInstance.refresh();
    expect(dispatch).toHaveBeenCalledWith(
      CollectionActions.refreshCollection({ id: 'collection' }),
    );
    (sheet?.querySelector('.import-close') as HTMLButtonElement).click();
    f.detectChanges();
    expect(document.querySelector('app-collection-import')).toBeNull();
  });
  afterEach(() => {
    attached.splice(0).forEach((element) => element.remove());
    http.verify({ ignoreCancelled });
    localStorage.removeItem(UI_PREFERENCES_KEY);
  });
  function setup() {
    const f = TestBed.createComponent(CollectionToolsComponent);
    f.componentInstance.collection = {
      id: 'collection',
      name: 'All cards',
      cards: [
        { quantity: 2, quantityFoil: 1, cardDetails: { prices: { usd: 3, usdFoil: 5 } } },
        { quantity: 1, quantityFoil: 0, cardDetails: null },
      ],
    } as CollectionDetailDto;
    f.detectChanges();
    return f;
  }
  it('values regular and foil copies separately and hides the amount from the DOM persistently', () => {
    const f = setup(),
      c = f.componentInstance;
    expect(c.valuation).toEqual({ value: 11, priced: 3, copies: 4 });
    const first = c.valuation;
    expect(c.valuation).toBe(first);
    expect(f.nativeElement.textContent).toContain('$11.00');
    c.toggleValue();
    f.detectChanges();
    expect(f.nativeElement.textContent).not.toContain('$11.00');
    expect(f.nativeElement.textContent).toContain('Value hidden');
    expect(JSON.parse(localStorage.getItem(UI_PREFERENCES_KEY)!).hideCollectionValue).toBeTrue();
    c.toggleValue();
    expect(TestBed.inject(UiPreferencesService).state().hideCollectionValue).toBeFalse();
    f.destroy();
  });
  it('opens the value chart and all ten insights and respects hidden value', () => {
    const f = setup();
    f.componentInstance.showInsights.set(true);
    f.detectChanges();
    http.expectOne('/api/collections/collection/value-history?days=90').flush([]);
    const articles = f.nativeElement.querySelectorAll('app-collection-insights article');
    expect(articles.length).toBe(11);
    expect(articles[0].querySelector('h3').textContent).toBe('Value over time');
    f.componentInstance.toggleValue();
    f.detectChanges();
    expect(f.nativeElement.querySelector('app-collection-insights').textContent).toContain(
      'Show collection value',
    );
    f.destroy();
  });
  /**
   * Opens the export dialog from the bar's one Export button (MtgEngine#117) and answers its
   * limits request (#329) with `limits`, or leaves it pending when `limits` is 'pending'.
   */
  function openExport(
    f: ReturnType<typeof setup>,
    limits: CollectionExportPresetLimits[] | 'pending' = [],
  ) {
    const trigger = Array.from((f.nativeElement as HTMLElement).querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Export',
    ) as HTMLButtonElement;
    // A pressed button has focus in a browser; the dialog hands it back on close.
    attached.push(document.body.appendChild(f.nativeElement));
    trigger.focus();
    trigger.click();
    f.detectChanges();
    if (limits !== 'pending') {
      http.expectOne('/api/collections/collection/export/limits').flush({ presets: limits });
      f.detectChanges();
    }
    return trigger;
  }
  const text = (element: Element | null) => element!.textContent!.replace(/\s+/g, ' ').trim();
  const notice = () => text(document.querySelector('app-export-dialog .export-notice'));

  it("shows the server's counted warnings and fixed limits under their own format (MtgEngine#329)", () => {
    const f = setup();
    openExport(f, [
      { format: 'manabox', warnings: [], fixed: ['Added dates are not included.'] },
      {
        format: 'tcgplayer',
        warnings: [
          '3 etched cards will be marked Foil.',
          '1 card is in a language TCGplayer may not accept.',
        ],
        fixed: ['Added dates are not included.', 'No Scryfall ID.'],
      },
    ]);

    const tcg = exportRow('TCGplayer');
    expect(Array.from(tcg.querySelectorAll('.export-warning')).map(text)).toEqual([
      '3 etched cards will be marked Foil.',
      '1 card is in a language TCGplayer may not accept.',
    ]);
    // Not colour alone: each warning carries its icon.
    expect(tcg.querySelectorAll('.export-warning i.bi-exclamation-triangle').length).toBe(2);
    expect(Array.from(tcg.querySelectorAll('.export-note')).map(text)).toEqual([
      'Added dates are not included.',
      'No Scryfall ID.',
    ]);
    // ManaBox has a fixed line and no warning; the formats the server named nothing for have neither.
    expect(exportRow('ManaBox').querySelectorAll('.export-warning').length).toBe(0);
    expect(Array.from(exportRow('ManaBox').querySelectorAll('.export-note')).map(text)).toEqual([
      'Added dates are not included.',
    ]);
    expect(exportRow('Full CSV').querySelector('.export-notes')).toBeNull();
    // A keyboard or screen-reader user hears the limits on the button that makes the file.
    const download = tcg.querySelector('button[aria-label="Download TCGplayer file"]')!;
    // Raw textContent: the read-out keeps a space between sentences.
    expect(
      document
        .getElementById(download.getAttribute('aria-describedby')!)!
        .textContent!.replace(/\s+/g, ' ')
        .trim(),
    ).toBe(
      '3 etched cards will be marked Foil. 1 card is in a language TCGplayer may not accept. Added dates are not included. No Scryfall ID.',
    );
    expect(
      exportRow('Full CSV').querySelector('button')!.hasAttribute('aria-describedby'),
    ).toBeFalse();
    // Announced once, politely, naming the formats that lose something.
    expect(
      document.querySelector('app-export-dialog .export-notice')!.getAttribute('aria-live'),
    ).toBe('polite');
    expect(notice()).toBe(
      'TCGplayer changes or leaves out some of this collection. Full CSV keeps everything.',
    );
    f.destroy();
  });

  it('names every format that loses something in one announcement', () => {
    const f = setup();
    openExport(
      f,
      (['manabox', 'moxfield', 'tcgplayer'] as const).map((format) => ({
        format,
        warnings: ['Notes on 2 cards will not be included.'],
        fixed: [],
      })),
    );

    expect(notice()).toBe(
      'ManaBox, Moxfield and TCGplayer change or leave out some of this collection. Full CSV keeps everything.',
    );
    f.destroy();
  });

  it('shows no warning and announces nothing when the server counts nothing lost', () => {
    const f = setup();
    openExport(f, [{ format: 'tcgplayer', warnings: [], fixed: ['No Scryfall ID.'] }]);

    expect(document.querySelectorAll('app-export-dialog .export-warning').length).toBe(0);
    expect(notice()).toBe('');
    f.destroy();
  });

  const tcgWarnings = (...warnings: string[]): CollectionExportPresetLimits[] => [
    { format: 'tcgplayer', warnings, fixed: [] },
  ];
  /** An answer that arrives late: a request the client has already dropped never delivers it. */
  const answerIfLive = (request: TestRequest, limits: CollectionExportPresetLimits[]) => {
    if (!request.cancelled) request.flush({ presets: limits });
  };
  const tcgWarningTexts = () =>
    Array.from(exportRow('TCGplayer').querySelectorAll('.export-warning')).map(text);

  it("does not show the last open's warnings while the next open is still waiting (MtgEngine#329)", () => {
    const f = setup();
    openExport(f, tcgWarnings('3 etched cards will be marked Foil.'));
    (document.querySelector('app-export-dialog .export-close') as HTMLButtonElement).click();
    f.detectChanges();

    openExport(f, 'pending');

    expect(tcgWarningTexts()).toEqual([]);
    expect(notice()).toBe('');
    http
      .expectOne('/api/collections/collection/export/limits')
      .flush({ presets: tcgWarnings('1 card is in a language TCGplayer may not accept.') });
    f.detectChanges();
    expect(tcgWarningTexts()).toEqual(['1 card is in a language TCGplayer may not accept.']);
    f.destroy();
  });

  it('ignores an earlier open’s answer that arrives after the reopen’s own (MtgEngine#329)', () => {
    ignoreCancelled = true;
    const f = setup();
    openExport(f, 'pending');
    f.componentInstance.openExport();
    f.detectChanges();
    const [first, second] = http.match('/api/collections/collection/export/limits');

    second.flush({ presets: tcgWarnings('2 cards have no Scryfall ID.') });
    answerIfLive(first, tcgWarnings('Stale: 9 etched cards.'));
    f.detectChanges();

    expect(tcgWarningTexts()).toEqual(['2 cards have no Scryfall ID.']);
    f.destroy();
  });

  it("keeps another collection's late answer off the dialog after a collection switch (MtgEngine#329)", () => {
    ignoreCancelled = true;
    const f = setup();
    openExport(f, 'pending');
    f.componentInstance.collection = { ...f.componentInstance.collection, id: 'other' };
    f.componentInstance.openExport();
    f.detectChanges();
    const first = http.expectOne('/api/collections/collection/export/limits');
    const second = http.expectOne('/api/collections/other/export/limits');

    second.flush({ presets: [] });
    answerIfLive(first, tcgWarnings("Stale: the first collection's warning."));
    f.detectChanges();

    expect(tcgWarningTexts()).toEqual([]);
    expect(notice()).toBe('');
    f.destroy();
  });

  it('downloads while the limits are loading and after they fail, and says the check failed', async () => {
    const f = setup();
    openExport(f, 'pending');
    spyOn(HTMLAnchorElement.prototype, 'click');

    await downloadFrom('TCGplayer', (request) => request.flush(new Blob(['x'])));
    f.detectChanges();
    expect(text(document.querySelector('app-export-dialog .export-status'))).toBe(
      'collection-tcgplayer.csv downloaded.',
    );

    http
      .expectOne('/api/collections/collection/export/limits')
      .flush('down', { status: 503, statusText: 'Unavailable' });
    f.detectChanges();
    expect(notice()).toBe(
      'Could not check what each format leaves out. Full CSV keeps everything.',
    );
    await downloadFrom('Moxfield', (request) => request.flush(new Blob(['x'])));
    f.detectChanges();
    expect(text(document.querySelector('app-export-dialog .export-status'))).toBe(
      'collection-moxfield.csv downloaded.',
    );
    f.destroy();
  });
  const exportRows = () =>
    Array.from(document.querySelectorAll<HTMLElement>('app-export-dialog .export-row'));
  const exportRow = (label: string) =>
    exportRows().find((r) => r.querySelector('.export-name')!.textContent!.trim() === label)!;
  /** The dialog's own download promise, so a test waits for the request and the save. */
  async function downloadFrom(label: string, answer: (request: TestRequest) => void) {
    exportRow(label).querySelector<HTMLButtonElement>('button[aria-label^="Download "]')!.click();
    answer(http.expectOne((r) => r.url === '/api/collections/collection/export'));
    await new Promise((done) => setTimeout(done));
  }

  it('offers the full CSV first, as the one that keeps everything, then text and the four app presets', () => {
    const f = setup();
    // Closed until Export is pressed.
    expect(document.querySelector('app-export-dialog')).toBeNull();
    openExport(f);

    const dialog = document.querySelector('app-export-dialog .export-modal')!;
    // Download only: a whole collection is a file, not a paste (plan on MtgEngine#117).
    expect(exportRows().map((r) => !!r.querySelector('button[aria-label^="Copy "]'))).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(
      document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent!.trim(),
    ).toBe('Export collection');
    expect(exportRows().map((r) => r.querySelector('.export-name')!.textContent!.trim())).toEqual([
      'Full CSV',
      'Plain text',
      'ManaBox',
      'Moxfield',
      'Archidekt',
      'TCGplayer',
    ]);
    // Full CSV keeps everything the file writes. It must not claim to read back: the import
    // cannot read it yet (MtgEngine#338).
    expect(exportRow('Full CSV').querySelector('.export-desc')!.textContent!.trim()).toBe(
      'Keeps everything: printings, finishes, prices, tags and notes.',
    );
    // Plain text is what the export writes: a line per card and finish, *F* foil, *E* etched,
    // then a details suffix. It is not a paste list.
    expect(exportRow('Plain text').querySelector('.export-desc')!.textContent!.trim()).toBe(
      'One line per card and finish: the count, the name (*F* foil, *E* etched), then its details. For reading, not for importing.',
    );
    for (const app of ['ManaBox', 'Moxfield', 'Archidekt', 'TCGplayer']) {
      expect(exportRow(app).querySelector('.export-desc')!.textContent)
        .withContext(app)
        .toContain(`For ${app}'s`);
    }
    f.destroy();
  });

  it("asks for each row's own format and saves it under the name the server sends", async () => {
    const f = setup();
    openExport(f);
    const saved: string[] = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    const expected: [string, string][] = [
      ['Full CSV', 'csv'],
      ['Plain text', 'text'],
      ['ManaBox', 'manabox'],
      ['Moxfield', 'moxfield'],
      ['Archidekt', 'archidekt'],
      ['TCGplayer', 'tcgplayer'],
    ];

    for (const [label, format] of expected) {
      await downloadFrom(label, (request) => {
        expect(request.request.params.get('format')).withContext(label).toBe(format);
        expect(request.request.responseType).toBe('blob');
        request.flush(new Blob(['x']), {
          headers: new HttpHeaders({
            'Content-Disposition': `attachment; filename=server-${format}.csv`,
          }),
        });
      });
    }

    expect(saved).toEqual(expected.map(([, format]) => `server-${format}.csv`));
    f.destroy();
  });

  it("falls back to the format's own file name when the server sends none", async () => {
    const f = setup();
    openExport(f);
    const saved: string[] = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    const labels = ['Full CSV', 'Plain text', 'ManaBox', 'Moxfield', 'Archidekt', 'TCGplayer'];
    for (const label of labels) {
      await downloadFrom(label, (request) => request.flush(new Blob(['x'])));
    }
    // The names the API gives each format (MtgEngine#328), e.g. collection-manabox.csv.
    expect(saved).toEqual([
      'collection.csv',
      'collection.txt',
      'collection-manabox.csv',
      'collection-moxfield.csv',
      'collection-archidekt.csv',
      'collection-tcgplayer.csv',
    ]);
    f.destroy();
  });

  it('closes the export dialog and returns focus to Export', () => {
    const f = setup();
    const trigger = openExport(f);
    (document.querySelector('app-export-dialog .export-close') as HTMLButtonElement).click();
    f.detectChanges();
    expect(document.querySelector('app-export-dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    f.destroy();
  });

  it('keeps Insights beside the value and the exports at the far edge (MtgEngine#309)', () => {
    // On master `space-between` over three children floated Insights in the middle of the
    // bar, attached to neither the value nor the exports.
    const f = setup();
    const frame = document.createElement('div');
    frame.style.width = '1280px';
    frame.appendChild(f.nativeElement);
    document.body.appendChild(frame);
    const bar = (f.nativeElement as HTMLElement).querySelector('.collection-tools')!;
    const value = bar.querySelector('.collection-value')!.getBoundingClientRect();
    const insights = Array.from(bar.querySelectorAll('button'))
      .find((b) => b.textContent!.trim() === 'Insights')!
      .getBoundingClientRect();
    const exports = bar.querySelector('.export-actions')!.getBoundingClientRect();
    const edge = bar.getBoundingClientRect();
    expect(insights.left - value.right).toBeLessThanOrEqual(12);
    expect(edge.right - exports.right).toBe(32);
    // The value starts on the page header's 32px inset.
    expect(value.left - edge.left).toBe(32);
    f.destroy();
    frame.remove();
  });
});
