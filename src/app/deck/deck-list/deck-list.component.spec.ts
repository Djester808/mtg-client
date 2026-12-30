import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChangeDetectorRef, NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { DeckImportDialogComponent } from './deck-import-dialog.component';
import { ReactiveFormsModule } from '@angular/forms';
import { Router, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { DeckListComponent } from './deck-list.component';
import { DeckActions } from '../../store/deck/deck.actions';
import { DeckDto } from '../../services/deck-api.service';
import { EffectsRunner, provideEffects } from '@ngrx/effects';
import { Action, ActionsSubject, provideStore, Store } from '@ngrx/store';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { AuthActions } from '../../store/auth/auth.actions';
import { deckReducer } from '../../store/deck/deck.reducer';
import { DeckEffects } from '../../store/deck/deck.effects';
import { firstValueFrom } from 'rxjs';
import { setPointer, styledFrame } from '../../testing/styled-frame';
import { settleLayout } from '../../testing/layout-settle';
import { ToastService } from '../../services/toast.service';
import { NEEDS_CONNECTION } from '../../shared/needs-connection.directive';
import { pressKey } from '../../testing/radio-group';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { answerSave } from '../../testing/answer-save';

function makeDeck(overrides: Partial<DeckDto> = {}): DeckDto {
  return {
    id: 'deck-1',
    name: 'My Deck',
    coverUri: null,
    format: null,
    commanderOracleId: null,
    cardCount: 5,
    isPublished: false,
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
    ...overrides,
  };
}

const INITIAL_STATE = {
  deck: { decks: [], activeDeck: null, loading: false, error: null },
};

/** The page's Import window, which keeps its draft while closed. */
const importWindow = (fixture: ComponentFixture<DeckListComponent>) =>
  fixture.debugElement.query(By.directive(DeckImportDialogComponent));
const importer = (fixture: ComponentFixture<DeckListComponent>) =>
  importWindow(fixture).componentInstance as DeckImportDialogComponent;

async function setup() {
  await TestBed.configureTestingModule({
    imports: [DeckListComponent, ReactiveFormsModule],
    schemas: [NO_ERRORS_SCHEMA],
    providers: [
      provideMockStore({ initialState: INITIAL_STATE }),
      provideHttpClient(),
      provideHttpClientTesting(),
      // A real test router rather than a navigate-only fake: the header carries a
      // routerLink now, and RouterLink subscribes to router events and builds URL trees.
      provideRouter([]),
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(DeckListComponent);
  const component = fixture.componentInstance;
  const store = TestBed.inject(MockStore);
  spyOn(store, 'dispatch');
  fixture.detectChanges();
  (store.dispatch as jasmine.Spy).calls.reset();
  return { component, fixture, store };
}

// ── 3-dot menu ───────────────────────────────────────────────────────────────

describe('DeckListComponent — 3-dot menu', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('toggleMenu opens menu for given id', async () => {
    const { component } = await setup();
    component.toggleMenu(new MouseEvent('click'), 'deck-1');
    expect(component.menuDeckId).toBe('deck-1');
  });

  it('toggleMenu closes menu when same id is toggled again', async () => {
    const { component } = await setup();
    component.menuDeckId = 'deck-1';
    component.toggleMenu(new MouseEvent('click'), 'deck-1');
    expect(component.menuDeckId).toBeNull();
  });

  it('closeMenu clears menuDeckId', async () => {
    const { component } = await setup();
    component.menuDeckId = 'deck-1';
    component.closeMenu();
    expect(component.menuDeckId).toBeNull();
  });
});

// ── Inline rename ────────────────────────────────────────────────────────────

describe('DeckListComponent — inline rename', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('startRename sets renamingDeckId, renameDraft and clears menu', async () => {
    const { component } = await setup();
    const deck = makeDeck({ id: 'deck-1', name: 'Old Name' });
    component.menuDeckId = 'deck-1';
    component.startRename(deck);
    expect(component.renamingDeckId).toBe('deck-1');
    expect(component.renameDraft).toBe('Old Name');
    expect(component.menuDeckId).toBeNull();
  });

  it('commitRename dispatches updateDeckMeta when name changed', async () => {
    const { component, store } = await setup();
    const deck = makeDeck({ id: 'deck-1', name: 'Old Name', coverUri: 'cover.jpg' });
    component.renamingDeckId = 'deck-1';
    component.renameDraft = 'New Name';
    component.commitRename(deck);
    expect(store.dispatch).toHaveBeenCalledWith(
      jasmine.objectContaining(DeckActions.updateDeckMeta({ id: 'deck-1', name: 'New Name' })),
    );
    answerSave(store.dispatch as jasmine.Spy);
    expect(component.renamingDeckId).toBeNull();
  });

  it('commitRename does not dispatch when name is unchanged', async () => {
    const { component, store } = await setup();
    const deck = makeDeck({ id: 'deck-1', name: 'Same' });
    component.renamingDeckId = 'deck-1';
    component.renameDraft = 'Same';
    component.commitRename(deck);
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(component.renamingDeckId).toBeNull();
  });

  it('commitRename does not dispatch when the draft is only spaces', async () => {
    const { component, store } = await setup();
    const deck = makeDeck({ id: 'deck-1', name: 'Something' });
    component.renamingDeckId = 'deck-1';
    component.renameDraft = '   ';
    component.commitRename(deck);
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(component.renamingDeckId).toBeNull();
  });

  it('commitRename does not dispatch when the draft is empty', async () => {
    const { component, store } = await setup();
    const deck = makeDeck({ id: 'deck-1', name: 'Something' });
    component.renamingDeckId = 'deck-1';
    component.renameDraft = '';
    component.commitRename(deck);
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('commitRename saves the name without its surrounding spaces', async () => {
    const { component, store } = await setup();
    const deck = makeDeck({ id: 'deck-1', name: 'Old Name' });
    component.renamingDeckId = 'deck-1';
    component.renameDraft = '  New Name  ';
    component.commitRename(deck);
    expect(store.dispatch).toHaveBeenCalledOnceWith(
      jasmine.objectContaining(DeckActions.updateDeckMeta({ id: 'deck-1', name: 'New Name' })),
    );
  });

  it('commitRename treats the current name with padding as unchanged', async () => {
    const { component, store } = await setup();
    const deck = makeDeck({ id: 'deck-1', name: 'Same' });
    component.renamingDeckId = 'deck-1';
    component.renameDraft = '  Same  ';
    component.commitRename(deck);
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('submitFormat dispatches only the new format', async () => {
    const { component, store } = await setup();
    component.formatModalDeck = makeDeck({ id: 'deck-1', commanderOracleId: 'cmdr' });
    component.formatDraft = 'modern';
    component.submitFormat();
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', format: 'modern' }),
    );
  });

  it('cancelRename clears renamingDeckId', async () => {
    const { component } = await setup();
    component.renamingDeckId = 'deck-1';
    component.cancelRename();
    expect(component.renamingDeckId).toBeNull();
  });
});

// ── Focus after an inline rename (MtgEngine#331) ─────────────────────────────

describe('DeckListComponent — focus after an inline rename', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** Two tiles, with Rename chosen on the first. The store applies a rename at once, as the reducer does. */
  async function renaming() {
    const { fixture, store } = await setup();
    const el: HTMLElement = fixture.nativeElement;
    let decks = [
      makeDeck({ id: 'deck-1', name: 'Old Name' }),
      makeDeck({ id: 'deck-2', name: 'Other' }),
    ];
    const show = (): void => {
      store.setState({ deck: { ...INITIAL_STATE.deck, decks } });
      fixture.detectChanges();
    };
    show();
    (store.dispatch as jasmine.Spy).and.callFake(
      (action: { type: string; id: string; name: string }) => {
        if (action.type !== DeckActions.updateDeckMeta.type) return;
        decks = decks.map((d) => (d.id === action.id ? { ...d, name: action.name } : d));
        show();
        // The server accepts it at once.
        answerSave(store.dispatch as jasmine.Spy);
      },
    );
    const menuButton = (name: string): HTMLButtonElement =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('.menu-btn')).find(
        (b) => b.getAttribute('aria-label') === `Options for ${name}`,
      )!;
    menuButton('Old Name').click();
    fixture.detectChanges();
    Array.from(document.querySelectorAll<HTMLButtonElement>('.tile-menu [role="menuitem"]'))
      .find((item) => item.textContent?.includes('Rename'))!
      .click();
    fixture.detectChanges();
    const input = el.querySelector<HTMLInputElement>('.rename-input')!;
    const type = (text: string): void => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
    };
    const press = (key: string): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      input.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    };
    return {
      el,
      fixture,
      store,
      component: fixture.componentInstance,
      input,
      type,
      press,
      menuButton,
    };
  }

  it('Enter on a changed name puts focus on the renamed tile’s menu button', async () => {
    const { input, type, press, menuButton } = await renaming();
    type('New Name');
    press('Enter');
    expect(input.isConnected).toBeFalse();
    expect(document.activeElement).toBe(menuButton('New Name'));
  });

  it('Escape puts focus on the same tile’s menu button and keeps the name', async () => {
    const { store, type, press, menuButton } = await renaming();
    type('Dropped');
    press('Escape');
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(menuButton('Old Name'));
  });

  it('a blur that leaves focus nowhere saves the name and puts focus on the tile’s menu button', async () => {
    const { fixture, store, input, type, menuButton } = await renaming();
    type('New Name');
    input.blur();
    fixture.detectChanges();
    expect(store.dispatch).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(menuButton('New Name'));
  });

  it('a blur into another control saves the name and leaves focus where the user sent it', async () => {
    const { fixture, store, type, menuButton } = await renaming();
    type('New Name');
    menuButton('Other').focus();
    fixture.detectChanges();
    expect(store.dispatch).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(menuButton('Other'));
  });

  it('Enter cancels its own key press, or the button that takes focus is pressed by it and reopens the menu', async () => {
    const { type, press } = await renaming();
    type('New Name');
    expect(press('Enter').defaultPrevented).toBeTrue();
  });

  it('Enter saves once: the blur it causes does not save again', async () => {
    const { store, type, press } = await renaming();
    type('New Name');
    press('Enter');
    expect(store.dispatch).toHaveBeenCalledTimes(1);
  });

  it('removes the rename field at once when the rename ends, without waiting for the next change detection', async () => {
    const { el, component, type, store } = await renaming();
    type('New Name');
    component.commitRename(makeDeck({ id: 'deck-1', name: 'Old Name' }));
    answerSave(store.dispatch as jasmine.Spy);
    expect(el.querySelector('.rename-input')).toBeNull();
  });

  it('removes the rename field on the next change detection when focus is sent elsewhere', async () => {
    const { el, fixture, component, type, store } = await renaming();
    type('New Name');
    // Focus is on another control when the answer comes.
    el.querySelector<HTMLElement>('.rename-input')!.blur();
    el.querySelector<HTMLElement>('.create-btn')!.focus();
    component.commitRename(makeDeck({ id: 'deck-1', name: 'Old Name' }), false);
    answerSave(store.dispatch as jasmine.Spy);
    fixture.detectChanges();
    expect(el.querySelector('.rename-input')).toBeNull();
  });

  it('keeps each tile’s element, and the open rename field, when the store sends new objects for the same decks', async () => {
    const { el, fixture, store, input, type, menuButton } = await renaming();
    type('Half typed');
    const tile = (id: string): Element => el.querySelector(`[data-deck-id="${id}"]`)!;
    const first = tile('deck-1');
    const second = tile('deck-2');
    // New objects for the same decks, in the other order: each tile has to follow its deck.
    store.setState({
      deck: {
        ...INITIAL_STATE.deck,
        decks: [
          makeDeck({ id: 'deck-2', name: 'Other' }),
          makeDeck({ id: 'deck-1', name: 'Old Name' }),
        ],
      },
    });
    fixture.detectChanges();
    expect(tile('deck-1')).toBe(first);
    expect(tile('deck-2')).toBe(second);
    expect(el.querySelector('.rename-input')).toBe(input);
    expect(menuButton('Other').isConnected).toBeTrue();
  });
});

// ── Cover picker ─────────────────────────────────────────────────────────────

describe('DeckListComponent — cover picker', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('openCoverPicker sets coverPickerDeck and clears menu', async () => {
    const { component } = await setup();
    const deck = makeDeck({ id: 'deck-1' });
    component.menuDeckId = 'deck-1';
    component.openCoverPicker(deck);
    expect(component.coverPickerDeck).toEqual(deck);
    expect(component.menuDeckId).toBeNull();
  });

  it('closeCoverPicker clears coverPickerDeck', async () => {
    const { component } = await setup();
    component.coverPickerDeck = makeDeck();
    component.closeCoverPicker();
    expect(component.coverPickerDeck).toBeNull();
  });

  it('onCoverSelected dispatches updateDeckMeta with new uri', async () => {
    const { component, store } = await setup();
    const deck = makeDeck({ id: 'deck-2', name: 'Burn', coverUri: null });
    component.onCoverSelected(deck, 'art.jpg');
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-2', coverUri: 'art.jpg' }),
    );
    expect(component.coverPickerDeck).toBeNull();
  });

  it('onCoverSelected with null removes cover', async () => {
    const { component, store } = await setup();
    const deck = makeDeck({ id: 'deck-2', name: 'Burn', coverUri: 'old.jpg' });
    component.onCoverSelected(deck, null);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-2', coverUri: null }),
    );
  });
});

// ── Delete / create ──────────────────────────────────────────────────────────

describe('DeckListComponent — delete and create', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** Opens the tile menu and clicks Delete, the way a user does. */
  async function clickDelete(overrides: Partial<DeckDto> = {}) {
    const ctx = await setup();
    ctx.store.setState({ deck: { ...INITIAL_STATE.deck, decks: [makeDeck(overrides)] } });
    ctx.fixture.detectChanges();
    const el: HTMLElement = ctx.fixture.nativeElement;
    el.querySelector<HTMLButtonElement>('.menu-btn')!.click();
    ctx.fixture.detectChanges();
    // The tile menu and the dialog both re-parent themselves to <body>.
    document.querySelector<HTMLButtonElement>('.tile-menu .menu-item-danger')!.click();
    ctx.fixture.detectChanges();
    const dialog = () => document.querySelector<HTMLElement>('app-confirm-dialog [role]');
    return { ...ctx, el, dialog };
  }

  const deleteAction = DeckActions.deleteDeck({ id: 'deck-1', name: 'My Deck' });

  it('clicking Delete in the menu sends nothing until the user confirms', async () => {
    const { store, dialog } = await clickDelete();
    expect(store.dispatch).not.toHaveBeenCalledWith(deleteAction);
    expect(dialog()).not.toBeNull();
    expect(dialog()!.getAttribute('role')).toBe('alertdialog');
  });

  it('names the deck, its card count, and how long Undo lasts', async () => {
    const { dialog } = await clickDelete({ name: 'Mono Red Aggro', cardCount: 21 });
    const text = dialog()!.textContent ?? '';
    expect(text).toContain('Delete deck?');
    expect(text).toContain('Mono Red Aggro');
    expect(text).toContain('This deck and its 21 cards will be deleted.');
    expect(text).toContain('You can undo it for a few seconds afterwards.');
    expect(text).not.toContain('forum');
    // A right-to-left name keeps its own direction instead of the page's.
    expect(dialog()!.querySelector('.confirm-subject')!.getAttribute('dir')).toBe('auto');
  });

  it("the menu button names its deck and says whether that deck's menu is open", async () => {
    const { fixture, store } = await setup();
    store.setState({ deck: { ...INITIAL_STATE.deck, decks: [makeDeck({ name: 'Elves' })] } });
    fixture.detectChanges();
    const btn = (fixture.nativeElement as HTMLElement).querySelector('.menu-btn')!;
    expect(btn.getAttribute('aria-label')).toBe('Options for Elves');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    (btn as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
  });

  it('warns that a published deck takes its forum post and comments with it', async () => {
    const { dialog } = await clickDelete({ isPublished: true, cardCount: 65 });
    expect(dialog()!.textContent).toContain(
      'This deck and its 65 cards will be deleted, along with its forum post and every comment on it.',
    );
  });

  it('counts all three boards in the delete confirmation', async () => {
    const counts = { cardCount: 100, sideboardCount: 15, maybeboardCount: 7 };
    const { dialog } = await clickDelete(counts);
    expect(dialog()!.textContent).toContain('This deck and its 122 cards will be deleted.');
  });

  it('counts a sideboard-only deck instead of calling it empty', async () => {
    const counts = { cardCount: 0, sideboardCount: 15 };
    const { dialog } = await clickDelete(counts);
    expect(dialog()!.textContent).toContain('This deck and its 15 cards will be deleted.');
  });

  it('calls an empty deck empty instead of counting 0 cards', async () => {
    const { dialog } = await clickDelete({ cardCount: 0 });
    expect(dialog()!.textContent).toContain('This empty deck will be deleted');
    expect(dialog()!.textContent).not.toContain('0 cards');
  });

  it('confirming dispatches the delete once and closes the dialog', async () => {
    const { store, fixture, dialog } = await clickDelete();
    dialog()!.querySelector<HTMLButtonElement>('.confirm-ok')!.click();
    fixture.detectChanges();
    // A second confirm (a double tap landing after the dialog closed) sends nothing more.
    fixture.componentInstance.confirmDelete();
    expect((store.dispatch as jasmine.Spy).calls.allArgs()).toEqual([[deleteAction]]);
    expect(dialog()).toBeNull();
  });

  it('confirming moves focus to the header, not the tile that is about to go', async () => {
    const { fixture, el, dialog } = await clickDelete();
    dialog()!.querySelector<HTMLButtonElement>('.confirm-ok')!.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(el.querySelector('.list-header .create-btn'));
  });

  it('Cancel closes the dialog without dispatching and returns focus to the menu button', async () => {
    const { store, fixture, el, dialog } = await clickDelete();
    dialog()!.querySelector<HTMLButtonElement>('.confirm-cancel')!.click();
    fixture.detectChanges();
    expect(store.dispatch).not.toHaveBeenCalledWith(deleteAction);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('.menu-btn'));
  });

  it('Escape cancels without dispatching', async () => {
    const { store, fixture, dialog } = await clickDelete();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(store.dispatch).not.toHaveBeenCalledWith(deleteAction);
    expect(dialog()).toBeNull();
  });

  it('a tap on the backdrop cancels without dispatching', async () => {
    const { store, fixture, dialog } = await clickDelete();
    document.querySelector<HTMLElement>('app-confirm-dialog .confirm-overlay')!.click();
    fixture.detectChanges();
    expect(store.dispatch).not.toHaveBeenCalledWith(deleteAction);
    expect(dialog()).toBeNull();
  });

  it('submitCreate dispatches createDeck with trimmed name', async () => {
    const { component, store } = await setup();
    component.createForm.setValue({ name: '  Aggro  ', format: null });
    component.submitCreate();
    expect(store.dispatch).toHaveBeenCalledWith(
      jasmine.objectContaining(
        DeckActions.createDeck({ name: 'Aggro', coverUri: null, format: null }),
      ),
    );
    answerSave(store.dispatch as jasmine.Spy);
    expect(component.showCreateForm).toBeFalse();
  });

  it('submitCreate does not dispatch when form is invalid', async () => {
    const { component, store } = await setup();
    component.createForm.setValue({ name: '', format: null });
    component.submitCreate();
    expect(store.dispatch).not.toHaveBeenCalled();
  });
});

// ── Pending delete (MtgEngine#27) ────────────────────────────────────────────

describe('DeckListComponent — pending delete', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function withPending() {
    const ctx = await setup();
    ctx.store.setState({
      deck: {
        ...INITIAL_STATE.deck,
        decks: [
          makeDeck({ id: 'deck-1', name: 'Elves' }),
          makeDeck({ id: 'deck-2', name: 'Goblins' }),
        ],
        deletingIds: ['deck-2'],
      },
    });
    ctx.fixture.detectChanges();
    return ctx;
  }

  // The second click of the confirming double-click, a late tap, or a Tab onto it must not
  // open a deck that is on its way out. Pointer events are off on the pending tile (its
  // stylesheet), and its link leaves the Tab order and says it is unavailable.
  it('takes the link of a deck whose delete is in flight out of reach, but not the others', async () => {
    const { fixture } = await withPending();
    const links = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('.deck-link'),
    );
    expect(links.map((a) => a.getAttribute('aria-disabled'))).toEqual([null, 'true']);
    expect(links.map((a) => a.getAttribute('tabindex'))).toEqual([null, '-1']);
    expect(links.map((a) => a.tabIndex)).toEqual([0, -1]);
  });

  it('marks only that tile as pending and busy, and disables its menu', async () => {
    const { fixture } = await withPending();
    const tiles = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.deck-card'),
    );
    expect(tiles.map((t) => t.classList.contains('is-pending'))).toEqual([false, true]);
    expect(tiles.map((t) => t.getAttribute('aria-busy'))).toEqual([null, 'true']);
    expect(tiles.map((t) => t.querySelector('.card-count')!.textContent!.trim())).toEqual([
      '5 cards',
      'Deleting…',
    ]);
    expect(tiles.map((t) => t.querySelector<HTMLButtonElement>('.menu-btn')!.disabled)).toEqual([
      false,
      true,
    ]);
  });
});

// ── Keyboard and screen readers (MtgEngine#92) ───────────────────────────────

describe('DeckListComponent — keyboard and screen readers', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function withDecks() {
    const ctx = await setup();
    ctx.store.setState({
      deck: { ...INITIAL_STATE.deck, decks: [makeDeck({ id: 'deck-7', name: 'Elves' })] },
    });
    ctx.fixture.detectChanges();
    const el: HTMLElement = ctx.fixture.nativeElement;
    return { ...ctx, el };
  }

  const key = (target: Element, k: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };

  it('names each deck with a link to its page, inside a heading', async () => {
    const { el } = await withDecks();
    const link = el.querySelector<HTMLAnchorElement>('.deck-card h2 a.deck-link')!;
    expect(link.textContent!.trim()).toBe('Elves');
    expect(link.getAttribute('href')).toBe('/deck/deck-7');
    expect(link.tabIndex).toBe(0);
  });

  it('opening the deck link goes to the deck page', async () => {
    const { el, fixture } = await withDecks();
    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    el.querySelector<HTMLAnchorElement>('.deck-link')!.click();
    fixture.detectChanges();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.calls.mostRecent().args[0].toString()).toBe('/deck/deck-7');
  });

  it('the tile menu is a menu: focus goes into it, and Escape closes it and returns to its button', async () => {
    const { el, fixture, component } = await withDecks();
    const trigger = el.querySelector<HTMLButtonElement>('.menu-btn')!;
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    trigger.focus();
    trigger.click();
    fixture.detectChanges();

    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(trigger.getAttribute('aria-controls')).toBe(menu.id);
    expect(menu.getAttribute('aria-label')).toBe('Options for Elves');
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    expect(items.map((i) => i.textContent!.trim())).toEqual([
      'Rename',
      'Set Format',
      'Set Cover Image',
      'Duplicate',
      'Move to folder',
      'Delete',
    ]);
    expect(document.activeElement).toBe(items[0]);

    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(items[1]);

    key(document.activeElement!, 'Escape');
    fixture.detectChanges();
    expect(component.menuDeckId).toBeNull();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('New Deck opens a labelled modal dialog with focus in the Name field; Escape closes it back to New Deck', async () => {
    const { el, fixture, component } = await withDecks();
    const opener = el.querySelector<HTMLButtonElement>('.list-header .create-btn')!;
    opener.focus();
    opener.click();
    fixture.detectChanges();

    const dialog = el.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const title = el.querySelector('#' + dialog.getAttribute('aria-labelledby'))!;
    expect(title.textContent!.trim()).toBe('New Deck');
    const name = dialog.querySelector<HTMLInputElement>('#create-deck-name')!;
    expect(el.querySelector(`label[for="create-deck-name"]`)).not.toBeNull();
    expect(document.activeElement).toBe(name);
    expect(dialog.querySelector('.modal-close-btn')!.getAttribute('aria-label')).toBe('Close');

    key(name, 'Escape');
    fixture.detectChanges();
    expect(component.showCreateForm).toBeFalse();
    expect(document.activeElement).toBe(opener);
  });

  // Enter or Escape in the rename field also blurs it (focus goes back to the menu button),
  // and the blur must not save the draft a second time — or, after Escape, at all.
  it('Escape in the rename field cancels without the blur that follows saving the draft', async () => {
    const { el, fixture, component, store } = await withDecks();
    component.startRename(makeDeck({ id: 'deck-7', name: 'Elves' }));
    fixture.detectChanges();
    const input = el.querySelector<HTMLInputElement>('.rename-input')!;
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-label')).toBe('Deck name');
    input.value = 'Goblins';
    input.dispatchEvent(new Event('input'));

    key(input, 'Escape');
    fixture.detectChanges();
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(component.renamingDeckId).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('.menu-btn'));
  });

  it('each tile menu row opens its own action for that deck, and nothing else', async () => {
    const { component } = await withDecks();
    const deck = makeDeck({ id: 'deck-7', name: 'Elves' });
    const opened = () => [
      component.renamingDeckId,
      component.formatModalDeck?.id ?? null,
      component.coverPickerDeck?.id ?? null,
      component.deleteTarget?.id ?? null,
    ];
    const reset = () => {
      component.renamingDeckId = null;
      component.formatModalDeck = null;
      component.coverPickerDeck = null;
      component.deleteTarget = null;
    };
    const after = (id: string) => {
      reset();
      component.menuDeckId = 'deck-7';
      component.onMenuPick(id, deck);
      return [component.menuDeckId, ...opened()];
    };
    expect(after('rename')).toEqual([null, 'deck-7', null, null, null]);
    expect(after('format')).toEqual([null, null, 'deck-7', null, null]);
    expect(after('cover')).toEqual([null, null, null, 'deck-7', null]);
    expect(after('delete')).toEqual([null, null, null, null, 'deck-7']);
    expect(after('nonsense')).toEqual(['deck-7', null, null, null, null]);
  });

  it('the open tile menu shows each row with its icon, and its Rename row renames that deck', async () => {
    const { el, fixture, component } = await withDecks();
    el.querySelector<HTMLButtonElement>('.menu-btn')!.click();
    fixture.detectChanges();
    const rows = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.tile-menu [role="menuitem"]'),
    );
    expect(
      rows.map((r) => [
        r.textContent!.trim(),
        ...Array.from(r.querySelector('i')!.classList).sort(),
      ]),
    ).toEqual([
      ['Rename', 'bi', 'bi-pencil'],
      ['Set Format', 'bi', 'bi-grid'],
      ['Set Cover Image', 'bi', 'bi-image'],
      ['Duplicate', 'bi', 'bi-copy'],
      ['Move to folder', 'bi', 'bi-folder'],
      ['Delete', 'bi', 'bi-trash'],
    ]);
    rows[0].click();
    fixture.detectChanges();
    expect(component.renamingDeckId).toBe('deck-7');
    expect(document.querySelector('.tile-menu[role=menu]')).toBeNull();
  });

  it('every row of the tile menu is a full 44 px touch target (MtgEngine#181)', async () => {
    const { el, fixture } = await withDecks();
    el.querySelector<HTMLButtonElement>('.menu-btn')!.click();
    fixture.detectChanges();
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    expect(rows.length).toBe(6);
    // offsetHeight: the laid-out row, not the first frame of the menu's scale-in.
    expect(rows.map((r) => r.offsetHeight >= 44)).toEqual([true, true, true, true, true, true]);
  });

  it('closing the cover picker opened from the menu returns focus to the menu button', async () => {
    const { el, fixture, component } = await withDecks();
    const trigger = el.querySelector<HTMLButtonElement>('.menu-btn')!;
    trigger.click();
    fixture.detectChanges();
    const cover = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ).find((i) => i.textContent!.includes('Cover'))!;
    cover.focus();
    cover.click();
    fixture.detectChanges();
    expect(el.querySelector('app-cover-picker-modal [role="dialog"]')).not.toBeNull();
    component.closeCoverPicker();
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger);
  });

  it('a menu item that opens a dialog hands focus to the menu button first, so the dialog can return it there', async () => {
    const { el, fixture } = await withDecks();
    const trigger = el.querySelector<HTMLButtonElement>('.menu-btn')!;
    trigger.click();
    fixture.detectChanges();
    const setFormat = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ).find((i) => i.textContent!.includes('Set Format'))!;
    setFormat.focus();
    setFormat.click();
    fixture.detectChanges();
    const dialog = el.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-labelledby')).toBe('format-deck-title');
    key(dialog, 'Escape');
    fixture.detectChanges();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

// ── A long name is whole (MtgEngine#1099) ────────────────────────────────────

describe('DeckListComponent — a wrapping tile name', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function withNames(names: string[]) {
    const ctx = await setup();
    ctx.store.setState({
      deck: {
        ...INITIAL_STATE.deck,
        decks: names.map((name, i) => makeDeck({ id: `d-${i}`, name })),
      },
    });
    ctx.fixture.detectChanges();
    await settleLayout();
    ctx.fixture.detectChanges();
    return { ...ctx, el: ctx.fixture.nativeElement as HTMLElement };
  }

  it('wraps the entire 120-character name without an extra press', async () => {
    const { el } = await withNames(['A'.repeat(120)]);
    const name = el.querySelector<HTMLElement>('.deck-name')!;
    expect(name.scrollWidth).toBe(name.clientWidth);
    expect(name.textContent?.trim()).toBe('A'.repeat(120));
    expect(name.clientHeight).toBeGreaterThan(2 * parseFloat(getComputedStyle(name).lineHeight));
    expect(name.scrollHeight).toBe(name.clientHeight);
    expect(el.querySelector('.name-toggle')).toBeNull();
  });
});

// ── Offline: a list that did not load, and the reason on every write (#447, #449) ──

describe('DeckListComponent — offline', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function failed() {
    const ctx = await setup();
    ctx.store.setState({ deck: { ...INITIAL_STATE.deck, listLoadFailed: true } });
    ctx.fixture.detectChanges();
    return { ...ctx, el: ctx.fixture.nativeElement as HTMLElement };
  }

  it('holds saved decks read-only until a real read, and says when one fails (#1110)', async () => {
    const ctx = await setup();
    ctx.store.setState({ deck: { ...INITIAL_STATE.deck, decks: [makeDeck()] } });
    ctx.fixture.detectChanges();
    const el = ctx.fixture.nativeElement as HTMLElement;
    const notice = TestBed.inject(OfflineNoticeService);
    const answer = (action: Action) => {
      TestBed.inject(ActionsSubject).next(action);
      ctx.fixture.detectChanges();
    };
    notice.showingSaved(1);
    answer(DeckActions.loadDecksSuccess({ decks: [makeDeck()] }));
    notice.reachedServer();
    ctx.fixture.detectChanges();
    expect(notice.holding()).toBeTrue();

    answer(DeckActions.loadDecksFailure({ error: 'No', status: 500 }));
    const panel = el.querySelector('app-load-error.stale-rows')!;
    expect(panel.textContent).toContain('Showing what was last loaded.');
    panel.querySelector('button')!.click();
    expect(ctx.store.dispatch).toHaveBeenCalledWith(DeckActions.loadDecks());

    answer(DeckActions.loadDecksSuccess({ decks: [makeDeck()] }));
    expect(el.querySelector('app-load-error.stale-rows')).toBeNull();
    expect(notice.holding()).toBeFalse();
    notice.showingSaved(1);
    answer(DeckActions.loadDecksSuccess({ decks: [makeDeck()] }));
    ctx.fixture.destroy();
    expect(notice.holding()).toBeFalse();
  });

  it('says it once when a saved list with no decks fails to reread (#1110)', async () => {
    const ctx = await setup();
    const notice = TestBed.inject(OfflineNoticeService);
    notice.showingSaved(1);
    TestBed.inject(ActionsSubject).next(DeckActions.loadDecksSuccess({ decks: [] }));
    TestBed.inject(ActionsSubject).next(DeckActions.loadDecksFailure({ error: 'No', status: 500 }));
    ctx.store.setState({ deck: { ...INITIAL_STATE.deck, listLoadFailed: true } });
    ctx.fixture.detectChanges();

    expect(ctx.fixture.nativeElement.querySelectorAll('app-load-error').length).toBe(1);
    ctx.fixture.destroy();
  });

  it('says the decks did not load, never "No decks yet", when the list never arrived', async () => {
    const { el } = await failed();

    expect(el.textContent).toContain("Your decks didn't load");
    expect(el.textContent).not.toContain('No decks yet');
  });

  it('says Checking in place of a verdict while a new format saves (MtgEngine#1024)', async () => {
    const { el, store, fixture } = await failed();
    const row = makeDeck({ format: 'modern', brokenRuleCount: 0, legalityChecking: true });
    store.setState({ deck: { ...INITIAL_STATE.deck, decks: [row] } });
    fixture.detectChanges();
    expect(el.querySelector('.verdict')!.textContent!.trim()).toBe('Checking…');
    expect(el.querySelector('.verdict.legal')).toBeNull();
  });

  it('says how long to wait after a 429', async () => {
    const { el, store, fixture } = await failed();
    const deck = deckReducer(
      undefined,
      DeckActions.loadDecksFailure({
        error: 'Too many requests. Try again in 37 seconds.',
        status: 429,
      }),
    );
    store.setState({ ...INITIAL_STATE, deck });
    fixture.detectChanges();
    expect(el.querySelector('app-load-error .empty-sub')!.textContent!.trim()).toBe(
      'Too many requests. Try again in 37 seconds.',
    );
  });

  it('loads the list again from Try again', async () => {
    const { el, store } = await failed();

    el.querySelector<HTMLButtonElement>('app-load-error button')!.click();

    expect(store.dispatch).toHaveBeenCalledWith(DeckActions.loadDecks());
  });

  it('keeps the error panel up, busy, while the retry is in flight', async () => {
    const { el, store, fixture } = await failed();
    store.setState({ deck: { ...INITIAL_STATE.deck, listLoadFailed: true, loading: true } });
    fixture.detectChanges();

    expect(el.querySelector('app-load-error button')?.getAttribute('aria-busy')).toBe('true');
    expect(el.textContent).not.toContain('Loading decks…');
  });

  for (const kind of ['mouse', 'touch'] as const) {
    it('keeps the AI route a text link beside New Deck for ' + kind, async () => {
      const { fixture } = await setup();
      const frame = await styledFrame(1280, 800);
      try {
        frame.doc.body.innerHTML = fixture.nativeElement.outerHTML;
        setPointer(frame, kind);
        const link = frame.doc.querySelector<HTMLAnchorElement>('.empty-state a')!;
        const style = frame.win.getComputedStyle(link);
        expect(link.getAttribute('href')).toBe('/deck/build');
        expect(link.textContent?.trim()).toBe('Or build one with AI');
        expect(style.textDecorationLine).toBe('underline');
        expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(style.borderTopWidth).toBe('0px');
        expect(link.offsetHeight).toBe(kind === 'touch' ? 44 : 36);
      } finally {
        frame.frame.remove();
      }
    });
  }
  it('still says "No decks yet" when the list loaded and is empty', async () => {
    const { fixture } = await setup();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No decks yet');
  });

  it('turns off New Deck, Import and Build with AI offline, each saying why', async () => {
    const { fixture } = await setup();
    TestBed.inject(ToastService).setStatus('You’re offline.');
    fixture.detectChanges();
    const header = (fixture.nativeElement as HTMLElement).querySelector('.header-actions')!;
    const controls = Array.from(header.querySelectorAll<HTMLElement>('button, a'));

    expect(controls.length).toBe(3);
    expect(controls.map((c) => c.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true']);
    expect(controls.map((c) => c.title)).toEqual(Array(3).fill(NEEDS_CONNECTION));
    expect(header.querySelector('a')!.getAttribute('href')).toBeNull();
  });
});

// ── The Format choice is the app's dropdown (MtgEngine#844) ─────────────────

/** The same nine the deck page's Format menu offers, under "No format". */
const FORMAT_ROWS = [
  'No format',
  'Commander',
  'Brawl',
  'Oathbreaker',
  'Standard',
  'Pioneer',
  'Modern',
  'Legacy',
  'Vintage',
  'Pauper',
];

// A phone gets the list as a bottom sheet, a mouse as a popover; the machine must not choose.
for (const phone of [false, true]) {
  describe(`DeckListComponent — Format dropdown (${phone ? 'phone sheet' : 'popover'})`, () => {
    let fixtureEl: HTMLElement | null = null;

    beforeEach(() => {
      TestBed.overrideProvider(BreakpointsService, {
        useValue: { isPhone: signal(phone), isTouch: signal(phone) },
      });
    });
    afterEach(() => {
      TestBed.resetTestingModule();
      fixtureEl?.remove();
      fixtureEl = null;
    });

    async function open(
      act: (c: DeckListComponent, f: ComponentFixture<DeckListComponent>) => void,
    ) {
      const ctx = await setup();
      const el = ctx.fixture.nativeElement as HTMLElement;
      fixtureEl = document.body.appendChild(el);
      act(ctx.component, ctx.fixture);
      // The header button that opens it marks the OnPush view; calling the method does not.
      ctx.fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      ctx.fixture.detectChanges();
      const button = () => el.querySelector<HTMLButtonElement>('app-deck-format-picker .asm-btn')!;
      return { ...ctx, el, button };
    }

    const options = () => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
    const texts = () => options().map((o) => o.textContent!.trim());
    const checked = () =>
      options()
        .filter((o) => o.getAttribute('aria-selected') === 'true')
        .map((o) => o.textContent!.trim());

    /** A sheet commits after the Back it pushed, so wait on the clock, not on a frame count. */
    async function closed() {
      const end = Date.now() + 2000;
      while (document.querySelector('[role="option"]') && Date.now() < end) {
        await new Promise((r) => setTimeout(r, 20));
      }
      await new Promise((r) => setTimeout(r, 50));
    }

    /** Opens the list from the keyboard, moves `down` rows and takes that one. */
    async function chooseByKeyboard(ctx: Awaited<ReturnType<typeof open>>, down: number) {
      ctx.button().focus();
      pressKey('ArrowDown');
      ctx.fixture.detectChanges();
      for (let i = 0; i < down; i++) pressKey('ArrowDown');
      pressKey('Enter');
      await closed();
      ctx.fixture.detectChanges();
      expect(options().length).withContext('list closed').toBe(0);
      expect(document.activeElement).withContext('focus back').toBe(ctx.button());
    }

    it('New Deck: names the control, lists every format and creates with the choice', async () => {
      const ctx = await open((c) => c.openCreateForm());
      expect(ctx.button().getAttribute('aria-label')).toBe('Format: No format');
      ctx.button().click();
      ctx.fixture.detectChanges();
      expect(texts()).toEqual(FORMAT_ROWS);
      expect(checked()).toEqual(['No format']);
      ctx.button().click();
      await closed();

      await chooseByKeyboard(ctx, 1);
      expect(ctx.button().textContent!.trim()).toBe('Commander');
      expect(ctx.button().getAttribute('aria-label')).toBe('Format: Commander');
      ctx.component.createForm.patchValue({ name: 'Atraxa' });
      ctx.component.submitCreate();
      expect(ctx.store.dispatch).toHaveBeenCalledOnceWith(
        jasmine.objectContaining(
          DeckActions.createDeck({ name: 'Atraxa', coverUri: null, format: 'commander' }),
        ),
      );
    });

    it('Import Deck offers detection before all nine formats and accepts a keyboard choice', async () => {
      const ctx = await open((_, f) => importer(f).openImportModal());
      expect(ctx.button().getAttribute('aria-label')).toBe('Format: From the list');
      ctx.button().click();
      ctx.fixture.detectChanges();
      expect(texts()).toEqual(['From the list', ...FORMAT_ROWS.slice(1)]);
      expect(checked()).toEqual(['From the list']);
      ctx.button().click();
      await closed();
      await chooseByKeyboard(ctx, 6);
      expect(importer(ctx.fixture).importFormat).toBe('modern');
    });

    it('Set Format: opens on the deck format and Save writes "No format" as null', async () => {
      const ctx = await open((c) =>
        c.openFormatModal(makeDeck({ id: 'deck-9', format: 'commander' })),
      );
      expect(ctx.button().textContent!.trim()).toBe('Commander');
      ctx.button().click();
      ctx.fixture.detectChanges();
      expect(checked()).toEqual(['Commander']);
      options()[0].click();
      await closed();
      ctx.component.submitFormat();
      expect(ctx.store.dispatch).toHaveBeenCalledOnceWith(
        DeckActions.updateDeckMeta({ id: 'deck-9', format: null }),
      );
    });

    it('a stored format that is not offered shows its own name and is kept by Save', async () => {
      const ctx = await open((c) =>
        c.openFormatModal(makeDeck({ id: 'deck-9', format: 'historic' })),
      );
      expect(ctx.button().textContent!.trim()).toBe('Historic');
      expect(ctx.button().getAttribute('aria-label')).toBe('Format: Historic');
      ctx.button().click();
      ctx.fixture.detectChanges();
      expect(texts()).toEqual(FORMAT_ROWS);
      expect(checked()).toEqual([]);
      ctx.button().click();
      await closed();
      ctx.component.submitFormat();
      expect(ctx.store.dispatch).toHaveBeenCalledOnceWith(
        DeckActions.updateDeckMeta({ id: 'deck-9', format: 'historic' }),
      );
    });

    // #234 review: a format stored as '' is no format too.
    it('an empty stored format reads "No format" and is the checked row', async () => {
      const ctx = await open((c) => c.openFormatModal(makeDeck({ format: '' })));
      expect(ctx.button().textContent!.trim()).toBe('No format');
      ctx.button().click();
      ctx.fixture.detectChanges();
      expect(checked()).toEqual(['No format']);
    });

    it('Import Deck: the format is out of reach while the import runs', async () => {
      const ctx = await open((_, f) => importer(f).openImportModal());
      importer(ctx.fixture).importState = 'loading';
      importWindow(ctx.fixture).injector.get(ChangeDetectorRef).markForCheck();
      ctx.fixture.detectChanges();
      expect(ctx.button().disabled).toBe(true);
      ctx.button().click();
      ctx.fixture.detectChanges();
      expect(options().length).toBe(0);
    });
  });
}

describe('Deck list organisation', () => {
  let runner: EffectsRunner | undefined;
  const decks = [
    {
      ...makeDeck({ id: 'b', name: 'Zombies', format: 'commander' }),
      folderId: 'f',
      priceUsd: 5,
      unpricedCount: 2,
      brokenRuleCount: 4,
      commanderName: 'Meren',
      secondaryCommanderName: 'Thrasios',
    },
    {
      ...makeDeck({ id: 'a', name: 'Burn', updatedAt: '2025-02-01', coverUri: 'a.png' }),
      priceUsd: null,
      brokenRuleCount: null,
    },
    {
      ...makeDeck({ id: 'c', name: 'Elves', format: 'modern', updatedAt: '2025-01-01' }),
      folderId: 'f',
      priceUsd: 0,
      brokenRuleCount: 0,
    },
  ];
  const mixed = [decks[1], decks[0], decks[2]];
  const folders = [
    { id: 'f', name: 'Friday' },
    { id: 'e', name: 'Empty' },
  ];
  beforeEach(() => {
    localStorage.removeItem('deck-sort');
    localStorage.removeItem('deck-folder');
  });
  afterEach(() => {
    // Root effects outlive the page, including when another list opens before a write ends.
    runner?.ngOnDestroy();
    runner = undefined;
    localStorage.removeItem('deck-sort');
    localStorage.removeItem('deck-folder');
    TestBed.resetTestingModule();
  });
  async function loaded(sort = 'edited', folder = '') {
    localStorage.setItem('deck-sort', sort);
    localStorage.setItem('deck-folder', folder);
    const ctx = await setup();
    const http = TestBed.inject(HttpTestingController);
    ctx.store.setState({ deck: { ...INITIAL_STATE.deck, decks: mixed } });
    const draw = () => ctx.fixture.detectChanges();
    draw();
    const el = ctx.fixture.nativeElement as HTMLElement;
    const ids = () =>
      Array.from(el.querySelectorAll('.deck-card'), (n) => n.getAttribute('data-deck-id')).join('');
    const click = (selector: string) => {
      document.querySelector<HTMLElement>(selector)!.click();
      draw();
    };
    const type = (q: string, selector = '.si-input') => {
      const input = el.querySelector<HTMLInputElement>(selector)!;
      input.value = q;
      input.dispatchEvent(new Event('input'));
      draw();
    };
    return {
      ...ctx,
      el,
      draw,
      ids,
      http,
      click,
      type,
      load: () => {
        http.expectOne('/api/decks/folders').flush(folders);
        draw();
      },
    };
  }
  for (const [sort, q, folder, expected] of [
    ['edited', '', '', 'acb'],
    ['invalid', '', 'gone', 'acb'],
    ['name', '', '', 'acb'],
    ['high', '', '', 'bca'],
    ['low', '', '', 'cba'],
    ['manual', '', '', 'abc'],
    ['manual', '', 'f', 'bc'],
    ['name', '  mErEN ', '', 'b'],
    ['name', 'thras', '', 'b'],
    ['edited', 'COMMANDER', '', 'b'],
    ['edited', 'uRN', '', 'a'],
    ['name', 'urn', 'f', ''],
    ['name', 'bogus', '', ''],
  ])
    it('orders ' + sort + ' and searches "' + q + '" inside ' + (folder || 'All'), async () => {
      const t = await loaded(sort, folder);
      t.load();
      t.type(q);
      expect(t.ids()).toBe(expected);
      expect(t.el.querySelectorAll('.drag-handle').length).toBe(sort === 'manual' && !q ? 2 : 0);
    });
  it('distinguishes zero prices, partial prices and unchecked decks', async () => {
    const { el } = await loaded();
    const card = (id: string) => el.querySelector('[data-deck-id="' + id + '"]')!;
    expect(card('b').querySelector('.deck-price')?.textContent?.trim()).toBe('$5.00+');
    expect(card('b').querySelector('.deck-price')?.getAttribute('title')).toContain(
      '2 cards without a price',
    );
    expect(card('b').querySelector('.unpriced')?.textContent?.trim()).toBe('2 unpriced');
    expect(card('b').querySelector('.verdict')?.textContent?.trim()).toBe('4 to fix');
    expect(card('c').querySelector('.deck-price')?.textContent?.trim()).toBe('$0.00');
    expect(card('c').querySelector('.verdict')?.textContent?.trim()).toBe('Legal');
    expect(card('a').querySelector('.deck-price,.verdict')).toBeNull();
    expect(card('a').querySelector('img')?.loading).toBe('lazy');
  });
  it('saves only visible ids with the original folder order and announces the position', async () => {
    const t = await loaded('manual', 'f');
    t.load();
    t.click('.menu-btn');
    t.click('[data-id=down]');
    const req = t.http.expectOne({ method: 'PUT', url: '/api/decks/order' });
    expect(req.request.body).toEqual({ deckIds: ['c', 'b'], seen: ['b', 'c'], folderId: 'f' });
    req.flush(null);
    t.draw();
    expect(t.store.dispatch).toHaveBeenCalledWith(
      DeckActions.loadDecksSuccess({ decks: [decks[1], decks[2], decks[0]] }),
    );
    expect(t.el.querySelector('[role=status]')?.textContent).toContain(
      'Zombies moved to position 2 of 2',
    );
    t.type('Burn');
    expect(t.ids()).toBe('');
    expect(t.el.querySelector('[role=status]')?.textContent).toBe('');
    t.component.list.message.set('Saved.');
    t.click('.empty-state .import-btn');
    expect(t.ids()).toBe('bc');
    expect(t.el.querySelector('[role=status]')?.textContent).toBe('');
  });
  // Use the actual switchMap read, queued writes and reducer. Only HTTP is simulated.
  async function live(rows: DeckDto[], selected = '', sort = 'manual', choices = folders) {
    localStorage.setItem('deck-sort', sort);
    localStorage.setItem('deck-folder', selected);
    TestBed.configureTestingModule({
      imports: [DeckListComponent],
      providers: [
        provideStore({ deck: deckReducer }),
        provideEffects(DeckEffects),
        provideRouter([{ path: 'deck/:id', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    // End the session-bound effects before their action stream completes and repeat resubscribes.
    runner = TestBed.inject(EffectsRunner);
    const fixture = TestBed.createComponent(DeckListComponent);
    const component = fixture.componentInstance;
    const http = TestBed.inject(HttpTestingController);
    const el = fixture.nativeElement as HTMLElement;
    const draw = () => fixture.detectChanges();
    const get = () => http.expectOne({ method: 'GET', url: '/api/decks' });
    const ids = () =>
      Array.from(el.querySelectorAll<HTMLElement>('.deck-card'), (n) => n.dataset['deckId']).join(
        '',
      );
    const click = (selector: string) => {
      document.querySelector<HTMLElement>(selector)!.click();
      draw();
    };
    const pick = (id: string, action: string) => {
      click('[data-deck-id=' + id + '] .menu-btn');
      click('[data-id=' + action + ']');
    };
    const toast = () => firstValueFrom(TestBed.inject(ToastService).toasts$);
    const order = (current = rows) => {
      const req = http.expectOne({ method: 'PUT', url: '/api/decks/order' });
      const { folderId, seen, deckIds } = req.request.body;
      const group = current
        .filter((d) => (d.folderId ?? null) === (folderId ?? null))
        .map((d) => d.id);
      const complete = (ids: string[]) =>
        ids.length === group.length && group.every((id) => ids.includes(id));
      if (!complete(seen) || !complete(deckIds) || group.some((id, i) => seen[i] !== id))
        req.flush(
          { detail: 'The decks changed. Reload the list.' },
          { status: 409, statusText: 'Conflict' },
        );
      else req.flush(null, { status: 204, statusText: 'No Content' });
      draw();
      return req.request.body;
    };
    draw();
    get().flush(rows);
    http.expectOne('/api/decks/folders').flush(choices);
    draw();
    return { component, fixture, el, http, draw, get, ids, click, pick, toast, order };
  }
  const body = { deckIds: ['c', 'b'], seen: ['b', 'c'], folderId: 'f' };
  const detail = { ...decks[0], tags: [], notes: null, cards: [], updatedAt: '2026-12-01' };
  const readFolders = { method: 'GET', url: '/api/decks/folders' };
  it('keeps a new folder and its deck when the opening read is late', async () => {
    const t = await loaded();
    const old = t.http.expectOne(readFolders);
    t.click('.menu-btn');
    t.click('[data-id=folder]');
    t.click('.new-folder');
    t.type('New', '#folder-name');
    t.click('.folder-dialog .submit-btn');
    const add = t.http.expectOne({ method: 'POST', url: readFolders.url });
    expect(add.request.body).toEqual({ name: 'New' });
    const folder = { id: 'new', name: 'New' };
    add.flush(folder, { status: 201, statusText: 'Created' });
    expect(old.cancelled).toBeTrue();
    const move = t.http.expectOne({ method: 'PUT', url: '/api/decks/a' });
    expect(move.request.body).toEqual({ folderId: folder.id });
    move.flush({ ...detail, ...mixed[0], folderId: folder.id });
    if (!old.cancelled) old.flush(folders);
    expect(t.component.list.folders()).toContain(folder);
    t.http.expectOne(readFolders).flush([...folders, folder]);
    t.draw();
    expect(t.component.list.folders()).toEqual([...folders, folder]);
    t.http.verify();
  });
  it('lists a folder once when a refresh sees it before the create response', async () => {
    const t = await live(mixed);
    t.click('.folder-trigger');
    t.click('.new-folder');
    t.component.folderDraft = 'New';
    t.component.submitFolder();
    const add = t.http.expectOne({ method: 'POST', url: readFolders.url });
    expect(add.request.body).toEqual({ name: 'New' });
    const folder = { id: 'new', name: 'New' };
    t.component.list.loadFolders();
    t.http.expectOne(readFolders).flush([...folders, folder]);
    add.flush(folder, { status: 201, statusText: 'Created' });
    t.draw();
    expect(t.component.list.folders()).toEqual([...folders, folder]);
    t.http.verify();
  });
  for (const success of [true, false]) {
    it('lets a move finish after leaving the page, success=' + success, async () => {
      const t = await live(mixed, 'f');
      t.pick('b', 'folder');
      t.click('.folder-options button:last-child');
      const move = t.http.expectOne({ method: 'PUT', url: '/api/decks/b' });
      expect(move.request.body).toEqual({ folderId: 'e' });
      t.fixture.destroy();
      expect(move.cancelled).toBeFalse();
      if (success) {
        move.flush({ ...detail, folderId: 'e' });
        t.get().flush([mixed[0], mixed[2], { ...decks[0], folderId: 'e' }]);
        expect(t.component.list.decks().map((d) => d.folderId)).toEqual([undefined, 'f', 'e']);
      } else {
        move.flush({ detail: 'Folder not found' }, { status: 404, statusText: 'Not found' });
        t.get().flush(mixed);
        expect(await t.toast()).toEqual([
          jasmine.objectContaining({ kind: 'error', message: 'Folder not found' }),
        ]);
      }
      expect(t.component.folderPage).toBe('list');
      expect(t.component.list.error()).toBe('');
      t.http.verify();
    });
  }
  it('finishes both writes of Create and move even when leaving before creation answers', async () => {
    const t = await live(mixed);
    t.pick('b', 'folder');
    t.click('.new-folder');
    t.component.folderDraft = 'New';
    t.component.submitFolder();
    const add = t.http.expectOne({ method: 'POST', url: readFolders.url });
    expect(add.request.body).toEqual({ name: 'New' });
    t.fixture.destroy();
    expect(add.cancelled).toBeFalse();
    add.flush({ id: 'new', name: 'New' }, { status: 201, statusText: 'Created' });
    const move = t.http.expectOne({ method: 'PUT', url: '/api/decks/b' });
    expect(move.request.body).toEqual({ folderId: 'new' });
    move.flush({ ...detail, folderId: 'new' });
    expect(t.component.list.folders()).toEqual(folders);
    t.get().flush([mixed[0], mixed[2], { ...decks[0], folderId: 'new' }]);
    t.http.verify();
  });
  for (const success of [true, false]) {
    it(
      'reports Import after navigation without reopening the result, success=' + success,
      async () => {
        const t = await live(mixed, 'f');
        const window = importer(t.fixture);
        window.openImportModal();
        window.importName = 'Forests';
        window.importText = '1 Forest';
        window.submitImport();
        const req = t.http.expectOne({ method: 'POST', url: '/api/decks/import' });
        expect(req.request.serializeBody()).toBe(
          JSON.stringify({ name: 'Forests', text: '1 Forest' }),
        );
        t.fixture.destroy();
        expect(req.cancelled).toBeFalse();
        if (success) {
          const deck = { ...detail, id: 'i', name: 'Forests', folderId: null, format: null };
          req.flush({ deck, cardsResolved: 1, cardsTotal: 1, unresolvedCards: [] });
          t.get().flush([deck, ...mixed]);
          expect(await t.toast()).toEqual([
            jasmine.objectContaining({ kind: 'success', message: 'Imported “Forests”.' }),
          ]);
        } else {
          req.flush(
            { detail: 'A deck import is limited to 1,000 cards.' },
            { status: 400, statusText: 'Bad request' },
          );
          expect(await t.toast()).toEqual([
            jasmine.objectContaining({
              kind: 'error',
              message: 'A deck import is limited to 1,000 cards.',
            }),
          ]);
        }
        expect(window.importState).toBe('loading');
        expect(localStorage.getItem('deck-folder')).toBe('f');
        t.http.verify();
      },
    );
  }
  it('does not send the move as another account when sign-out interrupts creation', async () => {
    const t = await live(mixed);
    t.component.list.saveFolder('New', '', decks[0], () => fail('closed view callback'));
    const add = t.http.expectOne({ method: 'POST', url: readFolders.url });
    expect(add.request.body).toEqual({ name: 'New' });
    t.fixture.destroy();
    const store = TestBed.inject(Store);
    store.dispatch(AuthActions.logout());
    store.dispatch(AuthActions.loginSuccess({ username: 'other', token: 'other' }));
    if (!add.cancelled)
      add.flush({ id: 'new', name: 'New' }, { status: 201, statusText: 'Created' });
    t.http.expectNone({ method: 'PUT', url: '/api/decks/b' });
    expect(await t.toast()).toEqual([]);
    t.http.verify();
  });

  for (const action of ['move', 'import']) {
    it('retires a pending ' + action + ' on logout without a toast or reload', async () => {
      const t = await live(mixed);
      if (action === 'move')
        t.component.list.move(decks[0], 'e', () => fail('closed view callback'));
      else {
        importer(t.fixture).importText = '1 Forest';
        importer(t.fixture).submitImport();
      }
      const req = t.http.expectOne(
        action === 'move'
          ? { method: 'PUT', url: '/api/decks/b' }
          : { method: 'POST', url: '/api/decks/import' },
      );
      t.fixture.destroy();
      expect(req.cancelled).toBeFalse();
      TestBed.inject(Store).dispatch(AuthActions.logout());
      expect(req.cancelled).toBeTrue();
      expect(await t.toast()).toEqual([]);
      t.http.verify();
    });
  }

  for (const oldFirst of [true, false]) {
    it('keeps both moves across navigation, old move answers first=' + oldFirst, async () => {
      const t = await live(mixed);
      t.component.list.move(decks[0], 'e', () => fail('closed view callback'));
      const old = t.http.expectOne({ method: 'PUT', url: '/api/decks/b' });
      expect(old.request.body).toEqual({ folderId: 'e' });
      t.fixture.destroy();
      const returned = TestBed.createComponent(DeckListComponent);
      returned.detectChanges();
      t.get().flush(mixed);
      t.http.expectOne(readFolders).flush(folders);
      returned.componentInstance.list.move(decks[2], '', () => {});
      const recent = t.http.expectOne({ method: 'PUT', url: '/api/decks/c' });
      expect(recent.request.body).toEqual({ folderId: null });
      const movedB = { ...decks[0], folderId: 'e' };
      const movedC = { ...decks[2], folderId: null };
      const finishOld = () => old.flush({ ...detail, ...movedB });
      const finishNew = () => recent.flush({ ...detail, ...movedC });
      (oldFirst ? finishOld : finishNew)();
      const stale = t.get();
      (oldFirst ? finishNew : finishOld)();
      expect(stale.cancelled).toBeTrue();
      const latest = [mixed[0], movedC, movedB];
      t.get().flush(latest);
      expect(returned.componentInstance.list.decks()).toEqual(latest);
      t.http.verify();
    });
  }

  it('retains a late rename when the returned page saves a new folder order', async () => {
    const t = await live(mixed, 'f');
    t.component.list.saveFolder('Sunday', 'f', null, () => fail('closed view callback'));
    const rename = t.http.expectOne({ method: 'PUT', url: readFolders.url + '/f' });
    expect(rename.request.body).toEqual({ name: 'Sunday' });
    t.fixture.destroy();
    const returned = TestBed.createComponent(DeckListComponent);
    returned.detectChanges();
    t.get().flush(mixed);
    t.http.expectOne(readFolders).flush(folders);
    const list = returned.componentInstance.list;
    list.orderFolder(1);
    const order = t.http.expectOne({ method: 'PUT', url: readFolders.url + '/order' });
    expect(order.request.body).toEqual({ folderIds: ['e', 'f'] });
    const sunday = { id: 'f', name: 'Sunday' };
    rename.flush(sunday);
    t.get().flush(mixed);
    t.http.expectOne(readFolders).flush([sunday, folders[1]]);
    expect(list.selected()).toEqual(sunday);
    order.flush(null, { status: 204, statusText: 'No Content' });
    t.get().flush(mixed);
    t.http.expectOne(readFolders).flush([folders[1], sunday]);
    expect(list.folders()).toEqual([folders[1], sunday]);
    t.http.verify();
  });

  for (const operation of ['delete', 'order']) {
    it('refreshes the returned list after a late folder ' + operation, async () => {
      const t = await live(mixed, 'f');
      const deleting = operation === 'delete';
      if (deleting) t.component.list.deleteFolder('f', () => fail('closed view callback'));
      else t.component.list.orderFolder(1);
      const write = t.http.expectOne(
        deleting
          ? { method: 'DELETE', url: readFolders.url + '/f' }
          : { method: 'PUT', url: readFolders.url + '/order' },
      );
      expect(write.request.body).toEqual(deleting ? null : { folderIds: ['e', 'f'] });
      t.fixture.destroy();
      const returned = TestBed.createComponent(DeckListComponent);
      returned.detectChanges();
      const stale = t.http.expectOne(readFolders);
      const opening = t.get();
      write.flush(null, { status: 204, statusText: 'No Content' });
      expect(stale.cancelled).toBeTrue();
      expect(opening.cancelled).toBeTrue();
      const latest = deleting ? [folders[1]] : [folders[1], folders[0]];
      t.http.expectOne(readFolders).flush(latest);
      t.get().flush(deleting ? mixed.map((d) => ({ ...d, folderId: null })) : mixed);
      expect(returned.componentInstance.list.folders()).toEqual(latest);
      expect(returned.componentInstance.list.folder()).toBe(deleting ? '' : 'f');
      t.http.verify();
    });
  }

  it('reveals the selected folder again when Cancel rebuilds the list', async () => {
    const choices = Array.from({ length: 9 }, (_, i) => ({ id: 'f' + i, name: 'Folder ' + i }));
    const t = await live(mixed, 'f8', 'manual', choices);
    t.component.openFolders();
    const reveal = spyOn(Element.prototype, 'scrollIntoView').and.callThrough();
    t.component.folderStep('rename');
    expect(reveal).not.toHaveBeenCalled();
    t.click('.folder-dialog .cancel-btn');
    const selected = t.el.querySelector('.folder-options [aria-current="true"]');
    expect(selected?.textContent?.trim()).toBe('Folder 8');
    expect(reveal).toHaveBeenCalledOnceWith({ block: 'nearest' });
    expect(reveal.calls.mostRecent()?.object).toBe(selected!);
    expect(document.activeElement).toBe(t.el.querySelector('.folder-dialog .modal-close-btn'));
  });

  /** A page left during a write, and the one opened after it, which has read its lists. */
  async function returned(write: (t: Awaited<ReturnType<typeof live>>) => void) {
    const t = await live(mixed, 'f');
    write(t);
    const req = t.http.expectOne((r) => r.method !== 'GET');
    t.fixture.destroy();
    const fixture = TestBed.createComponent(DeckListComponent);
    fixture.detectChanges();
    t.get().flush(mixed);
    t.http.expectOne(readFolders).flush(folders);
    const page = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    return { ...t, req, page, el, again: fixture };
  }
  const deleteCurrent = (t: Awaited<ReturnType<typeof live>>) => {
    t.component.openFolders();
    t.component.folderStep('delete');
    t.component.submitFolder();
  };
  const gone = [folders[1]];

  it('reads the folders again on the returned page after a late failure', async () => {
    const t = await returned((old) => {
      old.component.openFolders();
      old.component.folderStep('rename');
      old.component.folderDraft = 'Sunday';
      old.component.submitFolder();
    });
    t.req.flush(null, { status: 500, statusText: 'Down' });
    t.http.expectOne(readFolders).flush(folders);
    expect(await t.toast()).toEqual([jasmine.objectContaining({ kind: 'error' })]);
    t.http.verify();
  });

  it('says a duplicate that ended after its page was left', async () => {
    const t = await returned((old) => old.pick('b', 'duplicate'));
    t.req.flush({ ...detail, id: 'copy', name: 'Thrasios copy' });
    t.get().flush(mixed);
    expect(await t.toast()).toEqual([
      jasmine.objectContaining({ kind: 'success', message: 'Created Thrasios copy.' }),
    ]);
    t.http.verify();
  });

  it('says why a late deck reorder was refused and reads the decks again', async () => {
    const t = await returned((old) => old.pick('b', 'down'));
    expect(t.req.request.url).toBe('/api/decks/order');
    t.req.flush({ detail: 'Changed.' }, { status: 409, statusText: 'Conflict' });
    t.get().flush(mixed);
    expect(await t.toast()).toEqual([
      jasmine.objectContaining({
        message: 'Your decks changed, so the move was not saved. Try again.',
      }),
    ]);
    t.http.verify();
  });

  for (const step of ['rename', 'delete'] as const) {
    it('closes ' + step + ' when an earlier delete takes its folder away', async () => {
      const t = await returned(deleteCurrent);
      t.page.openFolders();
      t.page.folderStep(step);
      t.req.flush(null, { status: 204, statusText: 'No Content' });
      t.http.expectOne(readFolders).flush(gone);
      t.get().flush(mixed);
      t.again.detectChanges();
      expect(t.page.folderPage).toBe('list');
      expect(t.el.querySelector('.folder-dialog .folder-error')?.textContent?.trim()).toBe(
        'That folder no longer exists.',
      );
      t.page.submitFolder();
      t.http.verify();
    });
  }

  it('leaves a step open while its folder is still there, and saves to that folder', async () => {
    const t = await live(mixed, 'f');
    t.component.openFolders();
    t.component.folderStep('rename');
    t.component.list.loadFolders();
    t.http.expectOne(readFolders).flush(folders);
    expect(t.component.folderPage).toBe('rename');
    t.component.list.choose('e');
    t.component.folderDraft = 'Sunday';
    t.component.submitFolder();
    const save = t.http.expectOne({ method: 'PUT', url: readFolders.url + '/f' });
    save.flush({ id: 'f', name: 'Sunday' });
    t.draw();
    expect(t.component.list.folders()[0].name).toBe('Sunday');
    t.http.verify();
  });

  it('keeps a new folder step open when the folders are read again', async () => {
    const t = await live(mixed, 'f');
    t.component.openFolders();
    t.component.folderStep('new');
    t.component.list.loadFolders();
    t.http.expectOne(readFolders).flush(gone);
    expect(t.component.folderPage).toBe('new');
    t.http.verify();
  });

  it('says nothing of a folder missing while its own delete is still running', async () => {
    const t = await live(mixed, 'f');
    deleteCurrent(t);
    const req = t.http.expectOne({ method: 'DELETE', url: readFolders.url + '/f' });
    t.component.list.loadFolders();
    t.http.expectOne(readFolders).flush(gone);
    expect(t.component.folderPage).toBe('delete');
    expect(t.component.list.error()).toBe('');
    req.flush(null, { status: 204, statusText: 'No Content' });
    t.get().flush(mixed);
    expect(t.component.folderPage).toBeNull();
    t.http.verify();
  });

  it('shows a row reached by Tab or Shift+Tab', async () => {
    const t = await live(mixed);
    t.click('.folder-trigger');
    const row = t.el.querySelector<HTMLElement>('.folder-options button:last-child')!;
    const reveal = spyOn(row, 'scrollIntoView');
    for (const shiftKey of [false, true])
      row.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', shiftKey, bubbles: true }));
    expect(reveal.calls.allArgs()).toEqual([[{ block: 'nearest' }], [{ block: 'nearest' }]]);
  });

  it('says the folders did not load and stays up, busy, while Try again reads them', async () => {
    const t = await loaded();
    const down = { status: 503, statusText: 'Unavailable' };
    t.http.expectOne(readFolders).flush(null, down);
    t.draw();
    const panel = () => t.el.querySelector<HTMLElement>('app-load-error[inline]');
    const button = () => panel()!.querySelector<HTMLButtonElement>('button')!;
    expect(panel()!.textContent).toContain("Folders didn't load");
    expect(button().textContent?.trim()).toBe('Try again');
    for (const succeeds of [false, true]) {
      button().click();
      t.draw();
      expect(button().getAttribute('aria-busy')).toBe('true');
      const read = t.http.expectOne(readFolders);
      if (succeeds) read.flush(folders);
      else read.flush(null, down);
      t.draw();
      if (!succeeds) expect(button().getAttribute('aria-busy')).toBeNull();
    }
    expect(panel()).toBeNull();
    t.http.verify();
  });
  it('only accepts the latest folder retry, even if the older one fails last', async () => {
    const t = await live(mixed, 'f');
    const retry = () => {
      t.component.list.loadFolders();
      return t.http.expectOne(readFolders);
    };
    const old = retry();
    retry().flush([folders[0]]);
    expect(old.cancelled).toBeTrue();
    if (!old.cancelled) old.flush(null, { status: 503, statusText: 'Unavailable' });
    t.draw();
    expect(t.component.list.failed()).toBeFalse();
    expect(t.ids()).toBe('bc');
    t.http.verify();
  });
  for (const action of ['rename', 'delete', 'order']) {
    it('replaces a pending folder read on successful ' + action, async () => {
      const t = await loaded('manual', 'f');
      t.load();
      t.click('.folder-trigger');
      t.component.list.loadFolders();
      const old = t.http.expectOne(readFolders);
      if (action === 'order') {
        t.click('.folder-down');
        t.http.expectOne({ method: 'PUT', url: '/api/decks/folders/order' }).flush(null);
      } else {
        t.click('.folder-' + action);
        if (action === 'rename') t.type('Other', '#folder-name');
        t.click('.folder-dialog .submit-btn');
        t.http
          .expectOne({
            method: action === 'rename' ? 'PUT' : 'DELETE',
            url: '/api/decks/folders/f',
          })
          .flush(action === 'rename' ? { id: 'f', name: 'Other' } : null);
      }
      expect(old.cancelled).toBeTrue();
      const latest = [...t.component.list.folders(), { id: 'g', name: 'Extra' }];
      t.http.expectOne(readFolders).flush(latest);
      expect(t.component.list.folders()).toEqual(latest);
      t.http.verify();
    });
  }
  for (const action of ['rename', 'format', 'cover']) {
    it('updates My order after ' + action + ' without displacing saved positions', async () => {
      // The first two are unranked. There is no rank field on the wire.
      const ranked = { ...decks[0], id: 'r', updatedAt: '2026-01-01' };
      const t = await live([mixed[0], decks[2], decks[0], ranked], 'f');
      expect(t.ids()).toBe('cbr');
      const deck = decks[0];
      let patch;
      if (action === 'rename') {
        t.pick('b', action);
        t.component.renameDraft = 'Edited';
        t.component.commitRename(deck);
        patch = { name: 'Edited' };
      } else if (action === 'format') {
        t.pick('b', action);
        t.component.formatDraft = null;
        t.component.submitFormat();
        patch = { format: null };
      } else {
        t.component.onCoverSelected(deck, 'art.jpg');
        patch = { coverUri: 'art.jpg' };
      }
      const update = t.http.expectOne({ method: 'PUT', url: '/api/decks/b' });
      expect(update.request.body).toEqual(patch);
      update.flush({ ...detail, ...patch });
      t.draw();
      const fresh = t.http.match({ method: 'GET', url: '/api/decks' });
      expect(fresh.length).toBe(1);
      fresh[0]?.flush([
        mixed[0],
        { ...deck, ...patch, updatedAt: detail.updatedAt },
        decks[2],
        ranked,
      ]);
      t.draw();
      expect(t.ids()).toBe('bcr');
      t.component.list.choose('');
      t.draw();
      expect(t.ids()).toBe('abcr');
      t.http.verify();
    });
  }
  for (const remaining of [0, 1]) {
    it('recovers focus after closing Move early with ' + remaining + ' decks left', async () => {
      const t = await live(mixed.slice(0, 2 + remaining), 'f');
      t.pick('b', 'folder');
      t.click('.folder-options button:last-child');
      const move = t.http.expectOne({ method: 'PUT', url: '/api/decks/b' });
      expect(move.request.body).toEqual({ folderId: 'e' });
      t.click('.folder-dialog .modal-close-btn');
      expect(document.activeElement).toBe(t.el.querySelector('.menu-btn'));
      move.flush({ ...detail, folderId: 'e' });
      t.get().flush([mixed[0], ...mixed.slice(2, 2 + remaining), { ...decks[0], folderId: 'e' }]);
      t.draw();
      expect(t.ids()).toBe(remaining ? 'c' : '');
      expect(document.activeElement).toBe(
        t.el.querySelector(remaining ? '[data-deck-id=c] .menu-btn' : '.si-input'),
      );
    });
  }
  it('turns off all move destinations offline but keeps local folder filtering', async () => {
    const t = await live(mixed);
    t.pick('b', 'folder');
    const toasts = TestBed.inject(ToastService);
    toasts.setStatus('Offline');
    t.draw();
    const choices = () =>
      Array.from(t.el.querySelectorAll<HTMLButtonElement>('.folder-options button'));
    expect(choices().length).toBe(3);
    for (const button of choices()) {
      expect(button.disabled).toBeTrue();
      expect(button.title).toBe(NEEDS_CONNECTION);
      button.click();
    }
    t.http.expectNone('/api/decks/b');
    toasts.setStatus(null);
    t.draw();
    expect(choices().map((b) => b.disabled)).toEqual([false, false, false]);
    t.click('.folder-dialog .modal-close-btn');
    toasts.setStatus('Offline');
    t.click('.folder-trigger');
    expect(choices().map((b) => b.disabled)).toEqual([false, false, false]);
    t.click('.folder-options button:nth-child(2)');
    expect(t.ids()).toBe('bc');
  });
  it('explains a cross-folder drop without saving or reporting a drop on itself', async () => {
    const t = await live(mixed);
    const handle = t.el.querySelector<HTMLElement>('.drag-handle')!;
    spyOn(handle, 'setPointerCapture');
    spyOn(handle, 'hasPointerCapture').and.returnValue(true);
    const hit = spyOn(document, 'elementFromPoint');
    const drop = (id: string) => {
      hit.and.returnValue(t.el.querySelector('[data-deck-id=' + id + ']'));
      for (const type of ['pointerdown', 'pointerup'])
        handle.dispatchEvent(new PointerEvent(type, { isPrimary: true, button: 0 }));
      t.draw();
    };
    const status = t.el.querySelector<HTMLElement>('[role=status]')!;
    drop('b');
    expect(status.textContent).toBe('');
    drop('a');
    expect(status.textContent).toBe(
      'Reorder decks within the same folder. Use Move to folder to change folders.',
    );
    expect(status.offsetWidth).toBeGreaterThan(1);
    expect(t.ids()).toBe('abc');
    const refusal = status.textContent;
    handle.dispatchEvent(new PointerEvent('pointerdown', { isPrimary: true, button: 0 }));
    t.draw();
    expect(status.textContent).toBe('');
    handle.dispatchEvent(new PointerEvent('pointerup', { isPrimary: true, button: 0 }));
    t.draw();
    expect(status.textContent).toBe(refusal);
    // The line speaks about the view it was said in: another folder or sort drops it.
    const after = (act: () => void) => {
      act();
      t.draw();
      return status.textContent;
    };
    expect(after(() => t.component.list.choose(''))).not.toBe('');
    expect(after(() => t.component.list.choose('f'))).toBe('');
    t.component.list.message.set('Saved.');
    t.component.list.error.set('Failed.');
    expect(after(() => t.component.list.sortBy('name'))).toBe('');
    expect(t.el.querySelector('.folder-error')).toBeNull();
    t.http.verify();
  });
  it('All keeps the unfiled slot and offers only moves in this folder', async () => {
    const t = await live(mixed);
    expect(t.el.querySelector('[data-deck-id=a] .drag-handle')).toBeNull();
    t.click('[data-deck-id=b] .menu-btn');
    expect(document.querySelector('[data-id=up]')).toBeNull();
    t.click('[data-id=down]');
    expect(t.order()).toEqual(body);
    expect(t.ids()).toBe('acb');
    expect(t.el.querySelector('[role=status]')?.textContent).toBe(
      'Zombies moved to position 2 of 2.',
    );
    expect(await t.toast()).toEqual([]);
  });
  for (const action of ['rename', 'format', 'cover', 'create', 'delete']) {
    it('discards an older duplicate read when ' + action + ' succeeds', async () => {
      const t = await live(mixed);
      t.pick('a', 'duplicate');
      const copy = { id: 'x', name: 'Burn (Copy)', folderId: null };
      t.http.expectOne({ method: 'POST', url: '/api/decks/a/duplicate' }).flush(copy);
      const stale = [{ ...decks[1], ...copy, updatedAt: '2026-11-30' }, ...mixed];
      const old = t.get();
      let current;
      if (action === 'create') {
        t.component.openCreateForm();
        t.component.createForm.setValue({ name: 'New', format: null });
        t.component.submitCreate();
        const create = t.http.expectOne({ method: 'POST', url: '/api/decks' });
        expect(create.request.body).toEqual({ name: 'New', format: null, coverUri: null });
        const added = { ...detail, id: 'n', name: 'New', folderId: null, format: null };
        create.flush(added);
        current = [added, ...stale];
      } else if (action === 'delete') {
        t.pick('b', 'delete');
        t.component.confirmDelete();
        t.http.expectOne({ method: 'DELETE', url: '/api/decks/b' }).flush(null);
        current = stale.filter((d) => d.id !== 'b');
      } else {
        const b = decks[0];
        let patch;
        if (action === 'rename') {
          t.pick('b', 'rename');
          t.component.renameDraft = 'Changed';
          t.component.commitRename(b);
          patch = { name: 'Changed' };
        } else if (action === 'format') {
          t.pick('b', 'format');
          t.component.formatDraft = null;
          t.component.submitFormat();
          patch = { format: null };
        } else {
          t.component.onCoverSelected(b, 'new.jpg');
          patch = { coverUri: 'new.jpg' };
        }
        const update = t.http.expectOne({ method: 'PUT', url: '/api/decks/b' });
        expect(update.request.body).toEqual(patch);
        update.flush({ ...detail, ...patch });
        current = stale.map((d) =>
          d.id === 'b' ? { ...d, ...patch, updatedAt: detail.updatedAt } : d,
        );
      }
      expect(old.cancelled).toBeTrue();
      if (!old.cancelled) old.flush(stale);
      t.get().flush(current);
      t.draw();
      expect(t.component.list.decks()).toEqual(current);
      expect(t.ids()).toBe(current.map((d) => d.id).join(''));
      t.http.verify();
    });
  }
  it('marks the move a folder cannot make as soon as Folders opens, and after reconnecting', async () => {
    const t = await live(mixed, 'f');
    t.click('.folder-trigger');
    const up = () => t.el.querySelector<HTMLButtonElement>('.folder-up')!;
    expect(up().getAttribute('aria-disabled')).toBe('true');
    expect(up().disabled).toBeFalse();
    expect(t.el.querySelector('.folder-down')!.getAttribute('aria-disabled')).toBeNull();
    const toasts = TestBed.inject(ToastService);
    toasts.setStatus('Offline');
    t.draw();
    expect(up().disabled).toBeTrue();
    toasts.setStatus(null);
    t.draw();
    expect(up().disabled).toBeFalse();
    expect(up().getAttribute('aria-disabled')).toBe('true');
    expect(t.el.querySelector('.folder-down')!.getAttribute('aria-disabled')).toBeNull();
  });
  it('keeps a closed folder dialog closed when Save answers', async () => {
    const t = await live(mixed);
    t.click('.folder-trigger');
    t.click('.new-folder');
    const input = t.el.querySelector<HTMLInputElement>('#folder-name')!;
    input.value = 'Later';
    input.dispatchEvent(new Event('input'));
    t.draw();
    t.click('.folder-dialog .submit-btn');
    const save = t.http.expectOne({ method: 'POST', url: '/api/decks/folders' });
    expect(save.request.body).toEqual({ name: 'Later' });
    const submit = t.el.querySelector<HTMLButtonElement>('.folder-dialog .submit-btn')!;
    expect(submit.disabled).toBeFalse();
    expect(submit.getAttribute('aria-disabled')).toBe('true');
    t.click('.folder-dialog .modal-close-btn');
    save.flush({ id: 'l', name: 'Later' });
    t.draw();
    expect(t.el.querySelector('.folder-dialog')).toBeNull();
    expect(t.component.list.folders().at(-1)?.name).toBe('Later');
  });
  it('leaves a newly opened Folders dialog alone when a move finishes', async () => {
    const t = await live(mixed);
    t.pick('b', 'folder');
    t.click('.folder-options button');
    const move = t.http.expectOne({ method: 'PUT', url: '/api/decks/b' });
    expect(move.request.body).toEqual({ folderId: null });
    const unfile = t.el.querySelector<HTMLButtonElement>('.folder-options button')!;
    expect(unfile.disabled).toBeFalse();
    expect(unfile.getAttribute('aria-disabled')).toBe('true');
    t.click('.folder-dialog .modal-close-btn');
    t.click('.folder-trigger');
    t.click('.new-folder');
    expect(t.component.folderPage).toBe('list');
    move.flush({ ...detail, folderId: null });
    t.get().flush([{ ...mixed[1], folderId: null }, mixed[0], mixed[2]]);
    t.draw();
    expect(t.el.querySelector('#folder-title')?.textContent?.trim()).toBe('Folders');
    expect(document.activeElement).toBe(t.el.querySelector('.folder-dialog .modal-close-btn'));
  });
  it('keeps typing focus in New Deck when Move up finishes', async () => {
    const t = await live(mixed);
    t.pick('c', 'up');
    t.click('.header-actions .create-btn');
    const input = t.el.querySelector<HTMLInputElement>('#create-deck-name')!;
    expect(document.activeElement).toBe(input);
    input.value = 'New';
    input.dispatchEvent(new Event('input'));
    expect(t.order()).toEqual(body);
    expect(t.ids()).toBe('acb');
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('New');
  });
  it('renders the compact switch on an empty folder resize without another event', async () => {
    const t = await live(mixed, 'e', 'manual', [...folders, { id: 'g', name: 'Other' }]);
    t.el.style.width = '1200px';
    t.fixture.autoDetectChanges();
    await settleLayout();
    expect(t.ids()).toBe('');
    expect(t.el.querySelector('.switch-row')).not.toBeNull();
    expect(t.el.querySelector('.folder-bar.compact')).toBeNull();
    t.el.style.width = '220px';
    await settleLayout();
    expect(t.component.collapsed()).toBeTrue();
    expect(t.el.querySelector('.folder-bar.compact')).not.toBeNull();
  });
  it('refreshes All in My order after the selected folder moves', async () => {
    const other = { ...mixed[2], folderId: 'e' };
    const t = await live([mixed[0], mixed[1], other], 'f');
    t.click('.folder-trigger');
    t.click('.folder-down');
    const order = t.http.expectOne({ method: 'PUT', url: '/api/decks/folders/order' });
    expect(order.request.body).toEqual({ folderIds: ['e', 'f'] });
    order.flush(null, { status: 204, statusText: 'No Content' });
    t.get().flush([mixed[0], other, mixed[1]]);
    t.draw();
    t.click('.folder-options button');
    expect(t.ids()).toBe('acb');
    expect(await t.toast()).toContain(
      jasmine.objectContaining({ kind: 'success', message: 'Folder order saved.' }),
    );
  });
  it('drops a pending duplicate reload when a different group saves first', async () => {
    const t = await live(mixed);
    t.pick('a', 'duplicate');
    const copy = { id: 'x', name: 'Burn (Copy)', folderId: null };
    t.http.expectOne({ method: 'POST', url: '/api/decks/a/duplicate' }).flush(copy);
    const old = t.get();
    t.pick('c', 'up');
    const current = [{ ...decks[1], ...copy }, ...mixed];
    expect(t.order(current)).toEqual(body);
    expect(old.cancelled).toBeTrue();
    if (!old.cancelled) old.flush(current);
    t.get().flush([current[0], decks[1], decks[2], decks[0]]);
    t.draw();
    expect(t.ids()).toBe('xacb');
    expect(document.activeElement).toBe(t.el.querySelector('[data-deck-id=c] .menu-btn'));
  });
  for (const conflict of [false, true])
    it(
      'refocuses after ' + (conflict ? 'a rejected order' : 'a changed list during save'),
      async () => {
        const t = await live(mixed, 'f');
        t.pick('c', 'up');
        (document.activeElement as HTMLElement).blur();
        if (!conflict) {
          t.component.retry();
          t.get().flush(mixed.map((d) => ({ ...d })));
          t.draw();
        }
        expect(t.order(conflict ? mixed.slice(1, 2) : mixed)).toEqual(body);
        if (conflict)
          expect(await t.toast()).toContain(
            jasmine.objectContaining({
              kind: 'error',
              message: 'Your decks changed, so the move was not saved. Try again.',
            }),
          );
        t.get().flush(conflict ? mixed.slice(1, 2) : [mixed[0], mixed[2], mixed[1]]);
        t.draw();
        expect(t.ids()).toBe(conflict ? 'b' : 'cb');
        expect(document.activeElement).toBe(
          t.el.querySelector(conflict ? '.si-input' : '[data-deck-id=c] .menu-btn'),
        );
      },
    );
  it('focuses the next menu after a deck leaves the selected folder', async () => {
    const t = await live(mixed, 'f');
    t.pick('b', 'folder');
    t.click('.folder-options button');
    const req = t.http.expectOne('/api/decks/b');
    expect(req.request.body).toEqual({ folderId: null });
    req.flush({ ...detail, folderId: null });
    t.get().flush([{ ...decks[0], folderId: null }, ...mixed.filter((d) => d.id !== 'b')]);
    t.draw();
    expect(t.ids()).toBe('c');
    expect(document.activeElement).toBe(t.el.querySelector('[data-deck-id=c] .menu-btn'));
  });
  it('focuses search after deleting the last folder', async () => {
    const t = await live(mixed, 'f', 'edited', folders.slice(0, 1));
    t.click('.folder-trigger');
    expect(getComputedStyle(t.el.querySelector('.folder-delete')!).color).toBe(
      'rgb(248, 113, 113)',
    );
    t.click('.folder-delete');
    t.click('.folder-dialog .submit-btn');
    t.http.expectOne('/api/decks/folders/f').flush(null);
    t.get().flush(mixed.map((d) => ({ ...d, folderId: null })));
    t.draw();
    expect(t.el.querySelector('.folder-trigger')).toBeNull();
    expect(document.activeElement).toBe(t.el.querySelector('.si-input'));
  });
  it('returns to the folder choices if only the move fails and can retry without creating twice', async () => {
    const t = await live(mixed);
    t.pick('b', 'folder');
    t.click('.new-folder');
    t.component.folderDraft = 'New';
    t.component.submitFolder();
    t.http.expectOne('/api/decks/folders').flush({ id: 'new', name: 'New' });
    const move = t.http.expectOne('/api/decks/b');
    expect(move.request.body).toEqual({ folderId: 'new' });
    move.flush({ detail: 'Move failed' }, { status: 400, statusText: 'Bad Request' });
    t.draw();
    expect(t.el.querySelector('.folder-options')?.textContent).toContain('New');
    expect(await t.toast()).toEqual([]);
    expect(t.el.querySelector('.folder-error')?.textContent).toContain('Move failed');
    expect(document.activeElement).toBe(t.el.querySelector('.folder-dialog .modal-close-btn'));
    t.click('.folder-options button:last-child');
    expect(t.http.expectOne('/api/decks/b').request.body).toEqual({ folderId: 'new' });
  });
  for (const action of ['delete', 'rename', 'order'])
    it('refreshes stale choices and keeps the failure visible after ' + action, async () => {
      const t = await live(mixed, 'f');
      t.click('.folder-trigger');
      if (action === 'order') {
        t.click('.folder-down');
        t.http
          .expectOne('/api/decks/folders/order')
          .flush(
            { detail: 'The folders changed. Reload the list.' },
            { status: 409, statusText: 'Conflict' },
          );
      } else {
        t.click('.folder-' + action);
        if (action === 'rename') t.component.folderDraft = 'Other';
        t.click('.folder-dialog .submit-btn');
        const req = t.http.expectOne({
          method: action === 'rename' ? 'PUT' : 'DELETE',
          url: '/api/decks/folders/f',
        });
        expect(req.request.body).toEqual(action === 'rename' ? { name: 'Other' } : null);
        req.flush({ detail: 'Folder not found' }, { status: 404, statusText: 'Not found' });
        t.get().flush(mixed.map((deck) => ({ ...deck, folderId: null })));
      }
      t.http.expectOne({ method: 'GET', url: '/api/decks/folders' }).flush(folders.slice(1));
      t.draw();
      expect(t.el.querySelector('.folder-options')?.textContent).toContain('Empty');
      expect(t.el.querySelector('.folder-options')?.textContent).not.toContain('Friday');
      expect(t.component.list.folder()).toBe('');
      expect(t.el.querySelector('.folder-error')?.textContent?.trim()).toBe(
        action === 'order' ? 'Your folders changed. Try again.' : 'Folder not found',
      );
      t.click('.folder-options button:last-child');
      expect(t.el.querySelector('.folder-error')).toBeNull();
      t.http.verify();
    });
  it('creates in the open folder and reveals the new deck despite the search', async () => {
    const t = await live(mixed, 'f');
    t.component.list.query.set('missing');
    t.draw();
    t.component.openCreateForm();
    t.component.createForm.setValue({ name: 'Test', format: null });
    t.component.submitCreate();
    const req = t.http.expectOne({ method: 'POST', url: '/api/decks' });
    expect(req.request.body).toEqual({ name: 'Test', coverUri: null, format: null, folderId: 'f' });
    req.flush({ ...detail, id: 'n', name: 'Test', format: null, legality: null });
    t.draw();
    expect(t.component.list.folder()).toBe('f');
    expect(t.el.querySelector<HTMLInputElement>('.si-input')!.value).toBe('');
    expect(t.ids()).toBe('nbc');
    t.component.list.choose('');
    t.draw();
    expect(t.ids()).toBe('anbc');
  });
  it('places the first deck in a previously empty folder ahead of later folders', async () => {
    const t = await live(mixed, 'e', 'manual', [folders[1], folders[0]]);
    t.component.openCreateForm();
    t.component.createForm.setValue({ name: 'New', format: null });
    t.component.submitCreate();
    const req = t.http.expectOne({ method: 'POST', url: '/api/decks' });
    expect(req.request.body).toEqual({ name: 'New', coverUri: null, format: null, folderId: 'e' });
    req.flush({ ...detail, id: 'n', name: 'New', format: null, folderId: 'e' });
    t.component.list.choose('');
    t.draw();
    expect(t.ids()).toBe('anbc');
  });

  async function importing() {
    const t = await live(mixed);
    t.click('.list-header button.import-btn');
    const query = (s: string) => t.el.querySelector<HTMLElement>('.import-modal ' + s)!;
    const fill = (s: string, value: string) => {
      const input = query(s) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      t.draw();
    };
    const pick = (file: File) => {
      const input = query('input[type=file]') as HTMLInputElement;
      const files = new DataTransfer();
      files.items.add(file);
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
      t.draw();
    };
    return { ...t, query, fill, pick };
  }
  const endpoint = '/api/decks/import';
  const answer = {
    deck: { ...detail, name: ' ', cards: [{ quantity: 2, quantityFoil: 1, quantityEtched: 1 }] },
    cardsResolved: 1,
    cardsTotal: 1,
    unresolvedCards: [],
    issues: [],
  };
  it('keeps the pasted draft on Escape and sends the list once with no overrides', async () => {
    const t = await importing();
    t.fill('textarea', '  4 Forest');
    t.fill('#import-deck-name', '  ');
    t.query('textarea').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    t.draw();
    expect(document.activeElement).toBe(t.el.querySelector('button.import-btn'));
    t.click('button.import-btn');
    await t.fixture.whenStable();
    expect((t.query('textarea') as HTMLTextAreaElement).value).toBe('  4 Forest');
    t.click('.import-modal .submit-btn');
    importer(t.fixture).submitImport();
    t.draw();
    expect(t.query('.submit-btn').textContent!.trim()).toBe('Importing…');
    const req = t.http.expectOne(endpoint);
    expect(req.request.body).toEqual({ text: '  4 Forest' });
    t.click('.import-modal .modal-close-btn');
    expect(t.el.querySelector('.import-modal')).toBeNull();
    req.flush(answer);
    t.get().flush(mixed);
    await t.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/');
    expect(await t.toast()).toContain(
      jasmine.objectContaining({ message: 'Imported “Imported Deck”.' }),
    );
    t.click('button.import-btn');
    expect((t.query('textarea') as HTMLTextAreaElement).value).toBe('');
  });
  it('opens a clean import immediately and submits both overrides', async () => {
    const t = await importing();
    importer(t.fixture).importFormat = 'modern';
    t.fill('#import-deck-name', '  Trees ');
    t.fill('textarea', '4 Forest');
    t.click('.import-modal .submit-btn');
    const req = t.http.expectOne(endpoint);
    expect(req.request.body).toEqual({ name: 'Trees', format: 'modern', text: '4 Forest' });
    req.flush({ ...answer, deck: { ...answer.deck, name: 'Trees' } });
    t.get().flush(mixed);
    await t.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/deck/' + detail.id);
  });
  it('refuses oversized or unsupported files, accepts exactly 2 MB and restores the paste on removal', async () => {
    const t = await importing();
    t.fill('textarea', '4 Forest');
    t.pick(new File(['bad'], 'deck.pdf'));
    expect(t.query('[role=alert]').textContent).toContain('Choose a TXT, CSV or DEK file.');
    t.pick(new File([new Uint8Array(2097153)], 'big.txt'));
    expect(t.query('[role=alert]').textContent).toContain('larger than 2 MB');
    t.pick(new File([new Uint8Array(2097152)], 'ok.DEK'));
    expect(t.query('[role=alert]')).toBeNull();
    expect(t.query('textarea')).toBeNull();
    expect(document.activeElement).toBe(t.query('.remove-file'));
    t.click('.remove-file');
    await t.fixture.whenStable();
    expect(document.activeElement).toBe(t.query('textarea'));
    expect((t.query('textarea') as HTMLTextAreaElement).value).toBe('4 Forest');
    t.http.verify();
  });
  const unsure = 'This deck may already be there. Check your decks first.';
  for (const [status, message] of [
    [0, unsure],
    [400, 'The list has no card lines.'],
    [408, unsure],
    [504, unsure],
    [413, 'The file is larger than 2 MB. Split it and import each part.'],
    [429, 'Too many requests. Try again in 17 seconds.'],
    [500, 'The server had a fault. Try again in a moment.'],
  ] as const) {
    it('keeps the file and retries the exact upload after ' + status, async () => {
      const t = await importing();
      const file = new File(['4 Forest'], 'trees.txt');
      t.pick(file);
      t.fill('#import-deck-name', 'Trees');
      importer(t.fixture).importFormat = 'pauper';
      const post = () =>
        t.http.expectOne({ method: 'POST', url: endpoint + '/file?name=Trees&format=pauper' });
      t.click('.import-modal .submit-btn');
      const req = post();
      if (status === 0) req.error(new ProgressEvent('error'));
      else
        req.flush(
          { detail: status === 400 ? message : '' },
          { status, statusText: 'Failed', headers: { 'Retry-After': '17' } },
        );
      // The write may have landed, so the list is asked again.
      if (message === unsure) t.get().flush(mixed);
      else t.http.expectNone('/api/decks');
      expect(t.query('[role=alert]').textContent).toContain(message);
      expect(t.query('[role=alert] strong').textContent).toBe(
        message === unsure ? 'No answer' : 'Import failed',
      );
      expect(document.activeElement).toBe(t.query('.submit-btn'));
      expect(t.query('.submit-btn').textContent!.trim()).toBe('Try again');
      t.click('.import-modal .submit-btn');
      const retry = post();
      expect(retry.request.body.get('file')).toBe(file);
      retry.flush({
        ...answer,
        issues: [{ reason: 'printingFallback', line: 1, text: '4 Forest' }],
      });
      t.get().flush(mixed);
      expect(t.query('#import-result-summary').textContent).toContain(
        '4 cards added. 1 line needs a look.',
      );
    });
  }
  it('counts all finishes and distinct lines, separates changed cards and explains every reason', async () => {
    const t = await importing();
    const cases = [
      [
        'printingUnavailable',
        'Added, but changed',
        'Printings didn’t load. Added without this printing.',
        '4 Spellstutter Sprite (MM3) 50',
      ],
      [
        'finishUnchecked',
        'Not added',
        'The finish couldn’t be checked. Add this card in the deck.',
        '1 Island *E*',
      ],
      [
        'printingFallback',
        'Added, but changed',
        'That printing doesn’t exist. The newest one was used.',
        '1 Sol Ring (ZZZ) 1',
      ],
      [
        'extraCommander',
        'Added, but changed',
        'There are already two commanders. Kept in the main deck.',
        '1 Krenko, Mob Boss *CMDR*',
      ],
      [
        'commanderNotAllowed',
        'Added, but changed',
        'This format has no commanders. Kept in the main deck.',
        '1 Atraxa, Praetors’ Voice *CMDR*',
      ],
      [
        'sideboardGuess',
        'Added, but changed',
        'No sideboard heading. Moved to the sideboard.',
        '1 Negate (M20) 69',
      ],
      ['companion', 'Not added', 'Decks have no companion slot yet.', '1 Kaheera, the Orphanguard'],
      ['quantity', 'Not added', 'A line takes 1 to 99 copies.', '100 Forest'],
      [
        'finish',
        'Not added',
        'That finish isn’t available for this printing.',
        '1 Black Lotus *F*',
      ],
      ['board', 'Not added', 'The row names an unknown board.', 'Island,1,Reserves'],
      ['unmatched', 'Not added', 'No card has this name.', '1 Lightning Blot'],
      ['invalid', 'Not added', 'This line is not a card entry.', '4 ???'],
      ['other', 'Check in deck', 'Check this line in the deck.', '1 Plains'],
    ];
    const issues = cases.map(([reason, , , text], i) => ({ reason, text, line: i + 1 }));
    // One line whose printing is missing and whose finish no other printing has.
    const both = ['printingFallback', 'finish'].map((reason) => ({
      reason,
      text: '1 Forest *E*',
      line: 14,
    }));
    t.fill('textarea', issues.map((i) => i.text).join('\n'));
    t.click('.import-modal .submit-btn');
    // Two entries of one line, as two cards of a .dek row: one sentence is enough.
    // A .dek line is XML: the reader is shown its count and name.
    const dek = {
      reason: 'unmatched',
      line: 15,
      text: '<Cards CatID="1" Quantity="4" Sideboard="false" Name="Urza&apos;s Saga" />',
    };
    t.http.expectOne(endpoint).flush({ ...answer, issues: [...issues, issues[0], ...both, dek] });
    t.get().flush(mixed);
    const summary = t.query('#import-result-summary');
    expect(summary.textContent).toContain('Imported Deck');
    expect(summary.textContent).toContain('4 cards added. 15 lines need a look.');
    expect(t.query('[data-line="15"] strong').textContent).toBe("4 Urza's Saga");
    expect(document.activeElement).toBe(t.query('.submit-btn'));
    expect(document.activeElement!.getAttribute('aria-describedby')).toBe(summary.id);
    cases.forEach(([, heading, why, text], i) => {
      const row = t.query('[data-line="' + (i + 1) + '"]');
      expect(row.closest('section')!.querySelector('h3')!.textContent).toBe(heading);
      expect(row.textContent).toContain('Line ' + (i + 1));
      expect(row.textContent).toContain(text);
      expect(row.textContent).toContain(why);
    });
    expect(t.el.querySelectorAll('[data-line="1"] div > div').length).toBe(1);
    const row = t.query('[data-line="14"]');
    expect(row.closest('section')!.querySelector('h3')!.textContent).toBe('Not added');
    expect(Array.from(row.querySelectorAll('div > div'), (d) => d.textContent)).toEqual([
      'That printing doesn’t exist, and no other comes in that finish.',
    ]);
    const starts = (part: string) =>
      new Set(
        Array.from(t.el.querySelectorAll('[data-line] > ' + part), (n) =>
          Math.round(n.getBoundingClientRect().left),
        ),
      );
    expect(starts('.line-number').size).toBe(1);
    expect(starts('div').size).toBe(1);
    expect(t.el.querySelectorAll('[data-line]').length).toBe(15);
    t.click('.import-modal .submit-btn');
    await t.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/deck/' + detail.id);
  });
  it('keeps a mixed .dek line under Not added and distinguishes its added and skipped cards', async () => {
    const t = await importing();
    const text = '<Cards Quantity="1" Name="Forest" /><Cards Quantity="1" Name="Island" />';
    t.fill('textarea', text);
    t.click('.import-modal .submit-btn');
    const issues = ['printingUnavailable', 'unmatched'].map((reason) => ({
      reason,
      line: 1,
      text,
    }));
    t.http.expectOne(endpoint).flush({ ...answer, issues });
    t.get().flush(mixed);
    const row = t.query('[data-line="1"]');
    expect(row.closest('section')!.querySelector('h3')!.textContent).toBe('Not added');
    expect(row.querySelector('strong')!.textContent).toBe('1 Forest, 1 Island');
    expect(Array.from(row.querySelectorAll('div > div'), (d) => d.textContent)).toEqual([
      'Printings didn’t load for some added cards.',
      'No card has this name.',
    ]);
  });
  const blue = {
    ...answer,
    deck: { ...answer.deck, name: 'Blue' },
    issues: [
      { reason: 'unmatched', line: 1, text: '1 Lightning Blot', suggestion: 'Lightning Blow' },
      { reason: 'unmatched', line: 2, text: '4 ???', suggestion: null },
    ],
  };
  const notice = 'Imported “Blue”. 2 lines need a look.';
  async function sent() {
    const t = await importing();
    t.fill('textarea', '1 Lightning Blot');
    t.click('.import-modal .submit-btn');
    return { ...t, req: t.http.expectOne(endpoint) };
  }
  const drop = (target: Element, ...names: string[]) => {
    const data = new DataTransfer();
    for (const name of names) data.items.add(new File(['4 Forest'], name));
    const over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data });
    const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data });
    target.dispatchEvent(over);
    target.dispatchEvent(event);
    return over.defaultPrevented && event.defaultPrevented;
  };
  it('keeps the review of an import closed before its answer, for the next opening', async () => {
    const t = await sent();
    t.click('.import-modal .modal-close-btn');
    t.req.flush(blue);
    t.get().flush(mixed);
    await t.fixture.whenStable();
    expect(await t.toast()).toContain(jasmine.objectContaining({ message: notice }));
    t.click('button.import-btn');
    expect(t.query('#import-result-summary').textContent).toContain('2 lines need a look.');
    expect(t.query('[data-line="1"]').textContent).toContain(
      'No card with this name. Did you mean Lightning Blow?',
    );
    expect(t.query('[data-line="2"] div > div').textContent).toBe('No card has this name.');
  });
  it('says the server was not reached when the device was offline and nothing was sent', async () => {
    spyOnProperty(navigator, 'onLine').and.returnValue(false);
    const t = await sent();
    t.req.error(new ProgressEvent('error'));
    t.draw();
    t.http.expectNone('/api/decks');
    expect(t.query('[role=alert] strong').textContent).toBe('Import failed');
    expect(t.query('[role=alert]').textContent).toContain(
      'Cannot reach the server. Check your connection.',
    );
  });
  it('puts focus on Open deck, described by the result, when a kept review is reopened', async () => {
    const t = await sent();
    t.click('.import-modal .modal-close-btn');
    t.req.flush(blue);
    t.get().flush(mixed);
    t.click('button.import-btn');
    await t.fixture.whenStable();
    expect(document.activeElement).toBe(t.query('.submit-btn'));
    expect(document.activeElement!.getAttribute('aria-describedby')).toBe('import-result-summary');
  });
  it('clears a kept review on signing out', async () => {
    const t = await sent();
    t.click('.import-modal .modal-close-btn');
    t.req.flush(blue);
    t.get().flush(mixed);
    TestBed.inject(Store).dispatch(AuthActions.logout());
    t.click('button.import-btn');
    expect(t.el.querySelector('#import-result-summary')).toBeNull();
    expect((t.query('textarea') as HTMLTextAreaElement).value).toBe('');
  });
  it('opens an empty form after a review is closed', async () => {
    const t = await sent();
    t.req.flush(blue);
    t.get().flush(mixed);
    t.click('.import-modal .modal-close-btn');
    t.click('button.import-btn');
    await t.fixture.whenStable();
    expect(t.el.querySelector('#import-result-summary')).toBeNull();
    expect((t.query('textarea') as HTMLTextAreaElement).value).toBe('');
  });
  it('names the lines that need a look when the answer comes after the page is left', async () => {
    const t = await sent();
    t.fixture.destroy();
    t.req.flush(blue);
    expect(await t.toast()).toContain(jasmine.objectContaining({ message: notice }));
  });
  for (const part of ['.modal-header', '.modal-actions', '.modal-body']) {
    it('takes a file dropped on ' + part, async () => {
      const t = await importing();
      expect(drop(t.query(part), 'a.txt')).toBeTrue();
      t.draw();
      expect(t.query('.file-row strong').textContent).toBe('a.txt');
    });
  }
  it('takes a file dropped on the backdrop and keeps the window', async () => {
    const t = await importing();
    expect(drop(t.el.querySelector('.modal-overlay')!, 'a.txt')).toBeTrue();
    t.draw();
    expect(t.query('.file-row strong').textContent).toBe('a.txt');
  });
  it('takes neither of two dropped files, and a later one replaces the chosen one', async () => {
    const t = await importing();
    drop(t.query('.modal-body'), 'a.txt', 'b.txt');
    t.draw();
    expect(t.query('[role=alert]').textContent).toContain('Drop one file at a time.');
    expect(t.el.querySelector('.remove-file')).toBeNull();
    drop(t.query('.modal-body'), 'a.txt');
    t.draw();
    drop(t.query('.modal-body'), 'b.txt');
    t.draw();
    expect(t.query('.file-row strong').textContent).toBe('b.txt');
    expect(t.query('[role=alert]')).toBeNull();
  });
  it('cancels the browser’s own drop over the review and takes nothing', async () => {
    const t = await sent();
    t.req.flush(blue);
    t.get().flush(mixed);
    expect(drop(t.query('.modal-body'), 'a.txt')).toBeTrue();
    expect(importer(t.fixture).importFile).toBeNull();
  });
  it('names the 50,000 character limit and sends nothing past it', async () => {
    const t = await importing();
    t.fill('textarea', 'a'.repeat(50_001));
    t.click('.import-modal .submit-btn');
    t.draw();
    t.http.expectNone(endpoint);
    expect(t.query('[role=alert]').textContent).toContain(
      'The list is over 50,000 characters. Split it and import each part.',
    );
    t.fill('textarea', 'a'.repeat(50_000));
    t.click('.import-modal .submit-btn');
    t.http.expectOne(endpoint);
  });
  it('never draws the XML of a .dek line, whole, joined or cut', async () => {
    const t = await sent();
    const card = (n: string) =>
      '<Cards CatID="1" Quantity="4" Sideboard="false" Name="' + n + '"/>';
    const issues = [
      { reason: 'unmatched', line: 1, text: card('Opt') + card('Negate') },
      { reason: 'invalid', line: 2, text: card('Opt') + '<Cards CatID="2" Quantity="1" Na' },
      { reason: 'invalid', line: 3, text: '<Cards CatID="1" Quantity="4" Sideboard="fal' },
      { reason: 'invalid', line: 4, text: '<?xml version="1.0"?><Deck><NetDeckID>0</NetDeckID>' },
    ];
    t.req.flush({ ...blue, issues });
    t.get().flush(mixed);
    const shown = issues.map((i) => t.query('[data-line="' + i.line + '"] strong').textContent);
    expect(shown).toEqual(['4 Opt, 4 Negate', '4 Opt', 'A .dek entry', 'A .dek entry']);
  });
  it('reveals an imported deck in All despite the search and folder', async () => {
    const t = await live(mixed, 'f');
    t.component.list.query.set('missing');
    t.draw();
    const window = importer(t.fixture);
    window.openImportModal();
    window.importText = '1 Forest';
    window.submitImport();
    const req = t.http.expectOne({ method: 'POST', url: '/api/decks/import' });
    expect(req.request.serializeBody()).toBe(JSON.stringify({ text: '1 Forest' }));
    const deck = { ...detail, id: 'i', name: 'Imported Deck', folderId: null, format: null };
    req.flush({ deck, cardsResolved: 1, cardsTotal: 1, unresolvedCards: [] });
    t.get().flush([deck, ...mixed]);
    window.closeImportModal();
    t.draw();
    expect(t.ids()).toBe('iabc');
    expect(t.el.querySelector<HTMLInputElement>('.si-input')!.value).toBe('');
  });
  it('shows only known issues for Oathbreaker and no verdict without a format', async () => {
    const t = await live([
      makeDeck({ id: 'a', format: 'oathbreaker', brokenRuleCount: 0 }),
      makeDeck({ id: 'b', format: 'oathbreaker', brokenRuleCount: 1 }),
      makeDeck({ id: 'c', brokenRuleCount: 0 }),
    ]);
    expect(t.el.querySelectorAll('.legal').length).toBe(0);
    expect(t.el.querySelector('.verdict')?.textContent?.trim()).toBe('1 to fix');
  });
  it('moves a renamed deck to the top of Last edited and clears an incomplete zero', async () => {
    const t = await live(mixed, '', 'edited');
    t.component.startRename(decks[0]);
    t.component.renameDraft = 'Changed';
    t.component.commitRename(decks[0]);
    const req = t.http.expectOne('/api/decks/b');
    expect(req.request.body).toEqual({ name: 'Changed' });
    req.flush({
      ...detail,
      name: 'Changed',
      legality: { issues: [], cards: [], isLegal: true, isComplete: false, unreadCopies: 1 },
    });
    t.draw();
    expect(t.ids()).toBe('bac');
    expect(t.el.querySelector('[data-deck-id=b] .verdict')).toBeNull();
  });
  it('duplicates the selected deck and reloads summaries', async () => {
    const t = await loaded();
    t.load();
    t.click('.menu-btn');
    t.click('[data-id=duplicate]');
    t.http
      .expectOne({ method: 'POST', url: '/api/decks/a/duplicate' })
      .flush({ name: 'Burn (Copy)', id: 'copy', folderId: null });
    expect(t.store.dispatch).toHaveBeenCalledOnceWith(DeckActions.loadDecks());
  });
  it('keeps the decks on screen while the list reloads after a write', async () => {
    const t = await loaded();
    t.load();
    t.store.setState({ deck: { ...INITIAL_STATE.deck, decks: mixed, loading: true } });
    t.draw();
    expect(t.ids()).toBe('acb');
    expect(t.el.querySelector('.loading-state')).toBeNull();
  });
  it('offers no search, folders or sort over a list that did not load', async () => {
    const t = await loaded();
    t.store.setState({ deck: { ...INITIAL_STATE.deck, listLoadFailed: true } });
    t.load();
    expect(t.el.querySelector('app-load-error')).not.toBeNull();
    expect(t.el.querySelector('.deck-tools')).toBeNull();
  });
  it('turns off saving a folder offline and says why', async () => {
    const t = await loaded();
    t.load();
    t.click('.folder-trigger');
    t.click('.new-folder');
    t.type('New', '#folder-name');
    TestBed.inject(ToastService).setStatus('You’re offline.');
    t.draw();
    const save = t.el.querySelector<HTMLButtonElement>('.folder-dialog .submit-btn')!;
    expect(save.disabled).toBeTrue();
    expect(save.title).toBe(NEEDS_CONNECTION);
  });
  it('creates a trimmed folder then moves with only a folder patch', async () => {
    const t = await loaded();
    t.http.expectOne('/api/decks/folders').flush([]);
    t.draw();
    t.click('.menu-btn');
    t.click('[data-id=folder]');
    t.click('.new-folder');
    t.type(' New ', '#folder-name');
    t.click('.folder-dialog .submit-btn');
    const add = t.http.expectOne({ method: 'POST', url: '/api/decks/folders' });
    expect(add.request.body).toEqual({ name: 'New' });
    add.flush({ id: 'new', name: 'New' });
    const move = t.http.expectOne({ method: 'PUT', url: '/api/decks/a' });
    expect(move.request.body).toEqual({ folderId: 'new' });
    move.flush({});
    t.draw();
    expect(t.el.querySelector('.folder-dialog')).toBeNull();
    expect(t.store.dispatch).toHaveBeenCalledWith(DeckActions.loadDecks());
  });
  it('orders, renames and removes the selected folder without deleting decks', async () => {
    const t = await loaded('edited', 'f');
    t.load();
    t.click('.folder-trigger');
    t.click('.folder-down');
    const order = t.http.expectOne({ method: 'PUT', url: '/api/decks/folders/order' });
    expect(order.request.body).toEqual({ folderIds: ['e', 'f'] });
    order.flush(null);
    t.draw();
    t.click('.folder-rename');
    t.type('Sunday', '#folder-name');
    t.click('.folder-dialog .submit-btn');
    const rename = t.http.expectOne({ method: 'PUT', url: '/api/decks/folders/f' });
    expect(rename.request.body).toEqual({ name: 'Sunday' });
    rename.flush({ id: 'f', name: 'Sunday' });
    t.draw();
    expect(t.el.querySelector('.folder-dialog')?.textContent).toContain('Sunday');
    t.click('.folder-delete');
    t.click('.folder-dialog .submit-btn');
    t.http.expectOne({ method: 'DELETE', url: '/api/decks/folders/f' }).flush(null);
    t.draw();
    expect(t.ids()).toBe('acb');
    expect(localStorage.getItem('deck-folder')).toBe('');
  });
});
