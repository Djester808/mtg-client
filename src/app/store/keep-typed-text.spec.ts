import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { toSignal } from '@angular/core/rxjs-interop';
import { provideRouter } from '@angular/router';
import { EffectsRunner, provideEffects } from '@ngrx/effects';
import { provideStore, Store } from '@ngrx/store';
import { CollectionListComponent } from '../collection/collection-list/collection-list.component';
import { DeckListComponent } from '../deck/deck-list/deck-list.component';
import { Toast, ToastService } from '../services/toast.service';
import { appMetaReducers, appReducers, AuthActions } from './index';
import { CollectionEffects } from './collection/collection.effects';
import { DeckEffects } from './deck/deck.effects';

// Drive the two lists through their menus. Only HTTP is held for the test to answer.
const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';
const created = '00000000-0000-4000-8000-000000000003';
const dates = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
const lists = [
  {
    what: 'binder',
    component: CollectionListComponent,
    url: '/api/collections',
    name: '#create-collection-name',
    title: '.col-name',
    tile: 'data-col-id',
    old: 'Old Binder',
  },
  {
    what: 'deck',
    component: DeckListComponent,
    url: '/api/decks',
    name: '#create-deck-name',
    title: '.deck-name',
    tile: 'data-deck-id',
    old: 'Old Deck',
  },
] as const;

for (const list of lists) {
  describe(`${list.what} names (MtgEngine#1091, #1115)`, () => {
    const deck = list.what === 'deck';
    const opener = '.list-header .create-btn';
    const input = '.rename-input';
    const submit = '.modal .submit-btn';
    const cancel = '.modal .cancel-btn';
    const tile = (id: string) => `[${list.tile}="${id}"]`;
    const menu = (id: string) => tile(id) + ' .menu-btn';
    const row = (id: string, name: string) => ({
      id,
      name,
      ...dates,
      cardCount: 0,
      coverUri: null,
      ...(deck
        ? { format: null, folderId: null, commanderOracleId: null, isPublished: false }
        : { description: 'Notes', kind: 'collection' }),
    });
    const original = row(first, list.old);
    const other = row(second, 'Other');

    let f: ComponentFixture<unknown>;
    let http: HttpTestingController;
    let toasts: () => Toast[];
    const el = <E extends HTMLElement = HTMLInputElement>(css: string) =>
      (f.nativeElement as HTMLElement).querySelector<E>(css)!;
    const title = (id: string) => el(tile(id) + ' ' + list.title)?.textContent?.trim();
    const messages = () => toasts().map(({ kind, message }) => [kind, message]);
    const draw = () => f.detectChanges();

    function loadList() {
      f = TestBed.createComponent(list.component as Type<unknown>);
      draw();
      http.expectOne({ method: 'GET', url: list.url }).flush([original, other]);
      if (deck) http.expectOne({ method: 'GET', url: '/api/decks/folders' }).flush([]);
      draw();
    }

    beforeEach(() => {
      jasmine.clock().install();
      if (deck) localStorage.removeItem('deck-folder');
      TestBed.configureTestingModule({
        imports: [list.component],
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          provideRouter([]),
          provideStore(appReducers, { metaReducers: appMetaReducers }),
          provideEffects(CollectionEffects, DeckEffects),
        ],
      });
      http = TestBed.inject(HttpTestingController);
      toasts = TestBed.runInInjectionContext(() =>
        toSignal(TestBed.inject(ToastService).toasts$, { requireSync: true }),
      );
      loadList();
    });

    afterEach(() => {
      // Stop repeat() before TestBed completes the session-bound effects' action stream.
      TestBed.inject(EffectsRunner).ngOnDestroy();
      if (deck) localStorage.removeItem('deck-folder');
      jasmine.clock().uninstall();
      http.verify();
    });

    function type(css: string, value: string) {
      const field = el(css);
      field.value = value;
      field.dispatchEvent(new Event('input'));
      draw();
    }

    function press(css: string, key: string) {
      el(css).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      draw();
    }

    function click(css: string) {
      el(css).click();
      draw();
    }

    function advance(ms: number) {
      jasmine.clock().tick(ms);
      draw();
    }

    function refuse(write: TestRequest) {
      write.flush({ detail: 'Server broke' }, { status: 500, statusText: 'Server Error' });
    }

    function post(name = 'Typed Name', description: string | null = null) {
      const req = http.expectOne({ method: 'POST', url: list.url });
      expect(req.request.body).toEqual(
        deck ? { name, format: null, coverUri: null } : { name, description },
      );
      return req;
    }

    function acceptCreate(req: TestRequest) {
      req.flush(
        {
          ...dates,
          id: created,
          ...req.request.body,
          cards: [],
          ...(deck
            ? { folderId: null, commanderOracleId: null, legality: null }
            : { coverUri: null, kind: 'collection' }),
        },
        { status: 201, statusText: 'Created' },
      );
    }

    function submitted(draft = 'Typed Name') {
      click(opener);
      type(list.name, draft);
      click(submit);
      return post();
    }

    function edit(id = first) {
      click(menu(id));
      document.querySelector<HTMLElement>('.tile-menu [data-id="rename"]')!.click();
      draw();
    }

    function put(id = first, name = 'Typed Name') {
      const req = http.expectOne({ method: 'PUT', url: list.url + '/' + id });
      expect(req.request.body).toEqual(
        deck ? { name } : { name, description: 'Notes', coverUri: null },
      );
      return req;
    }

    function renaming(draft = 'Typed Name') {
      edit();
      type(input, draft);
      press(input, 'Enter');
      return put();
    }

    function acceptRename(req: TestRequest) {
      const renamed = row(first, req.request.body.name);
      req.flush({
        ...renamed,
        cards: [],
        ...(deck ? { legality: null, tags: [], notes: null } : {}),
      });
      // The deck list reads the server's new order after an edit.
      if (deck) http.expectOne({ method: 'GET', url: list.url }).flush([renamed, other]);
      draw();
    }

    describe('New', () => {
      it('leaves an empty form open with Create disabled and sends nothing on submit', () => {
        click(opener);
        expect(el(submit).disabled).toBeTrue();
        el('.modal form').dispatchEvent(new Event('submit', { cancelable: true }));
        draw();
        expect(document.activeElement).toBe(el(list.name));
        expect(el(list.name).value).toBe('');
        http.expectNone(list.url);
      });

      it('stays open and busy until the answer, and sends once', () => {
        const write = submitted();
        click(submit);
        click(cancel);
        press('.modal', 'Escape');
        expect(el('.modal')).not.toBeNull();
        click('.modal-overlay');
        expect(el('.modal')).not.toBeNull();

        expect(el(submit).textContent!.trim()).toBe('Creating…');
        expect(el(submit).getAttribute('aria-disabled')).toBe('true');
        expect(el(list.name).readOnly).toBeTrue();
        if (deck)
          expect(el<HTMLButtonElement>('app-deck-format-picker .asm-btn').disabled).toBeTrue();
        else expect(el<HTMLTextAreaElement>('#create-collection-desc').readOnly).toBeTrue();
        acceptCreate(write);
        http.expectNone(list.url);
      });

      it('closes on acceptance and adds the trimmed name beside the existing items', () => {
        const write = submitted('  Typed Name  ');
        expect(el(tile(created))).toBeNull();
        acceptCreate(write);
        draw();

        expect(el('.modal')).toBeNull();
        expect(title(created)).toBe('Typed Name');
        expect(title(first)).toBe(list.old);
        expect(messages()).toEqual([]);
      });

      it('keeps the exact draft and shows a refusal only in the window until retry', () => {
        refuse(submitted('  Typed Name  '));
        draw();
        expect(el(list.name).value).toBe('  Typed Name  ');
        expect(el(list.name).readOnly).toBeFalse();
        expect(el('.modal [role=alert]')?.textContent!.trim()).toBe('Server broke');
        expect(messages()).toEqual([]);
        expect(el(cancel).disabled).toBeFalse();

        click(submit);
        expect(el('.modal [role=alert]')).toBeNull();
        acceptCreate(post());
        draw();
        expect(title(created)).toBe('Typed Name');
      });

      if (deck) {
        it('keeps the chosen format on refusal and clears it after Cancel', () => {
          click(opener);
          type(list.name, 'Test');
          const picker = 'app-deck-format-picker .asm-btn';
          click(picker);
          document.querySelector<HTMLElement>('[role=option][title="Commander"]')!.click();
          advance(500);
          click(submit);
          const write = http.expectOne({ method: 'POST', url: list.url });
          expect(write.request.body).toEqual({ name: 'Test', format: 'commander', coverUri: null });
          refuse(write);
          draw();
          expect(el(picker).textContent!.trim()).toBe('Commander');
          click(cancel);
          click(opener);
          expect(el(picker).textContent!.trim()).toBe('No format');
        });
      } else {
        it('keeps the description after a refusal and sends the trimmed correction', () => {
          click(opener);
          type(list.name, 'Binder');
          type('#create-collection-desc', '  Notes  ');
          click(submit);
          refuse(post('Binder', 'Notes'));
          draw();
          expect(el('#create-collection-desc').value).toBe('  Notes  ');
          type('#create-collection-desc', '  Corrected  ');
          click(submit);
          acceptCreate(post('Binder', 'Corrected'));
          draw();
          expect(title(created)).toBe('Binder');
        });
      }

      it('toasts a refusal that arrives after the page is left', () => {
        const write = submitted();
        f.destroy();
        refuse(write);
        expect(messages()).toEqual([['error', 'Server broke']]);
      });

      it('toasts a refusal once when the window was closed before the page was left', () => {
        const write = submitted();
        advance(5000);
        click(cancel);
        f.destroy();
        refuse(write);
        expect(messages()).toEqual([['error', 'Server broke']]);
      });

      it('says what was created when the answer arrives after the page is left', () => {
        const write = submitted();
        f.destroy();
        acceptCreate(write);
        expect(messages()).toEqual([['success', 'Created “Typed Name”.']]);
      });

      for (const [where, offline, target] of [
        ['New', false, opener],
        ['the heading while New is off', true, '.list-header h1'],
      ] as const) {
        it(`Cancel after a failure gives focus to ${where}`, () => {
          refuse(submitted());
          if (offline) TestBed.inject(ToastService).setStatus('Can’t reach the server.');
          draw();
          click(cancel);
          expect(document.activeElement).toBe(el(target));
        });
      }

      it('gives focus to the opener when the connection returns with the answer', () => {
        const status = TestBed.inject(ToastService);
        el(opener).focus();
        const write = submitted();
        status.setStatus('Can’t reach the server.');
        draw();
        status.setStatus(null);
        acceptCreate(write);
        draw();
        expect(document.activeElement).toBe(el(opener));
      });

      function unanswered() {
        const write = submitted();
        advance(4999);
        click(cancel);
        expect(el('.modal')).not.toBeNull();
        advance(1);
        return write;
      }

      for (const [way, leave] of [
        ['Cancel', () => click(cancel)],
        ['Close', () => click('.modal .modal-close-btn')],
        ['Escape', () => press('.modal', 'Escape')],
        ['the backdrop', () => click('.modal-overlay')],
      ] as const) {
        it(`keeps ${way} shut until 5 seconds, then lets it close the window`, () => {
          const write = submitted();
          advance(4999);
          leave();
          expect(el('.modal')).not.toBeNull();
          advance(1);
          leave();
          expect(el('.modal')).toBeNull();
          expect(write.cancelled).toBeFalse();
        });
      }

      it('toasts how the save ended once the window is closed', () => {
        const write = unanswered();
        click(cancel);
        acceptCreate(write);
        draw();
        expect(messages()).toEqual([['success', 'Created “Typed Name”.']]);
        expect(title(created)).toBe('Typed Name');
      });

      it('says it is still saving and that the window can be closed', () => {
        unanswered();
        expect(el('.modal app-save-status [role=status]').textContent).toBe(
          'Still saving. You can close this window.',
        );
      });

      it('restores a missed refusal once and clears it on the next fresh start', () => {
        const write = unanswered();
        click(cancel);
        refuse(write);
        click(opener);

        expect(messages()).toEqual([['error', '“Typed Name” wasn’t created. Server broke']]);
        expect(el(list.name).value).toBe('Typed Name');
        expect(el('.modal [role=alert]').textContent!.trim()).toBe('Server broke');

        click(cancel);
        click(opener);
        expect(el(list.name).value).toBe('');
        expect(el('.modal [role=alert]')).toBeNull();
      });

      it('forgets the failed text on sign-out', () => {
        const write = unanswered();
        click(cancel);
        refuse(write);
        TestBed.inject(Store).dispatch(AuthActions.logout());
        click(opener);
        expect(el(list.name).value).toBe('');
        expect(el('.modal [role=alert]')).toBeNull();
      });

      it('retires an unanswered creation on sign-out and starts with an editable blank form', () => {
        const write = unanswered();
        click(cancel);
        TestBed.inject(Store).dispatch(AuthActions.logout());
        click(opener);
        expect(write.cancelled).toBeTrue();
        expect(el(list.name).value).toBe('');
        expect(el(list.name).readOnly).toBeFalse();
        expect(messages()).toEqual([]);
      });

      it('holds the window again for the next save', () => {
        refuse(unanswered());
        draw();
        click(submit);
        post();
        click(cancel);
        expect(el('.modal')).not.toBeNull();
      });

      it('does not unlock a retry when the first attempt would have timed out', () => {
        const write = submitted();
        advance(4000);
        refuse(write);
        draw();
        click(submit);
        post();
        advance(1000);
        press('.modal', 'Escape');
        expect(el('.modal')).not.toBeNull();
        expect(el(cancel).disabled).toBeTrue();
      });

      it('shows the same save again when reopened, and never writes twice', () => {
        const write = unanswered();
        click(cancel);
        click(opener);
        click(submit);
        expect(el(list.name).value).toBe('Typed Name');
        expect(el(submit).textContent!.trim()).toBe('Creating…');
        acceptCreate(write);
        draw();
        expect(el('.modal')).toBeNull();
        http.expectNone(list.url);
      });
    });

    describe('Rename', () => {
      for (const [what, draft] of [
        ['empty', ''],
        ['only spaces', '   '],
        ['unchanged', list.old],
        ['unchanged after trimming', '  ' + list.old + '  '],
      ]) {
        it(`ends a draft that is ${what} at the original tile without a write`, () => {
          edit();
          type(input, draft);
          press(input, 'Enter');
          expect(el(input)).toBeNull();
          expect(title(first)).toBe(list.old);
          expect(document.activeElement).toBe(el(menu(first)));
          http.expectNone((req) => req.method === 'PUT');
        });
      }

      it('holds the field read-only through a second Enter and Escape and writes once', () => {
        const write = renaming();
        press(input, 'Enter');
        expect(el(input)?.value).toBe('Typed Name');
        press(input, 'Escape');
        expect(el(input)?.readOnly).toBeTrue();
        expect(el('app-save-status [role=status]').textContent).toBe('Saving…');
        acceptRename(write);
        http.expectNone((req) => req.method === 'PUT');
      });

      it('ignores Rename on the same busy tile without a warning or lost draft', () => {
        renaming();
        edit();
        expect(messages()).toEqual([]);
        expect(el(input).value).toBe('Typed Name');
        expect(el(input).readOnly).toBeTrue();
      });

      it('asks once to wait when another tile is picked twice before five seconds', () => {
        renaming();
        advance(4999);
        edit(second);
        edit(second);
        expect(messages()).toEqual([['info', 'Wait until the other name is saved.']]);
        expect(el(tile(first) + ' ' + input).value).toBe('Typed Name');
      });

      it('returns focus to the renamed tile only after the trimmed name is accepted', () => {
        const write = renaming('  Typed Name  ');
        expect(document.activeElement).toBe(el(input));
        acceptRename(write);
        expect(el(input)).toBeNull();
        expect(title(first)).toBe('Typed Name');
        expect(document.activeElement).toBe(el(menu(first)));
        expect(messages()).toEqual([]);
      });

      it('leaves focus on the control chosen after Enter while the answer was pending', () => {
        const write = renaming();
        el(menu(second)).focus();
        acceptRename(write);
        expect(document.activeElement).toBe(el(menu(second)));
        expect(el(input)).toBeNull();
        expect(title(first)).toBe('Typed Name');
      });

      it('keeps the draft and the reason on blur after refusal until Enter retries', () => {
        refuse(renaming('  Typed Name  '));
        draw();
        el(input).blur();
        draw();
        http.expectNone((req) => req.method === 'PUT');
        expect(el(input).value).toBe('  Typed Name  ');
        expect(el(input).readOnly).toBeFalse();
        expect(el(input).getAttribute('aria-invalid')).toBe('true');
        expect(el('app-save-status [role=alert]')?.textContent!.trim()).toBe('Server broke');
        expect(messages()).toEqual([]);

        press(input, 'Enter');
        expect(el('[role=alert]')).toBeNull();
        acceptRename(put());
        expect(title(first)).toBe('Typed Name');
      });

      it('saves a correction on blur even after the previous name was refused', () => {
        refuse(renaming());
        draw();
        type(input, 'Corrected');
        el(input).blur();
        draw();
        expect(el(input).readOnly).toBeTrue();
        acceptRename(put(first, 'Corrected'));
        expect(title(first)).toBe('Corrected');
        expect(document.activeElement).toBe(el(menu(first)));
      });

      it('gives the old name back on Escape after a refusal', () => {
        refuse(renaming());
        draw();
        press(input, 'Escape');
        expect(el(input)).toBeNull();
        expect(title(first)).toBe(list.old);
        expect(document.activeElement).toBe(el(menu(first)));
      });

      it('opens the next tile without the last error and permits the refused text there', () => {
        refuse(renaming());
        draw();
        press(input, 'Escape');
        edit(second);
        expect(el('[role=alert]')).toBeNull();
        expect(el(input).getAttribute('aria-invalid')).toBeNull();
        type(input, 'Typed Name');
        el(input).blur();
        draw();
        expect(el(input).readOnly).toBeTrue();
        put(second);
      });

      for (const ok of [true, false]) {
        const outcome = ok ? 'acceptance' : 'refusal';
        it(`reports a late ${outcome} once after Escape and leaving the page`, () => {
          const write = renaming();
          advance(5000);
          press(input, 'Escape');
          expect(el(input)).toBeNull();
          expect(document.activeElement).toBe(el(menu(first)));
          f.destroy();
          if (ok) write.flush({ ...row(first, 'Typed Name'), cards: [], legality: null });
          else refuse(write);
          expect(messages()).toEqual(
            ok ? [['success', 'Renamed to “Typed Name”.']] : [['error', 'Server broke']],
          );
        });

        it(`keeps the next tile busy when the first tile's ${outcome} arrives`, () => {
          const write = renaming('  Typed Name  ');
          advance(5000);
          edit(second);
          type(input, 'Second draft');
          press(input, 'Enter');
          if (ok) acceptRename(write);
          else refuse(write);
          draw();
          expect(title(first)).toBe(ok ? 'Typed Name' : list.old);
          expect(messages()).toEqual(
            ok
              ? [['success', 'Renamed to “Typed Name”.']]
              : [['error', '“Typed Name” wasn’t saved. Server broke']],
          );
          expect(el(tile(second) + ' ' + input)?.value).toBe('Second draft');
          expect(el(input)?.readOnly).toBeTrue();
          expect(el('app-save-status [role=alert]')).toBeNull();
          refuse(put(second, 'Second draft'));
          draw();
          expect(el(input).readOnly).toBeFalse();
          expect(el('app-save-status [role=alert]').textContent!.trim()).toBe('Server broke');
        });
      }

      it('holds the next save for 5 seconds again after a slow one was left', () => {
        const write = renaming();
        advance(5000);
        edit(second);
        type(input, 'Second draft');
        press(input, 'Enter');
        press(input, 'Escape');
        expect(el(input)?.value).toBe('Second draft');
        expect(el(input)?.readOnly).toBeTrue();
        // Writes go one at a time: the second is sent once the first is answered.
        refuse(write);
        refuse(put(second, 'Second draft'));
      });

      it('keeps a rename pending when New finishes first', () => {
        const rename = renaming();
        click(opener);
        type(list.name, 'New item');
        click(submit);
        acceptCreate(post('New item'));
        draw();
        expect(title(created)).toBe('New item');
        expect(el(input)?.value).toBe('Typed Name');
        expect(el(input)?.readOnly).toBeTrue();
        refuse(rename);
        draw();
        expect(el('app-save-status [role=alert]')?.textContent!.trim()).toBe('Server broke');
      });

      it('ignores the first answer when the same tile has a later save waiting', () => {
        const write = renaming();
        advance(5000);
        press(input, 'Escape');
        edit();
        type(input, 'Later');
        press(input, 'Enter');
        refuse(write);
        draw();
        expect(el(input).value).toBe('Later');
        expect(el(input).readOnly).toBeTrue();
        expect(el('[role=alert]')).toBeNull();
        expect(messages()).toEqual([['error', '“Typed Name” wasn’t saved. Server broke']]);
        acceptRename(put(first, 'Later'));
        expect(title(first)).toBe('Later');
      });

      it('cancels a blurred rename on logout and lets a reopened list edit again', () => {
        const write = renaming();
        el(menu(second)).focus();
        expect(document.activeElement).toBe(el(menu(second)));
        TestBed.inject(Store).dispatch(AuthActions.logout());
        draw();
        expect(write.cancelled).toBeTrue();
        expect(el(input)).toBeNull();
        expect(messages()).toEqual([]);
        f.destroy();
        loadList();
        edit(second);
        expect(el(tile(second) + ' ' + input)?.readOnly).toBeFalse();
        expect(document.activeElement).toBe(el(input));
      });
    });
  });
}
