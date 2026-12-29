import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionBulkToolsComponent } from './collection-bulk-tools.component';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { saveAuth, clearAuth } from '../../services/auth-storage';
import { CollectionCardDto } from '../../models/collection.models';

// MtgEngine#1077: with a Finish filter on, a merged tile stands for one finish, and Remove takes
// only that finish from its rows.
describe('CollectionBulkToolsComponent, remove one finish', () => {
  let fixture: ComponentFixture<CollectionBulkToolsComponent>;
  let http: HttpTestingController;

  const row = (id: string, quantity: number, quantityFoil: number, quantityEtched = 0) =>
    ({ id, oracleId: 'card', scryfallId: id, quantity, quantityFoil, quantityEtched }) as never;
  const two: CollectionCardDto[] = [row('a', 1, 1), row('b', 0, 1, 2)];
  const text = (selector: string) => document.querySelector(selector)?.textContent?.trim();
  const click = (selector: string) => {
    document.querySelector<HTMLButtonElement>(selector)!.click();
    fixture.detectChanges();
  };

  async function open(
    finish: string,
    {
      cards = two,
      ids = cards.map((c) => c.id),
      merged = true,
      others = false,
    }: { cards?: CollectionCardDto[]; ids?: string[]; merged?: boolean; others?: boolean } = {},
  ) {
    fixture = TestBed.createComponent(CollectionBulkToolsComponent);
    const inputs = {
      collectionId: 'col',
      selectedIds: new Set(ids),
      cards,
      merged,
      mayHideCopies: merged && !!finish,
      otherFiltersHide: others,
      finishFilter: finish,
      open: true,
    };
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    await fixture.whenStable();
    http.match((r) => r.url.endsWith('/filter-choices')).forEach((r) => r.flush({ types: [] }));
  }

  /** Accepts the confirm and hands back the request it sent. */
  function send() {
    click('.bulk-remove');
    click('app-confirm-dialog .confirm-ok');
    return http.expectOne('/api/collections/col/cards/bulk');
  }
  const answer = (more: object = {}) => ({
    undoToken: 'u',
    expiresAt: '2999-01-01T00:00:00Z',
    affected: 2,
    ...more,
  });
  const offered = () => TestBed.inject(CollectionUndoService).offer()?.label;

  beforeEach(() => {
    saveAuth('token', 'Owner');
    TestBed.configureTestingModule({
      imports: [CollectionBulkToolsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    clearAuth();
    fixture?.destroy();
    TestBed.inject(CollectionUndoService).hide();
    http.match((r) => r.url.endsWith('/filter-choices'));
    http.match('/api/collections/owned').forEach((r) => r.flush([]));
  });

  it('says an edit reaches every copy, apart from what Remove takes', async () => {
    await open('foil');
    expect(text('.bulk-body > p')).toBe(
      'Tags, condition and location change on every copy, including the Regular and Etched ' +
        'copies your filters leave out. Other printings hidden by filters are not changed.',
    );
  });

  it('keeps the usual note where Remove takes whole rows', async () => {
    await open('foil', { merged: false });
    expect(text('.bulk-body > p')).toBe(
      'Every copy is changed, including Regular and Etched copies your filters leave out.',
    );
  });

  it('keeps the usual note where the finish leaves no other copy out', async () => {
    await open('foil', { cards: [row('a', 0, 2)] });
    expect(text('.bulk-body > p')).toBe('Copies hidden by filters are not changed.');
  });

  for (const [finish, heading, only, button, named] of [
    ['foil', 'Remove 2 foil copies?', 'Only Foil', 'Remove 2 copies', 'Remove 2 foil copies'],
    ['nonfoil', 'Remove 1 regular copy?', 'Only Regular', 'Remove 1 copy', 'Remove 1 regular copy'],
    [
      'etched',
      'Remove 2 etched copies?',
      'Only Etched',
      'Remove 2 copies',
      'Remove 2 etched copies',
    ],
  ])
    it(`asks to remove only the ${finish} copies of the selected rows`, async () => {
      // Each case picks the rows that hold the finish, as the filtered list does.
      const rows = { foil: two, nonfoil: [two[0]], etched: [two[1]] }[finish]!;
      await open(finish, { cards: rows });
      expect(text('.bulk-remove')).toBe(named);
      click('.bulk-remove');
      expect(text('app-confirm-dialog h2')).toBe(heading);
      expect(text('app-confirm-dialog .confirm-lead')).toBe(
        `${only} copies are removed. Other finishes of these cards stay. ` +
          'You can undo this for 5 seconds.',
      );
      expect(text('app-confirm-dialog .confirm-ok')).toBe(button);
    });

  it('says copies of that finish stay where another filter hides them', async () => {
    await open('foil', { others: true });
    click('.bulk-remove');
    expect(text('app-confirm-dialog .confirm-lead')).toBe(
      'Only Foil copies are removed. Other finishes of these cards stay. ' +
        'Foil copies hidden by other filters stay too. You can undo this for 5 seconds.',
    );
  });

  it('sends the finish with what was seen, and names the copies the answer counts', async () => {
    await open('foil');
    const sent = send();
    expect(sent.request.body.finish).toBe('foil');
    expect(sent.request.body.cardIds).toEqual(['a', 'b']);
    expect(sent.request.body.seen).toEqual([
      { board: 'main', quantity: 1, quantityFoil: 1, quantityEtched: 0 },
      { board: 'main', quantity: 0, quantityFoil: 1, quantityEtched: 2 },
    ]);
    sent.flush(answer({ copiesRemoved: 2 }));
    expect(offered()).toBe('Removed 2 foil copies');
  });

  it('names one removed copy in the singular', async () => {
    await open('foil', { cards: [two[0]] });
    send().flush(answer({ copiesRemoved: 1 }));
    expect(offered()).toBe('Removed 1 foil copy');
  });

  it('never claims one finish when an older API removed the whole rows', async () => {
    await open('foil');
    send().flush(answer());
    // Both rows, every finish: 1 + 1 and 1 + 2 copies.
    expect(offered()).toBe('Removed 5 copies of 1 card, every finish');
  });

  for (const [when, finish, options] of [
    ['there is no Finish filter', '', {}],
    ['printings are not merged', 'foil', { merged: false }],
    ['a selected row holds no copy of the finish', 'etched', {}],
    ['a selected row is not loaded', 'foil', { ids: ['a', 'b', 'gone'] }],
  ] as const)
    it(`removes whole rows, and sends no finish, when ${when}`, async () => {
      await open(finish, options as never);
      click('.bulk-remove');
      expect(text('app-confirm-dialog')).not.toContain('Only ');
      click('app-confirm-dialog .confirm-ok');
      const sent = http.expectOne('/api/collections/col/cards/bulk');
      expect('finish' in sent.request.body).toBeFalse();
    });

  it('sends no finish with an edit made under a Finish filter', async () => {
    await open('foil');
    fixture.componentInstance.tag = 'Keep';
    fixture.componentInstance.apply();
    const sent = http.expectOne('/api/collections/col/cards/bulk');
    expect('finish' in sent.request.body).toBeFalse();
  });

  it('keeps the finish the window opened with while it is up', async () => {
    await open('foil');
    fixture.componentRef.setInput('finishFilter', '');
    fixture.detectChanges();
    expect(send().request.body.finish).toBe('foil');
  });

  it('stays open with the reason and Reload when a row no longer has the finish', async () => {
    await open('foil');
    const closed = jasmine.createSpy('closed');
    fixture.componentInstance.closed.subscribe(closed);
    const detail = 'Some selected cards have no copy in that finish. Reload and try again.';
    send().flush({ detail }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect(text('.bulk-body [role="alert"]')).toBe(detail);
    expect(text('button.bulk-apply')).toBe('Reload');
    expect(closed).not.toHaveBeenCalled();
  });
});
