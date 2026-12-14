import { TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { Router, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { DeckListComponent } from './deck-list.component';
import { DeckActions } from '../../store/deck/deck.actions';
import { DeckDto } from '../../services/deck-api.service';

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
    component.startRename(new MouseEvent('click'), deck);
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
    component.renameDraft = 'Same';
    component.commitRename(deck);
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('commitRename does not dispatch when renameDraft is blank', async () => {
    const { component, store } = await setup();
    const deck = makeDeck({ id: 'deck-1', name: 'Something' });
    component.renameDraft = '   ';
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

// ── Cover picker ─────────────────────────────────────────────────────────────

describe('DeckListComponent — cover picker', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('openCoverPicker sets coverPickerDeck and clears menu', async () => {
    const { component } = await setup();
    const deck = makeDeck({ id: 'deck-1' });
    component.menuDeckId = 'deck-1';
    component.openCoverPicker(new MouseEvent('click'), deck);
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
    el.querySelector<HTMLButtonElement>('.menu-item-danger')!.click();
    ctx.fixture.detectChanges();
    // The dialog re-parents itself to <body>.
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

  // The second click of the confirming double-click, or a late tap, must not open a deck
  // that is on its way out.
  it('does not open a deck whose delete is in flight, but opens the others', async () => {
    const { component } = await withPending();
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    component.openDeck('deck-2');
    expect(navigate).not.toHaveBeenCalled();
    component.openDeck('deck-1');
    expect(navigate).toHaveBeenCalledOnceWith(['/deck', 'deck-1']);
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
