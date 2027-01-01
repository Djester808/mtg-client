import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionBulkToolsComponent } from './collection-bulk-tools.component';
import { CollectionPickerDialogComponent } from '../collection-picker-dialog/collection-picker-dialog.component';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { saveAuth, clearAuth } from '../../services/auth-storage';
import { CollectionCardDto } from '../../models/collection.models';

// mtg-client#125 review: the Edit dialog is one of the page's dialogs (the Move picker's
// frame), its Undo is the page's one undo banner, and it says when it is working.
describe('CollectionBulkToolsComponent dialog', () => {
  let fixture: ComponentFixture<CollectionBulkToolsComponent>;
  let http: HttpTestingController;
  let opener: HTMLButtonElement;
  let done: HTMLButtonElement;

  const el = () => document.querySelector('.bulk-panel') as HTMLElement;
  const submit = () => el().querySelector('button[type=submit]') as HTMLButtonElement;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const choose = async (action: string) => {
    (document.querySelector('#bulk-' + action) as HTMLButtonElement).click();
    await settle();
  };
  const removeButton = () => el().querySelector('.bulk-remove') as HTMLButtonElement;
  const confirm = () => document.querySelector('app-confirm-dialog') as HTMLElement | null;
  const confirmButton = (cls: string) => confirm()!.querySelector(cls) as HTMLButtonElement;

  function row(id: string, tags: string[]): CollectionCardDto {
    return { id, oracleId: id, scryfallId: id, quantity: 1, quantityFoil: 0, tags } as never;
  }

  async function open(ids = ['r1', 'r2'], cards: CollectionCardDto[] = []) {
    fixture = TestBed.createComponent(CollectionBulkToolsComponent);
    fixture.componentRef.setInput('collectionId', 'col');
    fixture.componentRef.setInput('selectedIds', new Set(ids));
    fixture.componentRef.setInput('cards', cards);
    opener.focus();
    fixture.componentRef.setInput('open', true);
    await settle();
    http
      .match((r) => r.url.endsWith('/filter-choices'))
      .forEach((r) => r.flush({ types: [], tags: [] }));
  }

  beforeEach(() => {
    saveAuth('token', 'Owner');
    TestBed.configureTestingModule({
      imports: [CollectionBulkToolsComponent, CollectionPickerDialogComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    opener = document.createElement('button');
    opener.className = 'select-edit-btn';
    done = document.createElement('button');
    done.className = 'select-done';
    document.body.append(opener, done);
  });
  afterEach(() => {
    clearAuth();
    fixture?.destroy();
    opener.remove();
    done.remove();
    TestBed.inject(CollectionUndoService).hide();
    // Switching away from Add tag cancels its tag list request; only live ones are answered.
    http
      .match((r) => r.url.endsWith('/filter-choices'))
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush({ types: [], tags: [] }));
    // An edit answered without its rows makes the owned counts reload.
    http.match('/api/collections/owned').forEach((r) => r.flush([]));
    http.verify();
  });

  it('starts on the chosen tab, not the icon-only Close', async () => {
    await open();
    expect(document.activeElement?.id).toBe('bulk-tag');
  });

  it('offers Undo in the shared banner, naming what changed, and keeps no notice of its own', async () => {
    await open();
    removeButton().click();
    await settle();
    confirmButton('.confirm-ok').click();
    http.expectOne('/api/collections/col/cards/bulk').flush({
      undoToken: 'undo-1',
      expiresAt: new Date(Date.now() + 60000).toISOString(),
      affected: 2,
    });
    await settle();
    const offer = TestBed.inject(CollectionUndoService).offer();
    expect(offer?.token).toBe('undo-1');
    expect(offer?.label).toBe('Removed 2 cards');
    expect(offer?.undoneLabel).toBe('Bulk edit undone.');
    expect(offer?.collections).toEqual(['col']);
    expect(offer?.kind).toBe('remove');
    expect(offer?.owner).toBe('Owner');
    expect(document.querySelector('.bulk-undo-notice')).toBeNull();
  });

  it('names each kind of edit in its undo offer', async () => {
    const labels: string[] = [];
    await open(['r1'], [row('r1', ['Trade'])]);
    for (const [action, expected] of [
      ['tag', 'Added tag “Keep” to 1 card'],
      ['untag', 'Removed tag “Trade” from 1 card'],
      ['condition', 'Set 1 card to LP'],
    ]) {
      fixture.componentRef.setInput('open', true);
      await settle();
      await choose(action);
      const page = fixture.componentInstance;
      page.tag = action === 'tag' ? 'Keep' : 'Trade';
      page.condition = 'LP';
      page.apply();
      http
        .expectOne('/api/collections/col/cards/bulk')
        .flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 1 });
      labels.push(TestBed.inject(CollectionUndoService).offer()!.label!);
      expect(labels.at(-1)).toBe(expected);
      expect(TestBed.inject(CollectionUndoService).offer()!.kind).toBe('edit');
      fixture.componentRef.setInput('open', false);
      await settle();
    }
    // No condition chosen: the banner names it the way the picker does.
    fixture.componentRef.setInput('open', true);
    await settle();
    await choose('condition');
    fixture.componentInstance.condition = '';
    fixture.componentInstance.apply();
    http
      .expectOne('/api/collections/col/cards/bulk')
      .flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 1 });
    expect(TestBed.inject(CollectionUndoService).offer()!.label).toBe('Set 1 card to Unspecified');
  });

  it('shows the action as loading and the form as busy while the request runs', async () => {
    await open();
    await choose('condition');
    submit().focus();
    submit().click();
    await settle();
    expect(submit().classList).toContain('is-loading');
    expect(el().getAttribute('aria-busy')).toBe('true');
    // A disabled button drops keyboard focus to the page; the busy action keeps it.
    expect(document.activeElement).toBe(submit());
    expect(submit().getAttribute('aria-disabled')).toBe('true');
    http
      .expectOne('/api/collections/col/cards/bulk')
      .flush(null, { status: 503, statusText: 'Offline' });
    await settle();
    expect(submit().classList).not.toContain('is-loading');
    expect(el().getAttribute('aria-busy')).toBe('false');
  });

  it('has no Remove tab: a danger button after Cancel and Apply names the count', async () => {
    await open(['r1', 'r2', 'r3']);
    expect(document.querySelector('#bulk-remove')).toBeNull();
    const row = Array.from(el().querySelectorAll<HTMLElement>('.bulk-actions button'));
    expect(row.map((b) => b.className.split(' ')[0])).toEqual([
      'bulk-cancel',
      'bulk-apply',
      'bulk-remove',
    ]);
    expect(removeButton().type).toBe('button');
    expect(removeButton().textContent?.trim()).toBe('Remove 3 cards');
    // Tab order is document order: the tabs, the mode's fields, then the three buttons.
    const order = Array.from(
      el().querySelectorAll<HTMLElement>('[role=tab], input, .bulk-actions button'),
    );
    expect(order.indexOf(el().querySelector('.bulk-cancel')!)).toBeGreaterThan(
      order.indexOf(el().querySelector('input')!),
    );
    expect(order.at(-1)).toBe(removeButton());
  });

  it('asks "Remove 2 cards?" first and sends nothing until it is confirmed', async () => {
    await open();
    expect(confirm()).toBeNull();
    // A tap on a button focuses it (the confirm hands focus back to what had it).
    removeButton().focus();
    removeButton().click();
    await settle();
    http.expectNone('/api/collections/col/cards/bulk');
    expect(confirm()!.querySelector('h2')?.textContent?.trim()).toBe('Remove 2 cards?');
    expect(confirm()!.textContent).toContain('You can undo this for 5 seconds.');
    expect(confirmButton('.confirm-ok').textContent?.trim()).toBe('Remove 2 cards');
    // Cancel is the first control and holds focus, so Enter on arrival cannot remove.
    expect(document.activeElement).toBe(confirmButton('.confirm-cancel'));
    confirmButton('.confirm-cancel').click();
    await settle();
    expect(confirm()).toBeNull();
    expect(el()).not.toBeNull();
    // Focus goes back to Remove, the control that asked.
    expect(document.activeElement).toBe(removeButton());
    http.expectNone('/api/collections/col/cards/bulk');
    removeButton().click();
    await settle();
    confirmButton('.confirm-ok').click();
    const req = http.expectOne('/api/collections/col/cards/bulk');
    expect(req.request.body.action).toBe('remove');
    expect(req.request.body.cardIds).toEqual(['r1', 'r2']);
    req.flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 2 });
    await settle();
    expect(confirm()).toBeNull();
  });

  const sendRemove = async () => {
    removeButton().click();
    await settle();
    confirmButton('.confirm-ok').click();
    return http.expectOne('/api/collections/col/cards/bulk');
  };
  const footerButtons = () =>
    Array.from(el().querySelectorAll('.bulk-actions button'), (b) => b.textContent!.trim());

  it('sends the counts each selected row shows, one per id in selection order (#997)', async () => {
    const shown = (id: string, more: Partial<CollectionCardDto>) => ({ ...row(id, []), ...more });
    await open(
      ['r2', 'r1'],
      [
        shown('r1', { board: 'commander' }),
        shown('r3', { quantity: 7 }),
        shown('r2', { board: 'side', quantity: 3, quantityFoil: 1, quantityEtched: 2 }),
      ],
    );
    const req = await sendRemove();
    expect(req.request.body.seen).toEqual([
      { board: 'side', quantity: 3, quantityFoil: 1, quantityEtched: 2 },
      { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 0 },
    ]);
    req.flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 2 });
    http.match('/api/collections/owned').forEach((r) => r.flush([]));
  });

  it('keeps the counts from when it opened, not ones read behind it (#997)', async () => {
    await open(['r1'], [row('r1', [])]);
    fixture.componentRef.setInput('cards', [{ ...row('r1', []), quantity: 7 }]);
    await settle();
    const req = await sendRemove();
    expect(req.request.body.seen.map((seen: { quantity: number }) => seen.quantity)).toEqual([1]);
    req.flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 1 });
    http.match('/api/collections/owned').forEach((r) => r.flush([]));
  });

  it('sends nothing from Enter while only Reload is offered (#997)', async () => {
    await open(['r1'], [row('r1', [])]);
    (await sendRemove()).flush(
      { detail: 'Some cards changed. Reload and try again.' },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();
    const tag = el().querySelector<HTMLInputElement>('input[name=tag]')!;
    tag.value = 'Trade';
    tag.dispatchEvent(new Event('input'));
    // Enter in a field submits its form.
    el().querySelector('form')!.requestSubmit();
    await settle();
    http.expectNone('/api/collections/col/cards/bulk');
  });

  for (const [status, detail] of [
    [409, 'Some cards changed. Reload and try again.'],
    [404, 'One or more selected cards are no longer in this collection.'],
  ] as const) {
    it(`offers Reload in place of the edits after a ${status}, and closes once asked (#997)`, async () => {
      await open(['r1'], [row('r1', [])]);
      const asked = jasmine.createSpy('reload');
      const closed = spyOn(fixture.componentInstance.closed, 'emit');
      (
        fixture.componentInstance as unknown as { reload?: { subscribe(f: () => void): void } }
      ).reload?.subscribe(asked);
      (await sendRemove()).flush({ detail }, { status, statusText: 'Refused' });
      await settle();

      expect(el().querySelector('[role=alert]')?.textContent?.trim()).toBe(detail);
      expect(footerButtons()).toEqual(['Cancel', 'Reload']);
      expect(document.activeElement?.textContent?.trim()).toBe('Reload');
      expect(asked).not.toHaveBeenCalled();

      (document.activeElement as HTMLButtonElement).click();
      expect(asked).toHaveBeenCalledTimes(1);
      expect(closed).toHaveBeenCalledTimes(1);
    });
  }

  it('keeps the edits after another failure, and brings them back on another tab (#997)', async () => {
    await open(['r1'], [row('r1', [])]);
    (await sendRemove()).flush({}, { status: 500, statusText: 'Down' });
    await settle();
    expect(footerButtons()).not.toContain('Reload');
    expect(removeButton()).not.toBeNull();

    (await sendRemove()).flush(
      { detail: 'Some cards changed. Reload and try again.' },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();
    await choose('condition');
    expect(footerButtons()).toEqual(['Cancel', 'Set condition', 'Remove 1 card']);
  });

  it('spends Escape on the confirm only, so the Edit dialog stays open under it', async () => {
    await open();
    const closed = spyOn(fixture.componentInstance.closed, 'emit');
    removeButton().click();
    await settle();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await settle();
    expect(confirm()).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('shows loading on the Remove button only, and keeps the dialog on a failed remove', async () => {
    await open();
    removeButton().click();
    await settle();
    confirmButton('.confirm-ok').click();
    // Not settle(): the request's 20 s limit is a pending timer until it is answered.
    fixture.detectChanges();
    expect(removeButton().classList).toContain('is-loading');
    expect(submit().classList).not.toContain('is-loading');
    expect(removeButton().getAttribute('aria-label')).toBe('Removing…');
    expect(removeButton().getAttribute('aria-disabled')).toBe('true');
    expect(submit().getAttribute('aria-disabled')).toBe('true');
    http
      .expectOne('/api/collections/col/cards/bulk')
      .flush(null, { status: 503, statusText: 'Offline' });
    await settle();
    expect(removeButton().classList).not.toContain('is-loading');
    expect(el().querySelector('[role=alert]')).not.toBeNull();
    expect(confirm()).toBeNull();
  });

  it('opens again after a remove with no button still spinning or busy', async () => {
    await open();
    removeButton().click();
    await settle();
    confirmButton('.confirm-ok').click();
    http
      .expectOne('/api/collections/col/cards/bulk')
      .flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 2 });
    fixture.componentRef.setInput('open', false);
    await settle();
    fixture.componentRef.setInput('open', true);
    await settle();
    expect(removeButton().classList).not.toContain('is-loading');
    expect(removeButton().getAttribute('aria-label')).toBeNull();
    expect(removeButton().getAttribute('aria-disabled')).toBeNull();
    expect(submit().getAttribute('aria-disabled')).toBeNull();
  });

  it('turns Remove off for an empty or oversized selection', async () => {
    await open([]);
    expect(removeButton().disabled).toBeTrue();
    fixture.componentRef.setInput(
      'selectedIds',
      new Set(Array.from({ length: 501 }, (_, i) => 'r' + i)),
    );
    await settle();
    expect(removeButton().disabled).toBeTrue();
    fixture.componentRef.setInput(
      'selectedIds',
      new Set(Array.from({ length: 500 }, (_, i) => 'r' + i)),
    );
    await settle();
    expect(removeButton().disabled).toBeFalse();
  });

  it('returns focus to Edit… on Cancel and to Done after an edit clears the selection', async () => {
    await open();
    (el().querySelector('.bulk-cancel') as HTMLButtonElement).click();
    fixture.componentRef.setInput('open', false);
    await settle();
    expect(document.activeElement).toBe(opener);
    fixture.componentRef.setInput('open', true);
    await settle();
    await choose('condition');
    submit().click();
    http
      .expectOne('/api/collections/col/cards/bulk')
      .flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 2 });
    opener.disabled = true;
    fixture.componentRef.setInput('open', false);
    await settle();
    expect(document.activeElement).toBe(done);
  });

  it('keeps Cancel and the action outside the part that scrolls', async () => {
    const tags = Array.from({ length: 12 }, (_, i) => 'tag ' + i);
    await open(['r1'], [row('r1', tags)]);
    await choose('untag');
    const form = el().querySelector('.bulk-form') as HTMLElement;
    const footer = el().querySelector('.bulk-actions') as HTMLElement;
    expect(getComputedStyle(form).overflowY).toBe('auto');
    expect(el().querySelector('.bulk-body')!.contains(footer)).toBeFalse();
    // A short window: the panel shrinks to fit, the form scrolls and the pair stays.
    el().style.maxHeight = '200px';
    await settle();
    const panel = el().getBoundingClientRect();
    const cancel = footer.querySelector('.bulk-cancel')!.getBoundingClientRect();
    expect(cancel.bottom).toBeLessThanOrEqual(panel.bottom);
    expect(cancel.top).toBeGreaterThanOrEqual(panel.top);
    expect(form.scrollHeight).toBeGreaterThan(form.clientHeight);
  });

  // At 200% text on a 667x375 window the three buttons took the room, and the field of the
  // chosen tab was not on screen at all.
  it('keeps room for a whole field at large text on a short window', async () => {
    const root = document.documentElement;
    root.style.setProperty('--text-scale', '2');
    try {
      await open(['r1'], [row('r1', [])]);
      await choose('condition');
      el().style.maxHeight = '420px';
      await settle();
      const form = el().querySelector('.bulk-form') as HTMLElement;
      const pair = el().querySelector('.bulk-pair') as HTMLElement;
      const field = el().querySelector('.bulk-field') as HTMLElement;
      // What the sticky pair leaves of the scroller holds the field whole.
      expect(form.clientHeight - pair.offsetHeight).toBeGreaterThanOrEqual(field.offsetHeight);
    } finally {
      root.style.removeProperty('--text-scale');
    }
  });

  const dropdown = () => el().querySelector('.bulk-field .asm-btn') as HTMLButtonElement;
  const openTags = async () => {
    await choose('untag');
    dropdown().click();
    await settle();
    return Array.from(document.querySelectorAll<HTMLElement>('.asm-menu [role=option]'));
  };

  // MtgEngine#1207: one dropdown in place of a button per tag.
  it('offers the tags to remove in one dropdown that starts at "Choose a tag"', async () => {
    await open(['r1'], [row('r1', ['alpha', 'beta', 'gamma'])]);
    await choose('untag');
    expect(dropdown().textContent!.trim()).toBe('Choose a tag');
    expect(submit().disabled).toBeTrue();
    const options = await openTags();
    expect(options.map((o) => o.textContent!.trim())).toEqual(['alpha', 'beta', 'gamma']);
    options[1].click();
    await settle();
    expect(dropdown().textContent!.trim()).toBe('beta');
    expect(dropdown().getAttribute('aria-label')).toBe('Tag: beta');
    expect(submit().disabled).toBeFalse();
  });

  for (const [count, find] of [
    [10, false],
    [11, true],
  ] as const) {
    it(`${find ? 'gives' : 'does not give'} ${count} tags a find field`, async () => {
      const tags = Array.from({ length: count }, (_, i) => 'tag ' + i);
      await open(['r1'], [row('r1', tags)]);
      await openTags();
      expect(!!document.querySelector('.asm-menu .find input')).toBe(find);
    });
  }

  it('wears the same overlay and panel as the Move dialog', async () => {
    const panel = [
      'borderTopLeftRadius',
      'backgroundColor',
      'borderTopColor',
      'boxShadow',
    ] as const;
    const overlay = ['backgroundColor', 'backdropFilter'] as const;
    // Not the title's words: this window writes them in normal words (MtgEngine#1207).
    const title = ['fontWeight'] as const;
    const read = (frame: string, back: string) => {
      const box = getComputedStyle(document.querySelector(frame)!);
      const shade = getComputedStyle(document.querySelector(back)!);
      const head = getComputedStyle(document.querySelector(frame + ' h2')!);
      return [
        ...panel.map((p) => box[p]),
        ...overlay.map((p) => shade[p]),
        ...title.map((p) => head[p]),
      ];
    };
    await open();
    // A new fixture removes the previous root, so read the Edit dialog first.
    const edit = read('.bulk-panel', '.bulk-overlay');
    const picker = TestBed.createComponent(CollectionPickerDialogComponent);
    picker.detectChanges();
    expect(edit).toEqual(read('.picker-modal', '.picker-overlay'));
    expect(edit[0]).toBe('14px');
    picker.destroy();
  });

  it('writes its title in normal words, naming the count', async () => {
    await open(['r1', 'r2']);
    const title = document.querySelector('#bulk-title')!;
    expect(title.textContent!.trim()).toBe('Edit 2 cards');
    expect(getComputedStyle(title).textTransform).toBe('none');
  });

  // The window grows downward: the message's height is pushed back as a top margin.
  it('holds its top still when a message comes, and gives the margin back', async () => {
    await open();
    const panel = el();
    const nextFrames = () => new Promise((done) => setTimeout(done, 100));
    await nextFrames();
    expect(panel.style.marginTop).toBe('');
    fixture.componentInstance.error.set('Not saved. Try again in a moment.');
    await settle();
    await nextFrames();
    const height = (el().querySelector('.bulk-messages') as HTMLElement).offsetHeight;
    expect(height).toBeGreaterThan(0);
    expect(panel.style.marginTop).toBe(height + 'px');
    fixture.componentInstance.error.set('');
    await settle();
    await nextFrames();
    expect(panel.style.marginTop).toBe('');
  });

  it('moves the focus to the dropdown when it takes the place of the focused tab', async () => {
    await open();
    const tablist = el().querySelector('[role=tablist]') as HTMLElement;
    const tab = el().querySelector('#bulk-tag') as HTMLButtonElement;
    tab.focus();
    const page = fixture.componentInstance;
    const act = el().querySelector('.bulk-act') as HTMLElement;
    tablist.style.display = 'none';
    act.style.display = 'flex';
    page.fit();
    await settle();
    expect(document.activeElement).toBe(act.querySelector('button'));
    expect(el().querySelector('#bulk-panel')!.getAttribute('role')).toBe('group');
    expect(el().querySelector('#bulk-panel')!.getAttribute('aria-label')).toBe('Add tag');
    tablist.style.display = '';
    act.style.display = '';
    page.fit();
    await settle();
    expect(document.activeElement).toBe(tab);
    expect(el().querySelector('#bulk-panel')!.getAttribute('role')).toBe('tabpanel');
  });
});
