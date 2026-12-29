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
import { Toast, ToastService } from '../../services/toast.service';
import { NEEDS_CONNECTION, NEEDS_CONNECTION_ID } from '../../shared/needs-connection.directive';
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
      (b) => b.textContent?.trim() === 'Import',
    ) as HTMLButtonElement;
    button.click();
    f.detectChanges();
    const sheet = document.querySelector('app-collection-import');
    expect(sheet?.querySelector('h2')?.textContent).toBe('Import cards');
    expect(sheet?.textContent).toContain('All cards');
    f.componentInstance.refresh();
    expect(dispatch).toHaveBeenCalledWith(
      CollectionActions.refreshCollection({ id: 'collection' }),
    );
    (sheet?.querySelector('.modal-close-btn') as HTMLButtonElement).click();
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
  /**
   * The meta line as read: its parts joined by the dot each part leads with, the eye toggle
   * (which has no text) shown as [eye]. Reads the dot from the stylesheet, so a part that
   * lost its dot, or a dot drawn as text, changes the result.
   */
  const meta = (f: ReturnType<typeof setup>) =>
    Array.from((f.nativeElement as HTMLElement).querySelectorAll('.tools-meta > .meta-part'))
      .map((part) => {
        const dot = getComputedStyle(part, '::before').content.match(/^"(.)"/)?.[1] ?? '';
        const words = Array.from(part.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE || node.nodeType === Node.ELEMENT_NODE)
          .map((node) => ((node as Element).tagName === 'BUTTON' ? '[eye]' : text(node as Element)))
          .filter(Boolean)
          .join(' ');
        return `${dot} ${words}`;
      })
      .join(' ')
      .slice(2);
  /** Puts a server page summary on the collection: its rows and whole-binder valuation. */
  const page = (
    f: ReturnType<typeof setup>,
    totalRows: number,
    valuation: { value: number; priced: number; copies: number },
  ) => {
    f.componentRef.setInput('collection', {
      ...f.componentInstance.collection,
      pageData: { totalRows, valuation },
    } as CollectionDetailDto);
    f.detectChanges();
  };

  it('counts the copies without a price, not the rows or the priced copies', () => {
    const f = setup();
    // Two rows, four copies (2 + 1 foil, 1 unpriced).
    expect(meta(f)).toBe('4 cards · $11.00 [eye] · 1 without a price');
    // MtgEngine#428: 12 rows, one of them 9,999 Islands.
    page(f, 12, { value: 245.84, priced: 27, copies: 10033 });
    expect(meta(f)).toBe('10,033 cards · $245.84 [eye] · 10,006 without a price');
    f.destroy();
  });

  it('says nothing about prices when every copy has one', () => {
    const f = setup();
    page(f, 1, { value: 0.82, priced: 1, copies: 1 });
    expect(meta(f)).toBe('1 card · $0.82 [eye]');
    page(f, 30, { value: 999.99, priced: 12480, copies: 12480 });
    expect(meta(f)).toBe('12,480 cards · $999.99 [eye]');
    page(f, 1, { value: 0, priced: 0, copies: 1 });
    expect(meta(f)).toBe('1 card · $0.00 [eye] · 1 without a price');
    f.destroy();
  });

  it('drops the unpriced count with the value when it is hidden', () => {
    const f = setup();
    f.componentInstance.toggleValue();
    page(f, 2, { value: 1, priced: 1, copies: 2 });
    expect(meta(f)).toBe('2 cards · Value hidden [eye]');
    f.componentInstance.toggleValue();
    f.destroy();
  });

  it('leaves the price part off an empty binder', () => {
    const f = setup();
    page(f, 0, { value: 0, priced: 0, copies: 0 });
    expect(meta(f)).toBe('0 cards · $0.00 [eye]');
    f.destroy();
  });

  it('never starts a wrapped meta line with a dot, at 100% and 160% text', () => {
    const f = setup();
    page(f, 12, { value: 245.84, priced: 27, copies: 10033 });
    const host = f.nativeElement as HTMLElement;
    document.body.appendChild(host);
    attached.push(host);
    for (const [width, scale] of [
      [200, '1'],
      [288, '1.6'],
      [160, '1'],
    ] as const) {
      // Inset, so a cut-off dot is still on screen where elementFromPoint can look for it.
      host.style.cssText = `display: block; margin-left: 40px; width: ${width}px; --text-scale: ${scale}`;
      const column = host.querySelector<HTMLElement>('.header-center')!.getBoundingClientRect();
      const parts = Array.from(host.querySelectorAll<HTMLElement>('.meta-part'));
      // A part starts a line when it sits left of the part before it (parts are centred
      // vertically on the eye toggle, so their tops differ within one line).
      const lefts = parts.map((p) => p.getBoundingClientRect().left);
      // (at 160 px every part has a line of its own, so their lefts are equal).
      const starts = lefts.map((left, i) => i === 0 || left <= lefts[i - 1] + 1);
      expect(starts.filter(Boolean).length).withContext(`${width}px wraps`).toBeGreaterThan(1);
      parts.forEach((part, i) => {
        const box = part.getBoundingClientRect();
        const style = getComputedStyle(part);
        const dotWidth = parseFloat(getComputedStyle(part, '::before').width);
        const dotX = box.left + dotWidth / 2;
        const dotY = box.top + box.height / 2;
        const startsLine = starts[i];
        const hit = document.elementFromPoint(dotX, dotY);
        const first = Array.from(part.childNodes).find((n) =>
          n.nodeType === Node.TEXT_NODE ? n.textContent!.trim() : n.nodeType === Node.ELEMENT_NODE,
        )!;
        const range = document.createRange();
        range.selectNodeContents(first);
        const wordsLeft = range.getBoundingClientRect().left;
        if (startsLine) {
          // The dot is cut off at the column edge, and the words start on that edge.
          expect(dotX).withContext(`part ${i} dot at ${width}px`).toBeLessThan(column.left);
          expect(hit === part)
            .withContext(`part ${i} dot is clipped`)
            .toBeFalse();
          expect(Math.round(wordsLeft - column.left))
            .withContext(`part ${i} words`)
            .toBe(0);
        } else {
          expect(hit).withContext(`part ${i} dot is drawn`).toBe(part);
          expect(dotX).toBeGreaterThan(column.left);
        }
        // The gaps are on the 4/8 scale.
        expect(style.columnGap).toBe('8px');
        expect(style.marginLeft).toBe('8px');
      });
    }
    const line = getComputedStyle(host.querySelector('.tools-meta')!);
    // Name and line are one block: no space between them.
    expect([line.rowGap, line.marginTop]).toEqual(['4px', '0px']);
    f.destroy();
  });

  it('turns the value into "Value hidden", drops the unpriced count and presses the eye', () => {
    const f = setup();
    const eye = (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.value-toggle')!;
    expect(eye.getAttribute('aria-pressed')).toBe('false');
    expect(eye.getAttribute('aria-label')).toBe('Hide collection value');
    eye.click();
    f.detectChanges();
    expect(meta(f)).toBe('4 cards · Value hidden [eye]');
    expect(eye.getAttribute('aria-pressed')).toBe('true');
    expect(eye.getAttribute('aria-label')).toBe('Show collection value');
    f.destroy();
  });

  it('asks the page to open or close its insights, and says which it is', () => {
    const f = setup();
    const asked: boolean[] = [];
    f.componentInstance.insightsOpenChange.subscribe((open) => asked.push(open));
    const insights = button(f, 'Insights');
    expect(insights.getAttribute('aria-expanded')).toBe('false');
    insights.click();
    f.componentRef.setInput('insightsOpen', true);
    f.detectChanges();
    expect(insights.getAttribute('aria-expanded')).toBe('true');
    insights.click();
    expect(asked).toEqual([true, false]);
    f.destroy();
  });

  /** A header button by its visible label. */
  function button(f: ReturnType<typeof setup>, label: string): HTMLButtonElement {
    return Array.from((f.nativeElement as HTMLElement).querySelectorAll('button')).find(
      (b) => text(b) === label,
    ) as HTMLButtonElement;
  }
  const menu = () => document.querySelector<HTMLElement>('.export-menu:not([data-leaving])');
  const menuItem = (label: string) =>
    Array.from(menu()!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (b) => text(b.querySelector('.menu-label')) === label,
    )!;

  /** Opens the Export menu from its button, attached so focus can move. */
  function openMenu(f: ReturnType<typeof setup>) {
    const trigger = button(f, 'Export');
    attached.push(document.body.appendChild(f.nativeElement));
    trigger.focus();
    trigger.click();
    f.detectChanges();
    return trigger;
  }

  it('closes the menu and moves focus to Insights only on a connection loss with Export open', () => {
    const f = setup();
    const status = TestBed.inject(ToastService);
    const trigger = openMenu(f);
    menuItem('Full CSV').focus();
    status.setStatus('Offline');
    TestBed.flushEffects();
    f.detectChanges();
    expect(menu()).toBeNull();
    expect(trigger.disabled).toBeTrue();
    expect(document.activeElement).toBe(button(f, 'Insights'));
    status.setStatus(null);
    TestBed.flushEffects();
    f.detectChanges();
    trigger.click();
    f.detectChanges();
    expect(menu()).not.toBeNull();
    trigger.click();
    f.detectChanges();
    trigger.focus();
    status.setStatus('Offline');
    TestBed.flushEffects();
    f.detectChanges();
    expect(document.activeElement).not.toBe(button(f, 'Insights'));
  });

  it('turns Import and Export off offline with the reason, and gives them back online', () => {
    const f = setup();
    const status = TestBed.inject(ToastService);
    status.setStatus('Offline');
    f.detectChanges();
    for (const label of ['Import', 'Export']) {
      const b = button(f, label);
      expect(b.disabled).withContext(label).toBeTrue();
      expect(b.title).withContext(label).toBe(NEEDS_CONNECTION);
      expect(b.getAttribute('aria-describedby')).withContext(label).toBe(NEEDS_CONNECTION_ID);
    }
    status.setStatus(null);
    f.detectChanges();
    expect(button(f, 'Import').disabled).toBeFalse();
    expect(button(f, 'Export').getAttribute('aria-describedby')).toBeNull();
  });

  it('opens a menu of Full CSV, Plain text and More formats…, and says it exports the whole binder', () => {
    const f = setup();
    const trigger = openMenu(f);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe(menu()!.id);
    expect(document.getElementById(trigger.getAttribute('aria-controls')!)).toBe(menu());
    expect(menu()!.parentElement).toBe(document.body);
    expect(
      Array.from(menu()!.querySelectorAll('[role="menuitem"]')).map((i) => [
        text(i.querySelector('.menu-label')),
        i.querySelector('.menu-hint') && text(i.querySelector('.menu-hint')),
      ]),
    ).toEqual([
      ['Full CSV', 'Every column, for a spreadsheet'],
      ['Plain text', '"4 Lightning Bolt (2XM)" lines'],
      ['More formats…', null],
    ]);
    expect(text(menu()!.querySelector('.menu-note'))).toBe(
      'Exports the whole binder, not just the filtered cards.',
    );
    expect(document.activeElement).toBe(menuItem('Full CSV'));
    f.destroy();
  });

  it('closes the menu on Escape and gives focus back to Export', () => {
    const f = setup();
    const trigger = openMenu(f);
    menu()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    f.detectChanges();
    expect(menu()).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
    f.destroy();
  });

  it('closes the menu on a second press of Export or a click outside, leaving focus alone', () => {
    const f = setup();
    const trigger = openMenu(f);
    trigger.click();
    f.detectChanges();
    expect(menu()).toBeNull();
    openMenu(f);
    menu()!.click();
    f.detectChanges();
    expect(menu()).withContext('a click inside keeps it open').not.toBeNull();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    attached.push(elsewhere);
    elsewhere.focus();
    elsewhere.click();
    f.detectChanges();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
    f.destroy();
  });

  it('hangs the menu right-aligned under Export and follows it when the window resizes', () => {
    const f = setup();
    const trigger = button(f, 'Export');
    const at = { left: 300, right: 400, top: 20, bottom: 56 };
    spyOn(trigger, 'getBoundingClientRect').and.callFake(
      () => ({ ...at, width: at.right - at.left, height: at.bottom - at.top }) as DOMRect,
    );
    window.dispatchEvent(new Event('resize'));
    expect(trigger.getBoundingClientRect).not.toHaveBeenCalled();
    openMenu(f);
    const box = () => {
      const s = menu()!.style;
      return [s.left, s.top, s.width];
    };
    // Its right edge on the button's (400 - 264), 4 px under it.
    expect(box()).toEqual(['136px', '60px', '264px']);
    at.left = 260;
    at.right = 360;
    window.dispatchEvent(new Event('resize'));
    f.detectChanges();
    expect(box()).toEqual(['96px', '60px', '264px']);
    f.destroy();
  });

  /** Lets a download's promise chain run to its end (one macrotask). */
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  /** The toasts on screen, as "kind: message". */
  function toasts(): string[] {
    let shown: Toast[] = [];
    TestBed.inject(ToastService)
      .toasts$.subscribe((t) => (shown = t))
      .unsubscribe();
    return shown.map((t) => `${t.kind}: ${t.message}`);
  }

  it('downloads the whole binder as Full CSV or Plain text straight from the menu', async () => {
    const f = setup();
    const saved: string[] = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    const trigger = openMenu(f);
    menuItem('Full CSV').click();
    f.detectChanges();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.classList).toContain('is-loading');
    expect(trigger.getAttribute('aria-busy')).toBe('true');
    const csv = http.expectOne((r) => r.url === '/api/collections/collection/export');
    expect(csv.request.params.get('format')).toBe('csv');
    csv.flush(new Blob(['x']), {
      headers: new HttpHeaders({ 'Content-Disposition': 'attachment; filename=binder.csv' }),
    });
    await settle();
    f.detectChanges();
    expect(trigger.classList).not.toContain('is-loading');
    expect(trigger.hasAttribute('aria-busy')).toBeFalse();

    openMenu(f);
    menuItem('Plain text').click();
    const txt = http.expectOne((r) => r.url === '/api/collections/collection/export');
    expect(txt.request.params.get('format')).toBe('text');
    txt.flush(new Blob(['x']));
    await settle();
    expect(saved).toEqual(['binder.csv', 'collection.txt']);
    expect(toasts()).toEqual([
      'success: binder.csv downloaded.',
      'success: collection.txt downloaded.',
    ]);
    f.destroy();
  });

  it('says a menu download failed, and starts no second download while one is running', async () => {
    const f = setup();
    openMenu(f);
    menuItem('Full CSV').click();
    f.detectChanges();
    openMenu(f);
    menuItem('Plain text').click();
    const only = http.expectOne((r) => r.url === '/api/collections/collection/export');
    expect(only.request.params.get('format')).toBe('csv');
    only.flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    f.detectChanges();
    expect(toasts()).toEqual(['error: Download failed. Please try again.']);
    expect(button(f, 'Export').classList).not.toContain('is-loading');
    f.destroy();
  });

  /**
   * Opens the export dialog through the Export menu's "More formats…" (MtgEngine#366) and
   * answers its limits request (#329) with `limits`, or leaves it pending when `limits` is
   * 'pending'.
   */
  function openExport(
    f: ReturnType<typeof setup>,
    limits: CollectionExportPresetLimits[] | 'pending' = [],
  ) {
    const trigger = openMenu(f);
    menuItem('More formats…').click();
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
    (document.querySelector('app-export-dialog .modal-close-btn') as HTMLButtonElement).click();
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
    expect(text(exportRow('TCGplayer Mass Entry').querySelector('.export-desc'))).toBe(
      'Text list for pasting into TCGplayer. Combines finishes into one count per printing.',
    );
    await downloadFrom('TCGplayer Mass Entry', (request) => request.flush(new Blob(['x'])));
    f.detectChanges();
    expect(text(document.querySelector('app-export-dialog .export-status'))).toBe(
      'collection-tcgplayer-mass-entry.txt downloaded.',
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

  it('offers Full CSV first, then plain text, the four CSV presets and Mass Entry', () => {
    const f = setup();
    // Closed until Export is pressed.
    expect(document.querySelector('app-export-dialog')).toBeNull();
    openExport(f);

    const dialog = document.querySelector('app-export-dialog .export-modal')!;
    // Download only: a whole collection is a file, not a paste (plan on MtgEngine#117).
    expect(dialog.querySelector('button[aria-label^="Copy "]')).toBeNull();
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
      'TCGplayer Mass Entry',
    ]);
    // Full CSV keeps everything the file writes, and the import reads all of it back (MtgEngine#338).
    expect(exportRow('Full CSV').querySelector('.export-desc')!.textContent!.trim()).toBe(
      'Keeps everything: printings, finishes, prices, tags and notes.',
    );
    // Plain text is what the export writes: a line per card and finish, *F* foil, *E* etched,
    // then a details suffix. The import reads it back (MtgEngine#412), so the row says so.
    expect(exportRow('Plain text').querySelector('.export-desc')!.textContent!.trim()).toBe(
      'One line per card and finish: the count, the name (*F* foil, *E* etched), then its details. Imports back here with its finish, language, board and notes.',
    );
    for (const app of ['ManaBox', 'Moxfield', 'Archidekt', 'TCGplayer']) {
      expect(exportRow(app).querySelector('.export-desc')!.textContent)
        .withContext(app)
        .toContain(`For ${app}'s`);
    }
    f.destroy();
  });

  it('describes the Mass Entry download with its own finish warning and fixed limits', () => {
    const f = setup();
    openExport(f, 'pending');
    // The server's words; the screen says regular where it says nonfoil (MtgEngine#998).
    const warning =
      '2 foil cards will be written without their finish. Imported back here, they count as nonfoil when the printing has it.';
    const note = 'Language, condition and board are not included.';
    http.expectOne('/api/collections/collection/export/limits').flush({
      presets: [
        { format: 'tcgplayer', warnings: [], fixed: ['No Scryfall ID.'] },
        { format: 'tcgplayer-mass-entry', warnings: [warning], fixed: [note] },
      ],
    });
    f.detectChanges();
    expect(notice()).toBe(
      'TCGplayer Mass Entry changes or leaves out some of this collection. Full CSV keeps everything.',
    );
    expect(tcgWarningTexts()).toEqual([]);
    const row = exportRow('TCGplayer Mass Entry');
    expect(text(row.querySelector('.export-warning'))).toBe(
      warning.replace('as nonfoil', 'as regular'),
    );
    expect(text(row.querySelector('.export-note'))).toBe(note);
    const button = row.querySelector('button[aria-label="Download TCGplayer Mass Entry file"]')!;
    expect(text(document.getElementById(button.getAttribute('aria-describedby')!))).toBe(
      `${warning.replace('as nonfoil', 'as regular')} ${note}`,
    );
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
      ['TCGplayer Mass Entry', 'tcgplayer-mass-entry'],
    ];

    for (const [label, format] of expected) {
      await downloadFrom(label, (request) => {
        expect(request.request.params.get('format')).withContext(label).toBe(format);
        expect(request.request.responseType).toBe('blob');
        request.flush(new Blob(['x']), {
          headers: new HttpHeaders({
            'Content-Disposition': `attachment; filename=server-${format}.${format === 'tcgplayer-mass-entry' ? 'txt' : 'csv'}`,
          }),
        });
      });
    }

    expect(saved).toEqual([
      'server-csv.csv',
      'server-text.csv',
      'server-manabox.csv',
      'server-moxfield.csv',
      'server-archidekt.csv',
      'server-tcgplayer.csv',
      'server-tcgplayer-mass-entry.txt',
    ]);
    f.destroy();
  });

  it("falls back to the format's own file name when the server sends none", async () => {
    const f = setup();
    openExport(f);
    const saved: string[] = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    const labels = [
      'Full CSV',
      'Plain text',
      'ManaBox',
      'Moxfield',
      'Archidekt',
      'TCGplayer',
      'TCGplayer Mass Entry',
    ];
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
      'collection-tcgplayer-mass-entry.txt',
    ]);
    f.destroy();
  });

  it('closes the export dialog and returns focus to Export', () => {
    const f = setup();
    const trigger = openExport(f);
    (document.querySelector('app-export-dialog .modal-close-btn') as HTMLButtonElement).click();
    f.detectChanges();
    expect(document.querySelector('app-export-dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    f.destroy();
  });
});
