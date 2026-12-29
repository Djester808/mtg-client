import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA, Type } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { provideEffects } from '@ngrx/effects';
import { provideStore, Store } from '@ngrx/store';
import { AuthActions } from './auth/auth.actions';
import { NEVER, Observable, Subject } from 'rxjs';
import { CollectionListComponent } from '../collection/collection-list/collection-list.component';
import { DeckListComponent } from '../deck/deck-list/deck-list.component';
import { CollectionApiService } from '../services/collection-api.service';
import { DeckApiService } from '../services/deck-api.service';
import { ToastService } from '../services/toast.service';
import { CollectionEffects } from './collection/collection.effects';
import { collectionReducer } from './collection/collection.reducer';
import { DeckEffects } from './deck/deck.effects';
import { deckReducer } from './deck/deck.reducer';

// The real store and effects under the real lists; only the API is faked (MtgEngine#1091).

const BINDER = {
  id: 'col-1',
  name: 'Old Binder',
  description: null,
  coverUri: null,
  cardCount: 0,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
};
const DECK = { ...BINDER, id: 'deck-1', name: 'Old Deck', format: null, folderId: null };

const refusal = () => new HttpErrorResponse({ status: 500, error: { detail: 'Server broke' } });

/** Each call to a write, so the test answers it when it likes. */
let writes: { args: unknown[]; answer: Subject<unknown> }[] = [];
const write = (...args: unknown[]): Observable<unknown> => {
  const answer = new Subject<unknown>();
  writes.push({ args, answer });
  return answer;
};
const refuse = () => writes.at(-1)!.answer.error(refusal());
const accept = (value: unknown) => {
  writes.at(-1)!.answer.next(value);
  writes.at(-1)!.answer.complete();
};

const read = (value: unknown) =>
  new Observable((s) => {
    s.next(value);
    s.complete();
  });

let toasts: jasmine.Spy;

async function open<T>(component: Type<T>): Promise<ComponentFixture<T>> {
  writes = [];
  await TestBed.configureTestingModule({
    imports: [component],
    schemas: [NO_ERRORS_SCHEMA],
    providers: [
      provideHttpClient(),
      provideRouter([]),
      provideStore({ collection: collectionReducer, deck: deckReducer }),
      provideEffects(CollectionEffects, DeckEffects),
      {
        provide: CollectionApiService,
        useValue: {
          getCollections: () => read([BINDER]),
          createCollection: write,
          updateCollection: write,
        },
      },
      {
        provide: DeckApiService,
        useValue: {
          // A rename makes the list read again; the server then has the new name.
          getDecks: () => read([writes.length ? { ...DECK, name: 'Typed Name' } : DECK]),
          deckFolders: () => read([]),
          createDeck: write,
          updateDeck: write,
          cardUndos: NEVER,
        },
      },
    ],
  }).compileComponents();
  toasts = spyOn(TestBed.inject(ToastService), 'error');
  const fixture = TestBed.createComponent(component);
  document.body.appendChild(fixture.nativeElement);
  fixture.detectChanges();
  return fixture;
}

const el = <E extends HTMLElement = HTMLInputElement>(f: ComponentFixture<unknown>, css: string) =>
  (f.nativeElement as HTMLElement).querySelector<E>(css)!;

function type(f: ComponentFixture<unknown>, css: string, value: string) {
  const field = el(f, css);
  field.value = value;
  field.dispatchEvent(new Event('input'));
  f.detectChanges();
}

function press(f: ComponentFixture<unknown>, css: string, key: string) {
  el(f, css).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  f.detectChanges();
}

function click(f: ComponentFixture<unknown>, css: string) {
  el(f, css).click();
  f.detectChanges();
}

afterEach(() => {
  document.querySelectorAll('app-collection-list, app-deck-list').forEach((e) => e.remove());
});

const lists = [
  {
    what: 'binder',
    component: CollectionListComponent,
    name: '#create-collection-name',
    create: 'createForm',
    sent: () => (writes.at(-1)!.args[0] as { name: string }).name,
    made: { ...BINDER, id: 'col-2', name: 'Typed Name' },
    renamed: { ...BINDER, name: 'Typed Name' },
    title: '.col-name',
    old: 'Old Binder',
  },
  {
    what: 'deck',
    component: DeckListComponent,
    name: '#create-deck-name',
    sent: () => (writes.at(-1)!.args[0] as { name: string }).name,
    made: { ...DECK, id: 'deck-2', name: 'Typed Name', cards: [], legality: null },
    renamed: { ...DECK, name: 'Typed Name', cards: [], legality: null },
    title: '.deck-name',
    old: 'Old Deck',
  },
] as const;

for (const list of lists) {
  const opened = () => open(list.component as Type<unknown>);

  describe(`New ${list.what} keeps what was typed (MtgEngine#1091)`, () => {
    async function submitted() {
      const f = await opened();
      click(f, '.list-header .create-btn');
      type(f, list.name, 'Typed Name');
      click(f, '.modal .submit-btn');
      return f;
    }

    it('stays open and busy until the answer, and sends once', async () => {
      const f = await submitted();
      click(f, '.modal .submit-btn');
      click(f, '.modal .cancel-btn');
      press(f, '.modal', 'Escape');
      click(f, '.modal-overlay');

      expect(writes.length).toBe(1);
      expect(el(f, '.modal')).not.toBeNull();
      expect(el(f, '.modal .submit-btn').textContent).toContain('Creating…');
      expect(el(f, '.modal .submit-btn').getAttribute('aria-disabled')).toBe('true');
      expect(el(f, list.name).readOnly).toBeTrue();
    });

    it('closes once the server accepts it', async () => {
      const f = await submitted();
      accept(list.made);
      f.detectChanges();

      expect(el(f, '.modal')).toBeNull();
    });

    it('keeps the name on a failure and says the reason once, in the window', async () => {
      const f = await submitted();
      refuse();
      f.detectChanges();

      expect(el(f, list.name).value).toBe('Typed Name');
      expect(el(f, '.modal [role=alert]').textContent!.trim()).toBe('Server broke');
      expect(toasts).not.toHaveBeenCalled();
      expect(el(f, '.modal .cancel-btn').hasAttribute('disabled')).toBeFalse();

      click(f, '.modal .submit-btn');
      expect(list.sent()).toBe('Typed Name');
      expect(el(f, '.modal [role=alert]')).toBeNull();
    });

    it('toasts a refusal that arrives after the page is left', async () => {
      const f = await submitted();
      f.destroy();
      refuse();

      expect(toasts).toHaveBeenCalledOnceWith('Server broke');
    });

    it('says what was created when the answer arrives after the page is left', async () => {
      const f = await submitted();
      const shown = spyOn(TestBed.inject(ToastService), 'show');
      f.destroy();
      accept(list.made);

      expect(shown).toHaveBeenCalledOnceWith('Created “Typed Name”.', 'success');
    });

    for (const [where, offline, target] of [
      ['New', false, '.list-header .create-btn'],
      ['the heading while New is off', true, '.list-header h1'],
    ] as const) {
      it(`Cancel after a failure gives focus to ${where}`, async () => {
        const f = await opened();
        click(f, '.list-header .create-btn');
        type(f, list.name, 'Typed Name');
        click(f, '.modal .submit-btn');
        refuse();
        if (offline) TestBed.inject(ToastService).setStatus('Can’t reach the server.');
        f.detectChanges();
        click(f, '.modal .cancel-btn');

        expect(document.activeElement).toBe(el(f, target));
        TestBed.inject(ToastService).setStatus(null);
      });
    }

    it('gives focus to the opener when the connection returns with the answer', async () => {
      const f = await opened();
      const status = TestBed.inject(ToastService);
      el<HTMLButtonElement>(f, '.list-header .create-btn').focus();
      click(f, '.list-header .create-btn');
      type(f, list.name, 'Typed Name');
      click(f, '.modal .submit-btn');
      status.setStatus('Can’t reach the server.');
      f.detectChanges();

      // The answer clears the status line before the list has been drawn again.
      status.setStatus(null);
      accept(list.made);
      f.detectChanges();

      expect(document.activeElement).toBe(el(f, '.list-header .create-btn'));
    });

    describe('when no answer comes', () => {
      afterEach(() => jasmine.clock().uninstall());

      async function unanswered() {
        const f = await opened();
        jasmine.clock().install();
        click(f, '.list-header .create-btn');
        type(f, list.name, 'Typed Name');
        click(f, '.modal .submit-btn');
        jasmine.clock().tick(4999);
        click(f, '.modal .cancel-btn');
        expect(el(f, '.modal')).not.toBeNull();
        jasmine.clock().tick(1);
        f.detectChanges();
        return f;
      }

      for (const [way, leave] of [
        ['Cancel', (f: ComponentFixture<unknown>) => click(f, '.modal .cancel-btn')],
        ['Close', (f: ComponentFixture<unknown>) => click(f, '.modal .modal-close-btn')],
        ['Escape', (f: ComponentFixture<unknown>) => press(f, '.modal', 'Escape')],
        ['the backdrop', (f: ComponentFixture<unknown>) => click(f, '.modal-overlay')],
      ] as const) {
        it(`lets ${way} close the window after 5 seconds`, async () => {
          const f = await unanswered();
          leave(f);

          expect(el(f, '.modal')).toBeNull();
          expect(writes.length).toBe(1);
        });
      }

      it('toasts how the save ended once the window is closed', async () => {
        const f = await unanswered();
        const shown = spyOn(TestBed.inject(ToastService), 'show');
        click(f, '.modal .cancel-btn');
        accept(list.made);

        expect(shown).toHaveBeenCalledOnceWith('Created “Typed Name”.', 'success');
      });

      it('toasts a refusal once the window is closed', async () => {
        const f = await unanswered();
        click(f, '.modal .cancel-btn');
        refuse();

        expect(toasts).toHaveBeenCalledOnceWith('“Typed Name” wasn’t created. Server broke');
      });

      it('says it is still saving and that the window can be closed', async () => {
        const f = await unanswered();

        expect(el(f, '.modal app-save-status [role=status]').textContent).toBe(
          'Still saving. You can close this window.',
        );
      });

      it('has the text and the reason again after a failure nobody saw, and names it', async () => {
        const f = await unanswered();
        click(f, '.modal .cancel-btn');
        refuse();
        click(f, '.list-header .create-btn');

        expect(toasts).toHaveBeenCalledOnceWith('“Typed Name” wasn’t created. Server broke');
        expect(el(f, list.name).value).toBe('Typed Name');
        expect(el(f, '.modal [role=alert]').textContent!.trim()).toBe('Server broke');

        click(f, '.modal .cancel-btn');
        click(f, '.list-header .create-btn');
        expect(el(f, list.name).value).toBe('');
        expect(el(f, '.modal [role=alert]')).toBeNull();
      });

      it('forgets the failed text on sign-out', async () => {
        const f = await unanswered();
        click(f, '.modal .cancel-btn');
        refuse();
        TestBed.inject(Store).dispatch(AuthActions.logout());
        click(f, '.list-header .create-btn');

        expect(el(f, list.name).value).toBe('');
        expect(el(f, '.modal [role=alert]')).toBeNull();
      });

      it('holds the window again for the next save', async () => {
        const f = await unanswered();
        refuse();
        f.detectChanges();
        click(f, '.modal .submit-btn');
        click(f, '.modal .cancel-btn');

        expect(el(f, '.modal')).not.toBeNull();
      });

      it('shows the same save again when reopened, and never writes twice', async () => {
        const f = await unanswered();
        click(f, '.modal .cancel-btn');
        click(f, '.list-header .create-btn');
        click(f, '.modal .submit-btn');

        expect(el(f, list.name).value).toBe('Typed Name');
        expect(el(f, '.modal .submit-btn').textContent).toContain('Creating…');
        expect(writes.length).toBe(1);
      });
    });
  });

  describe(`Renaming a ${list.what} keeps what was typed (MtgEngine#1091)`, () => {
    async function renaming() {
      const f = await opened();
      const c = f.componentInstance as {
        startRename(x: unknown): void;
      };
      c.startRename(list.what === 'binder' ? BINDER : DECK);
      f.detectChanges();
      await f.whenStable();
      type(f, '.rename-input', 'Typed Name');
      press(f, '.rename-input', 'Enter');
      return f;
    }

    it('holds the field, read-only, while saving, and Escape does not drop it', async () => {
      const f = await renaming();
      press(f, '.rename-input', 'Enter');
      press(f, '.rename-input', 'Escape');

      expect(writes.length).toBe(1);
      expect(el(f, '.rename-input').readOnly).toBeTrue();
      expect(el(f, 'app-save-status').textContent).toContain('Saving…');
    });

    it('says to wait only once while the message is up', async () => {
      const f = await renaming();
      const shown = spyOn(TestBed.inject(ToastService), 'show').and.callThrough();
      const c = f.componentInstance as { startRename(x: unknown): void };
      c.startRename({ ...(list.what === 'binder' ? BINDER : DECK), id: 'other' });
      c.startRename({ ...(list.what === 'binder' ? BINDER : DECK), id: 'other' });

      expect(shown).toHaveBeenCalledTimes(1);
    });

    for (const [answer, said] of [
      ['accept', ['Renamed to “Typed Name”.', 'success']],
      ['refuse', ['“Typed Name” wasn’t saved. Server broke', 'error']],
    ] as const) {
      it(`lets Escape free a field 5 seconds unanswered, and tells of the ${answer}`, async () => {
        jasmine.clock().install();
        try {
          const f = await opened();
          const c = f.componentInstance as { startRename(x: unknown): void };
          c.startRename(list.what === 'binder' ? BINDER : DECK);
          f.detectChanges();
          type(f, '.rename-input', 'Typed Name');
          press(f, '.rename-input', 'Enter');
          jasmine.clock().tick(5000);
          press(f, '.rename-input', 'Escape');
          expect(el(f, '.rename-input')).toBeNull();

          const shown = spyOn(TestBed.inject(ToastService), 'show');
          toasts.and.callThrough();
          if (answer === 'accept') accept(list.renamed);
          else refuse();

          if (answer === 'accept') expect(shown).toHaveBeenCalledOnceWith(...said);
          else expect(toasts).toHaveBeenCalledOnceWith(said[0]);
        } finally {
          jasmine.clock().uninstall();
        }
      });
    }

    it('lets another tile be renamed once the save is 5 seconds unanswered', async () => {
      jasmine.clock().install();
      try {
        const f = await opened();
        const c = f.componentInstance as {
          startRename(x: unknown): void;
          renamingColId?: string;
          renamingDeckId?: string;
        };
        c.startRename(list.what === 'binder' ? BINDER : DECK);
        f.detectChanges();
        type(f, '.rename-input', 'Typed Name');
        press(f, '.rename-input', 'Enter');
        jasmine.clock().tick(5000);
        c.startRename({ ...(list.what === 'binder' ? BINDER : DECK), id: 'other' });

        expect(c.renamingColId ?? c.renamingDeckId).toBe('other');
      } finally {
        jasmine.clock().uninstall();
      }
    });

    it('says why another tile cannot be renamed during the save', async () => {
      const f = await renaming();
      const shown = spyOn(TestBed.inject(ToastService), 'show');
      const c = f.componentInstance as { startRename(x: unknown): void };
      c.startRename({ ...(list.what === 'binder' ? BINDER : DECK), id: 'other' });
      f.detectChanges();

      expect(shown).toHaveBeenCalledOnceWith('Wait until the other name is saved.', 'info');
      expect(el(f, '.rename-input').value).toBe('Typed Name');
    });

    it('ends the rename once the server accepts it', async () => {
      const f = await renaming();
      accept(list.renamed);
      f.detectChanges();

      expect(el(f, '.rename-input')).toBeNull();
      expect(el(f, list.title).textContent!.trim()).toBe('Typed Name');
    });

    it('keeps the typed name and gives the reason, not resending on blur', async () => {
      const f = await renaming();
      refuse();
      f.detectChanges();
      el(f, '.rename-input').dispatchEvent(new FocusEvent('blur'));
      f.detectChanges();

      expect(writes.length).toBe(1);
      expect(el(f, '.rename-input').value).toBe('Typed Name');
      expect(el(f, '.rename-input').readOnly).toBeFalse();
      expect(el(f, '.rename-input').getAttribute('aria-invalid')).toBe('true');
      expect(el(f, 'app-save-status [role=alert]').textContent!.trim()).toBe('Server broke');
      expect(toasts).not.toHaveBeenCalled();

      press(f, '.rename-input', 'Enter');
      expect(writes.length).toBe(2);
    });

    it('gives the old name back only when the reader presses Escape', async () => {
      const f = await renaming();
      refuse();
      f.detectChanges();
      press(f, '.rename-input', 'Escape');

      expect(el(f, '.rename-input')).toBeNull();
      expect(el(f, list.title).textContent!.trim()).toBe(list.old);
    });
  });
}
