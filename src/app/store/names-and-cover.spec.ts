import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideRouter } from '@angular/router';
import { EffectsRunner, provideEffects } from '@ngrx/effects';
import { provideStore, Store } from '@ngrx/store';
import { CollectionListComponent } from '../collection/collection-list/collection-list.component';
import { CollectionPickerDialogComponent } from '../components/collection-picker-dialog/collection-picker-dialog.component';
import { CoverPickerModalComponent } from '../components/cover-picker-modal/cover-picker-modal.component';
import { DeckDetailComponent } from '../deck/deck-detail/deck-detail.component';
import { DeckListComponent } from '../deck/deck-list/deck-list.component';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { appMetaReducers, appReducers, AuthActions } from './index';
import { CollectionEffects } from './collection/collection.effects';
import { DeckActions } from './deck/deck.actions';
import { DeckEffects } from './deck/deck.effects';

const chosen = 'https://cards.scryfall.io/art_crop/front/c/d/chosen.jpg';
const auto = 'https://cards.scryfall.io/art_crop/front/a/b/auto.jpg';
const explanation = 'No cover chosen. The deck shows art from one of its cards.';
const item = {
  id: 'a',
  name: 'Burn',
  coverUri: chosen,
  cardCount: 60,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-02',
};
const deck = { ...item, format: null, commanderOracleId: null, isPublished: false };
const binder = { ...item, description: 'Keep this' };

function providers() {
  return [
    provideStore(appReducers, { metaReducers: appMetaReducers }),
    provideEffects(DeckEffects, CollectionEffects),
    provideRouter([{ path: 'deck/:id', component: DeckDetailComponent }]),
    provideHttpClient(withInterceptors([authInterceptor])),
    provideHttpClientTesting(),
  ];
}

function open(kind: 'deck' | 'collection') {
  const decks = kind === 'deck';
  const url = '/api/' + kind + 's';
  const component: Type<unknown> = decks ? DeckListComponent : CollectionListComponent;
  TestBed.configureTestingModule({
    imports: [component],
    providers: providers(),
  });
  const store = TestBed.inject(Store);
  const login = (username: string) =>
    store.dispatch(AuthActions.loginSuccess({ username, token: username }));
  login('first');
  const fixture = TestBed.createComponent(component);
  const http = TestBed.inject(HttpTestingController);
  const draw = () => fixture.detectChanges();
  draw();
  if (decks) http.expectOne('/api/decks/folders').flush([]);
  http.expectOne(url).flush([decks ? deck : binder]);
  draw();
  const find = (css: string) => document.querySelector<HTMLInputElement>(css)!;
  const click = (css: string) => {
    find(css).click();
    draw();
  };
  const pick = (action: string) => {
    click('.menu-btn');
    click('[data-id=' + action + ']');
  };
  const type = (css: string, text: string) => {
    const field = find(css);
    field.value = text;
    field.dispatchEvent(new Event('input'));
    draw();
    return field;
  };
  return { url, http, draw, find, click, pick, type, store, login, fixture };
}

describe('Names and cover art (#1143, #1139)', () => {
  afterEach(() => {
    TestBed.inject(EffectsRunner).ngOnDestroy();
    TestBed.inject(HttpTestingController).verify();
  });

  it('the deck header caps the name and discards a draft before a new session blurs it', async () => {
    TestBed.configureTestingModule({
      providers: providers(),
    });
    const harness = await RouterTestingHarness.create('/deck/a');
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/collections/owned-oracle-ids').flush([]);
    http.expectOne('/api/decks/a').flush({ ...deck, cards: [], tags: [], notes: null });
    harness.detectChanges();
    const root = harness.routeNativeElement!;
    root.querySelector('.header-name-wrap')!.dispatchEvent(new MouseEvent('dblclick'));
    harness.detectChanges();
    const input = root.querySelector<HTMLInputElement>('.rename-input')!;
    expect(input.maxLength).toBe(200);
    input.value = 'Private';
    input.dispatchEvent(new Event('input'));
    const store = TestBed.inject(Store);
    store.dispatch(AuthActions.logout());
    store.dispatch(AuthActions.loginSuccess({ token: 'another', username: 'another' }));
    input.dispatchEvent(new FocusEvent('blur'));
    http.expectNone({ method: 'PUT', url: '/api/decks/a' });
  });

  it('text stored over a limit is neither cut nor sent by opening and leaving its field', async () => {
    TestBed.configureTestingModule({ providers: providers() });
    const harness = await RouterTestingHarness.create('/deck/a');
    const http = TestBed.inject(HttpTestingController);
    const put = { method: 'PUT', url: '/api/decks/a' };
    const name = 'd'.repeat(201);
    const notes = 'n'.repeat(8002);
    const stored = { ...deck, name, cards: [], tags: [], notes };
    http.expectOne('/api/collections/owned-oracle-ids').flush([]);
    http.expectOne('/api/decks/a').flush(stored);
    harness.detectChanges();
    const root = harness.routeNativeElement!;

    root.querySelector('.header-name-wrap')!.dispatchEvent(new MouseEvent('dblclick'));
    harness.detectChanges();
    const rename = root.querySelector<HTMLInputElement>('.rename-input')!;
    expect(rename.value).toBe(name);
    rename.blur();
    http.expectNone(put);

    const page = harness.routeDebugElement!.componentInstance as DeckDetailComponent;
    page.pickMore('notes', stored as unknown as Parameters<DeckDetailComponent['pickMore']>[1]);
    harness.detectChanges();
    // ngModel writes the textarea a tick later.
    await harness.fixture.whenStable();
    const field = root.querySelector<HTMLTextAreaElement>('#deck-notes')!;
    expect(field.maxLength).toBe(8000);
    expect(field.value).toBe(notes);
    field.focus();
    field.blur();
    http.expectNone(put);

    // An edit is still sent, so the server can say why it refuses it.
    field.value = notes.slice(1);
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new FocusEvent('blur'));
    const sent = http.expectOne(put);
    expect(sent.request.body).toEqual({ notes: notes.slice(1) });
    sent.flush({ ...stored, notes: notes.slice(1) });
    // The drawer asks for the set list as it opens.
    http.match('/api/cards/sets');
  });

  it('untouched notes are not sent; notes edited up to the limit are, and say it is full', async () => {
    TestBed.configureTestingModule({ providers: providers() });
    const harness = await RouterTestingHarness.create('/deck/a');
    const http = TestBed.inject(HttpTestingController);
    const put = { method: 'PUT', url: '/api/decks/a' };
    const stored = { ...deck, cards: [], tags: [], notes: 'n'.repeat(7999) };
    http.expectOne('/api/collections/owned-oracle-ids').flush([]);
    http.expectOne('/api/decks/a').flush(stored);
    harness.detectChanges();
    const page = harness.routeDebugElement!.componentInstance as DeckDetailComponent;
    page.pickMore('notes', stored as unknown as Parameters<DeckDetailComponent['pickMore']>[1]);
    harness.detectChanges();
    await harness.fixture.whenStable();
    const root = harness.routeNativeElement!;
    const field = root.querySelector<HTMLTextAreaElement>('#deck-notes')!;
    const line = () => root.querySelector('#deck-notes-limit[role=status]')?.textContent?.trim();
    expect(line()).toBe('');
    field.dispatchEvent(new FocusEvent('blur'));
    http.expectNone(put);

    field.value = 'n'.repeat(8000);
    field.dispatchEvent(new Event('input'));
    harness.detectChanges();
    expect(line()).toBe('Notes hold 8,000 characters. Check the end of your text.');
    field.dispatchEvent(new FocusEvent('blur'));
    const sent = http.expectOne(put);
    expect(sent.request.body).toEqual({ notes: 'n'.repeat(8000) });
    sent.flush({ ...stored, notes: 'n'.repeat(8000) });
    http.match('/api/cards/sets');
  });

  for (const state of ['waiting', 'refused'] as const) {
    it('the deck page forgets a ' + state + ' rename when the session changes', async () => {
      TestBed.configureTestingModule({ providers: providers() });
      const harness = await RouterTestingHarness.create('/deck/a');
      const http = TestBed.inject(HttpTestingController);
      const put = { method: 'PUT', url: '/api/decks/a' };
      const stored = { ...deck, cards: [], tags: [], notes: null };
      http.expectOne('/api/collections/owned-oracle-ids').flush([]);
      http.expectOne('/api/decks/a').flush(stored);
      harness.detectChanges();
      const root = harness.routeNativeElement!;
      const rename = () => {
        root.querySelector('.header-name-wrap')!.dispatchEvent(new MouseEvent('dblclick'));
        harness.detectChanges();
        return root.querySelector<HTMLInputElement>('.rename-input');
      };
      const input = rename()!;
      input.value = 'Private';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      const write = http.expectOne(put);
      if (state === 'refused') {
        write.flush({ detail: 'Refused' }, { status: 409, statusText: 'Conflict' });
        // A refused write reads the deck again (MtgEngine#1110).
        http.expectOne({ method: 'GET', url: '/api/decks/a' }).flush(stored);
      }
      const store = TestBed.inject(Store);
      store.dispatch(AuthActions.logout());
      store.dispatch(AuthActions.loginSuccess({ token: 'another', username: 'another' }));
      input.dispatchEvent(new FocusEvent('blur'));
      http.expectNone(put);

      store.dispatch(DeckActions.loadDeck({ id: 'a' }));
      harness.detectChanges();
      http.expectOne('/api/decks/a').flush(stored);
      harness.detectChanges();
      const next = rename();
      expect(next?.value).toBe(deck.name);
      expect(next?.readOnly).toBeFalse();
      http.match('/api/collections/owned-oracle-ids');
    });
  }

  for (const kind of ['collection', 'deck'] as const) {
    const decks = kind === 'deck';
    const field = '#create-' + kind + '-name';
    const put = { method: 'PUT', url: '/api/' + kind + 's/a' };

    // Waiting stays signed out; the others meet the blur with the next account signed in.
    for (const state of ['unsent', 'waiting', 'refused'] as const) {
      it(kind + ' drops a ' + state + ' rename before teardown blur', () => {
        const t = open(kind);
        t.pick('rename');
        const input = t.type('.rename-input', ' Fire ');
        expect(input.maxLength).toBe(200);
        expect(document.activeElement).toBe(input);
        if (state !== 'unsent') {
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
          const write = t.http.expectOne(put);
          expect(write.request.headers.get('Authorization')).toBe('Bearer first');
          expect(write.request.body).toEqual(
            decks
              ? { name: 'Fire' }
              : { name: 'Fire', description: binder.description, coverUri: chosen },
          );
          if (state === 'refused') {
            write.flush({ detail: 'Refused' }, { status: 409, statusText: 'Conflict' });
            t.draw();
            expect(t.find('[role=alert]').textContent?.trim()).toBe('Refused');
          }
          t.store.dispatch(AuthActions.logout());
          if (state === 'waiting') {
            expect(write.cancelled).toBeTrue();
            expect(() => write.flush({ ...item, name: 'Fire' })).toThrowError(/cancelled/);
          }
        } else t.store.dispatch(AuthActions.logout());
        // The old DOM still has its listeners until Angular renders the session change.
        if (state !== 'waiting') t.login('second');
        input.blur();
        t.http.expectNone(put);
      });
    }

    it(
      'New ' + kind + ' explains a missing name for empty and spaces, including form submit',
      () => {
        const t = open(kind);
        t.click('.list-header .create-btn');
        for (const value of ['', '   ']) {
          t.type(field, value);
          const submit = t.find('.modal .submit-btn');
          expect(submit.disabled).toBeTrue();
          expect(submit.title).toBe('Enter a name.');
          t.find('.modal form').dispatchEvent(new Event('submit', { cancelable: true }));
          t.http.expectNone({ method: 'POST', url: t.url });
        }
      },
    );

    it('New ' + kind + ' accepts the DTO boundary and rejects larger form values', () => {
      const t = open(kind);
      t.click('.list-header .create-btn');
      const name = '火'.repeat(200);
      const description = 'b'.repeat(4000);
      expect(t.type(field, name + 'x').maxLength).toBe(200);
      const button = t.find('.modal .submit-btn');
      expect(button.disabled).toBeTrue();
      t.type(field, name);
      if (!decks) {
        const desc = '#create-collection-desc';
        const line = () =>
          document.querySelector(desc + '-limit[role=status]')?.textContent?.trim();
        t.type(desc, description.slice(1));
        expect(line()).toBe('');
        expect(t.type(desc, description + 'x').maxLength).toBe(4000);
        expect(button.disabled).toBeTrue();
        t.type(desc, description);
        expect(line()).toBe('Description holds 4,000 characters. Check the end of your text.');
      }
      expect(button.disabled).toBeFalse();
      expect(button.title).toBe('');
      button.click();
      const sent = t.http.expectOne({ method: 'POST', url: t.url });
      expect(sent.request.body).toEqual(
        decks ? { name, format: null, coverUri: null } : { name, description },
      );
      sent.flush({ ...item, id: 'b', name, cards: [] });
    });
  }

  it('Move Card requires a nonblank new collection name up to 200 characters', () => {
    TestBed.configureTestingModule({
      imports: [CollectionPickerDialogComponent],
      providers: providers(),
    });
    const fixture = TestBed.createComponent(CollectionPickerDialogComponent);
    fixture.componentRef.setInput('allowCreate', true);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const field = root.querySelector<HTMLInputElement>('[placeholder="Collection name"]')!;
    const button = root.querySelector<HTMLButtonElement>('.picker-confirm')!;
    const names: string[] = [];
    fixture.componentInstance.confirmed.subscribe(({ newName }) => names.push(newName!));
    const enter = (value: string) => {
      field.value = value;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    expect(field.maxLength).toBe(200);
    for (const value of ['   ', 'x'.repeat(201)]) {
      enter(value);
      expect(button.disabled).toBeTrue();
      fixture.componentInstance.confirm();
      expect(names).toEqual([]);
    }
    enter('x'.repeat(200));
    button.click();
    expect(names).toEqual(['x'.repeat(200)]);
  });

  it('a collection with chosen art offers neither removal nor a deck explanation', () => {
    const t = open('collection');
    t.pick('cover');
    expect(t.find('.cp-modal')).not.toBeNull();
    expect(t.find('.cp-remove')).toBeNull();
    expect(t.find('.cp-modal').textContent).not.toContain(explanation);
  });

  it('choosing a cover drops the explanation at once, and a refused choice does not bring it back', () => {
    const t = open('deck');
    const list = () => t.find('.list-shell [aria-live=polite]').textContent?.trim();
    const put = { method: 'PUT', url: '/api/decks/a' };
    t.pick('cover');
    t.click('.cp-remove');
    t.http.expectOne(put).flush({ ...deck, coverUri: null, cards: [], tags: [], notes: null });
    t.http.expectOne('/api/decks').flush([{ ...deck, coverUri: null, autoCoverUri: auto }]);
    t.draw();
    expect(list()).toBe(explanation);

    t.pick('cover');
    t.fixture.debugElement
      .query(By.directive(CoverPickerModalComponent))
      .triggerEventHandler('coverSelected', chosen);
    t.draw();
    expect(list()).toBe('');
    // The row still holds the old automatic art until the list is read again.
    t.pick('cover');
    expect(t.find('.cp-modal').textContent).not.toContain(explanation);
    t.fixture.debugElement
      .query(By.directive(CoverPickerModalComponent))
      .triggerEventHandler('closed', undefined);
    t.draw();
    t.http.expectOne(put).flush({ detail: 'Refused' }, { status: 409, statusText: 'Conflict' });
    for (const read of t.http.match('/api/decks'))
      read.flush([{ ...deck, coverUri: null, autoCoverUri: auto }]);
    t.draw();
    expect(list()).toBe('');
  });

  for (const art of [auto, null]) {
    it(
      'announces removal and explains the replacement only when the list supplies art: ' + !!art,
      () => {
        const t = open('deck');
        t.pick('cover');
        expect(t.find('.cp-modal').textContent).not.toContain(explanation);
        t.click('.cp-remove');
        const write = t.http.expectOne({ method: 'PUT', url: '/api/decks/a' });
        expect(write.request.body).toEqual({ coverUri: null });
        write.flush({ ...deck, coverUri: null, cards: [], tags: [], notes: null });
        t.draw();
        expect(t.find('.list-shell').textContent).not.toContain(explanation);
        t.http.expectOne('/api/decks').flush([{ ...deck, coverUri: null, autoCoverUri: art }]);
        t.draw();
        const status = t.find('.list-shell [aria-live=polite]');
        expect(status?.textContent?.trim()).toBe(art ? explanation : '');
        t.pick('cover');
        expect(t.find('.cp-remove')).toBeNull();
        expect(t.find('.cp-modal').textContent?.includes(explanation)).toBe(!!art);
      },
    );
  }
});
