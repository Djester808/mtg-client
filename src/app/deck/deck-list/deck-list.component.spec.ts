import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ChangeDetectorRef, NO_ERRORS_SCHEMA } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { Router, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { DeckListComponent } from './deck-list.component';
import { DeckActions } from '../../store/deck/deck.actions';
import { DeckApiService, DeckDto, ImportDeckResult } from '../../services/deck-api.service';
import { NEVER, of, throwError } from 'rxjs';
import { settleLayout } from '../../testing/layout-settle';
import { ToastService } from '../../services/toast.service';
import { NEEDS_CONNECTION } from '../../shared/needs-connection.directive';
import { checkedAt, pressKey, radioGroup, radioStates, radios } from '../../testing/radio-group';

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
      DeckActions.updateDeckMeta({ id: 'deck-1', name: 'New Name' }),
    );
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
      DeckActions.updateDeckMeta({ id: 'deck-1', name: 'New Name' }),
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
    const { el, component, type } = await renaming();
    type('New Name');
    component.commitRename(makeDeck({ id: 'deck-1', name: 'Old Name' }));
    expect(el.querySelector('.rename-input')).toBeNull();
  });

  it('removes the rename field on the next change detection when focus is sent elsewhere', async () => {
    const { el, fixture, component, type } = await renaming();
    type('New Name');
    component.commitRename(makeDeck({ id: 'deck-1', name: 'Old Name' }), false);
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
      DeckActions.createDeck({ name: 'Aggro', coverUri: null, format: null }),
    );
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

  it('a failed import moves focus to the way back, and Back returns it to the list field', async () => {
    const { el, fixture, component } = await withDecks();
    spyOn(TestBed.inject(DeckApiService), 'importDeck').and.returnValue(
      throwError(() => new Error('boom')),
    );
    component.openImportModal();
    fixture.detectChanges();
    component.importText = '1 Llanowar Elves';
    component.submitImport();

    const alert = el.querySelector<HTMLElement>('.import-modal [role="alert"]')!;
    expect(alert.querySelector('.import-result-title')!.textContent!.trim()).toBe('Import failed');
    // A failure with nothing to say for itself still says something.
    expect(alert.querySelector('.import-result-sub')!.textContent!.trim()).toBe('Import failed.');
    expect(document.activeElement!.textContent!.trim()).toBe('← Back');
    // The alert reads the error out; Back must not read it a second time.
    expect(document.activeElement!.hasAttribute('aria-describedby')).toBeFalse();

    (document.activeElement as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.importState).toBe('idle');
    expect(document.activeElement).toBe(el.querySelector('.import-textarea'));
  });

  it('a finished import announces the deck and puts focus on Open Deck', async () => {
    const { el, fixture, component, store } = await withDecks();
    spyOn(TestBed.inject(DeckApiService), 'importDeck').and.returnValue(
      of({
        deck: { ...makeDeck({ id: 'deck-9', name: 'Imported' }), tags: [], notes: null, cards: [] },
        cardsResolved: 1,
        cardsTotal: 1,
        unresolvedCards: [],
      } as unknown as ImportDeckResult),
    );
    component.openImportModal();
    fixture.detectChanges();
    component.importText = '1 Llanowar Elves';
    component.submitImport();

    expect(el.querySelector('.import-modal [role="status"]')!.textContent).toContain('Imported');
    // The new deck joins the list behind the dialog.
    expect(store.dispatch).toHaveBeenCalledWith(DeckActions.loadDecks());
    const focused = document.activeElement as HTMLElement;
    expect(focused.textContent).toContain('Open Deck');
    // A status region that arrives with its text is not read by every screen reader, so the
    // focused button carries the outcome as its description too.
    const summary = el.querySelector('#' + focused.getAttribute('aria-describedby'))!;
    expect(summary.textContent).toContain('1 of 1 cards imported');
  });

  it('the import source tabs are a tab list that arrow keys move through', async () => {
    const { el, fixture, component } = await withDecks();
    component.openImportModal();
    fixture.detectChanges();
    const tabs = Array.from(el.querySelectorAll<HTMLElement>('.import-modal [role="tab"]'));
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    tabs[0].focus();
    key(tabs[0], 'ArrowRight');
    fixture.detectChanges();
    expect(component.importTab).toBe('url');
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs.map((t) => t.getAttribute('tabindex'))).toEqual(['-1', '0']);
    expect(el.querySelector('[role="tabpanel"]')!.getAttribute('aria-labelledby')).toBe(tabs[1].id);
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

// ── A name that is cut (MtgEngine#318) ───────────────────────────────────────

describe('DeckListComponent — a clamped tile name', () => {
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

  it('wraps a 120-character name instead of running it off the tile, and shows all of it when asked', async () => {
    const { el, fixture } = await withNames(['A'.repeat(120)]);
    const name = el.querySelector<HTMLElement>('.deck-name')!;
    expect(name.scrollWidth).toBe(name.clientWidth);
    expect(name.scrollHeight).toBeGreaterThan(name.clientHeight);
    el.querySelector<HTMLButtonElement>('.name-toggle')!.click();
    fixture.detectChanges();
    expect(name.scrollHeight).toBe(name.clientHeight);
  });

  it('adds no button to a short name', async () => {
    const { el } = await withNames(['Elves']);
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

  it('says the decks did not load, never "No decks yet", when the list never arrived', async () => {
    const { el } = await failed();

    expect(el.textContent).toContain("Your decks didn't load");
    expect(el.textContent).not.toContain('No decks yet');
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

// ── The Format choice is a radio group (MtgEngine#648) ──────────────────────

describe('DeckListComponent — Format radio group', () => {
  afterEach(() => TestBed.resetTestingModule());

  /**
   * Opens a dialog, finds its Format group the way a screen reader does, checks None is the
   * one Tab stop, then chooses with the arrows: Right checks Commander, Right again wraps back
   * to None, Left wraps to Commander. Returns the fixture with Commander checked.
   */
  async function chooseCommanderByKeyboard(open: (c: DeckListComponent) => void, name: string) {
    const ctx = await setup();
    const el = ctx.fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    open(ctx.component);
    // The header button that opens it marks the OnPush view; calling the method does not.
    ctx.fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    ctx.fixture.detectChanges();
    const group = (): HTMLElement => radioGroup(el, name);
    expect(radios(group()).map((r) => r.textContent!.trim())).toEqual(['None', 'Commander']);
    expect(radioStates(group())).toEqual(checkedAt(0, 2));
    radios(group())[0].focus();
    for (const [key, at] of [
      ['ArrowRight', 1],
      ['ArrowRight', 0],
      ['ArrowLeft', 1],
    ] as const) {
      pressKey(key);
      ctx.fixture.detectChanges();
      expect(document.activeElement).withContext(key).toBe(radios(group())[at]);
      expect(radioStates(group())).withContext(key).toEqual(checkedAt(at, 2));
    }
    return { ...ctx, el };
  }

  it('New Deck: the arrows choose the format the deck is created with', async () => {
    const { component, fixture, store, el } = await chooseCommanderByKeyboard(
      (c) => c.openCreateForm(),
      'Format',
    );
    try {
      component.createForm.patchValue({ name: 'Atraxa' });
      component.submitCreate();
      expect(store.dispatch).toHaveBeenCalledOnceWith(
        DeckActions.createDeck({ name: 'Atraxa', coverUri: null, format: 'commander' }),
      );
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('Import Deck: the arrows choose the format the import sends', async () => {
    const { component, fixture, el } = await chooseCommanderByKeyboard(
      (c) => c.openImportModal(),
      'Format (optional — auto-detected)',
    );
    try {
      const api = TestBed.inject(DeckApiService);
      const importDeck = spyOn(api, 'importDeck').and.returnValue(NEVER);
      component.importText = '1 Sol Ring';
      component.submitImport();
      expect(importDeck.calls.mostRecent().args[0].format).toBe('commander');
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('Set Format: the arrows choose the format Save writes', async () => {
    const deck = makeDeck({ id: 'deck-9', format: null });
    const { component, fixture, store, el } = await chooseCommanderByKeyboard(
      (c) => c.openFormatModal(deck),
      'Format',
    );
    try {
      component.submitFormat();
      expect(store.dispatch).toHaveBeenCalledOnceWith(
        DeckActions.updateDeckMeta({ id: 'deck-9', format: 'commander' }),
      );
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('Set Format opens on the deck format: Commander is checked and the one Tab stop', async () => {
    const { component, fixture } = await setup();
    component.openFormatModal(makeDeck({ format: 'commander' }));
    fixture.detectChanges();
    expect(radioStates(radioGroup(fixture.nativeElement, 'Format'))).toEqual(checkedAt(1, 2));
  });

  it('Set Format on a format it does not offer checks none and keeps None a Tab stop', async () => {
    const { component, fixture } = await setup();
    component.openFormatModal(makeDeck({ format: 'modern' }));
    fixture.detectChanges();
    expect(radioStates(radioGroup(fixture.nativeElement, 'Format'))).toEqual([
      { checked: 'false', tabStop: true },
      { checked: 'false', tabStop: false },
    ]);
  });

  // #234 review: the three copies checked None on any falsy format; one stored as '' still does.
  it('Set Format on an empty format checks None, as before the pickers became one', async () => {
    const { component, fixture } = await setup();
    component.openFormatModal(makeDeck({ format: '' }));
    fixture.detectChanges();
    expect(radioStates(radioGroup(fixture.nativeElement, 'Format'))).toEqual(checkedAt(0, 2));
  });

  it('Import Deck: the format is out of reach while the import runs', async () => {
    const { component, fixture } = await setup();
    component.openImportModal();
    component.importState = 'loading';
    fixture.detectChanges();
    const group = radioGroup(fixture.nativeElement, 'Format (optional — auto-detected)');
    expect(radios(group).map((r) => (r as HTMLButtonElement).disabled)).toEqual([true, true]);
  });
});

describe('Deck list organisation', () => {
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
      ...makeDeck({ id: 'c', name: 'Elves', updatedAt: '2025-01-01' }),
      folderId: 'f',
      priceUsd: 0,
      brokenRuleCount: 0,
    },
  ];
  const folders = [
    { id: 'f', name: 'Friday' },
    { id: 'e', name: 'Empty' },
  ];
  beforeEach(() => {
    localStorage.removeItem('deck-sort');
    localStorage.removeItem('deck-folder');
  });
  afterEach(() => {
    localStorage.removeItem('deck-sort');
    localStorage.removeItem('deck-folder');
    TestBed.resetTestingModule();
  });
  async function loaded(sort = 'edited', folder = '') {
    localStorage.setItem('deck-sort', sort);
    localStorage.setItem('deck-folder', folder);
    const ctx = await setup();
    const http = TestBed.inject(HttpTestingController);
    ctx.store.setState({ deck: { ...INITIAL_STATE.deck, decks } });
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
    ['manual', '', '', 'bac'],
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
      expect(t.el.querySelectorAll('.drag-handle').length).toBe(
        sort === 'manual' && !q ? expected.length : 0,
      );
    });
  it('distinguishes zero prices, partial prices and unchecked decks', async () => {
    const { el } = await loaded();
    const card = (id: string) => el.querySelector('[data-deck-id="' + id + '"]')!;
    expect(card('b').querySelector('.deck-price')?.textContent?.trim()).toBe('$5.00+');
    expect(card('b').querySelector('.deck-price')?.getAttribute('title')).toContain(
      '2 cards without a price',
    );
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
      DeckActions.loadDecksSuccess({ decks: [decks[2], decks[1], decks[0]] }),
    );
    expect(t.el.querySelector('[role=status]')?.textContent).toContain(
      'Zombies moved to position 2 of 2',
    );
  });
  it('reloads once on an order conflict and never publishes the stale order', async () => {
    const t = await loaded('manual');
    t.load();
    t.click('[data-deck-id=a] .menu-btn');
    t.click('[data-id=up]');
    const req = t.http.expectOne('/api/decks/order');
    expect(req.request.body).toEqual({
      deckIds: ['a', 'b', 'c'],
      seen: ['b', 'a', 'c'],
      folderId: null,
    });
    req.flush(null, { status: 409, statusText: 'Conflict' });
    t.draw();
    expect(t.store.dispatch).toHaveBeenCalledOnceWith(DeckActions.loadDecks());
    expect(t.el.querySelector('[role=status]')?.textContent?.trim()).toBe('The decks changed.');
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
    t.store.setState({ deck: { ...INITIAL_STATE.deck, decks, loading: true } });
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
