import { TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { ReactiveFormsModule } from '@angular/forms';
import { Router, provideRouter } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { CollectionListComponent } from './collection-list.component';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CollectionDto } from '../../models/card.models';
import { settleLayout } from '../../testing/layout-settle';
import { answerSave } from '../../testing/answer-save';

function makeCol(overrides: Partial<CollectionDto> = {}): CollectionDto {
  return {
    id: 'col-1',
    name: 'My Collection',
    description: null,
    coverUri: null,
    cardCount: 3,
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
    ...overrides,
  };
}

const INITIAL_STATE = {
  collection: {
    collections: [] as CollectionDto[],
    activeCollection: null,
    listLoading: false,
    listError: null as { status: number } | null,
    detailLoading: false,
    detailError: null,
  },
};

async function setup() {
  await TestBed.configureTestingModule({
    imports: [CollectionListComponent, ReactiveFormsModule],
    schemas: [NO_ERRORS_SCHEMA],
    // HttpClient: the cover picker a menu row opens loads printings through CardApiService.
    providers: [
      provideMockStore({ initialState: INITIAL_STATE }),
      provideHttpClient(),
      provideRouter([]),
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(CollectionListComponent);
  const component = fixture.componentInstance;
  const store = TestBed.inject(MockStore);
  spyOn(store, 'dispatch');
  spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
  fixture.detectChanges();
  (store.dispatch as jasmine.Spy).calls.reset();
  return { component, fixture, store };
}

// ── 3-dot menu ───────────────────────────────────────────────────────────────

describe('CollectionListComponent — 3-dot menu', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('toggleMenu opens menu for given id', async () => {
    const { component } = await setup();
    component.toggleMenu(new MouseEvent('click'), 'col-1');
    expect(component.menuColId).toBe('col-1');
  });

  it('toggleMenu closes menu when already open for same id', async () => {
    const { component } = await setup();
    component.menuColId = 'col-1';
    component.toggleMenu(new MouseEvent('click'), 'col-1');
    expect(component.menuColId).toBeNull();
  });

  it('toggleMenu switches to new id when a different menu is open', async () => {
    const { component } = await setup();
    component.menuColId = 'col-1';
    component.toggleMenu(new MouseEvent('click'), 'col-2');
    expect(component.menuColId).toBe('col-2');
  });

  it('closeMenu clears menuColId', async () => {
    const { component } = await setup();
    component.menuColId = 'col-1';
    component.closeMenu();
    expect(component.menuColId).toBeNull();
  });
});

// ── Inline rename ────────────────────────────────────────────────────────────

describe('CollectionListComponent — inline rename', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('startRename sets renamingColId and renameDraft, clears menu', async () => {
    const { component } = await setup();
    component.menuColId = 'col-1';
    const col = makeCol({ id: 'col-1', name: 'Deck Box' });
    component.startRename(col);
    expect(component.renamingColId).toBe('col-1');
    expect(component.renameDraft).toBe('Deck Box');
    expect(component.menuColId).toBeNull();
  });

  it('choosing Rename from the tile menu puts focus in the name field', async () => {
    const { fixture } = await setup();
    TestBed.inject(MockStore).setState({
      collection: { ...INITIAL_STATE.collection, collections: [makeCol({ name: 'Binder A' })] },
    });
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLButtonElement>('.menu-btn')!.click();
    fixture.detectChanges();
    const rename = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.tile-menu [role="menuitem"]'),
    ).find((item) => item.textContent?.includes('Rename'))!;
    rename.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(el.querySelector('.rename-input'));
  });

  it('commitRename dispatches updateCollectionMeta when name changed', async () => {
    const { component, store } = await setup();
    const col = makeCol({
      id: 'col-1',
      name: 'Old Name',
      description: 'desc',
      coverUri: 'cover.jpg',
    });
    component.renamingColId = 'col-1';
    component.renameDraft = 'New Name';
    component.commitRename(col);
    expect(store.dispatch).toHaveBeenCalledWith(
      jasmine.objectContaining(
        CollectionActions.updateCollectionMeta({
          id: 'col-1',
          name: 'New Name',
          description: 'desc',
          coverUri: 'cover.jpg',
        }),
      ),
    );
    answerSave(store.dispatch as jasmine.Spy);
    expect(component.renamingColId).toBeNull();
  });
});

// ── Focus after an inline rename (MtgEngine#331) ─────────────────────────────

describe('CollectionListComponent — focus after an inline rename', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** Two tiles, with Rename chosen on the first. The store applies a rename at once, as the reducer does. */
  async function renaming(reorder = false) {
    const { fixture, store } = await setup();
    const el: HTMLElement = fixture.nativeElement;
    let cols = [
      makeCol({ id: 'col-1', name: 'Old Name' }),
      makeCol({ id: 'col-2', name: 'Other' }),
    ];
    const show = (): void => {
      store.setState({ collection: { ...INITIAL_STATE.collection, collections: cols } });
      fixture.detectChanges();
    };
    show();
    (store.dispatch as jasmine.Spy).and.callFake(
      (action: { type: string; id: string; name: string }) => {
        if (action.type !== CollectionActions.updateCollectionMeta.type) return;
        const renamed = cols.map((c) => (c.id === action.id ? { ...c, name: action.name } : c));
        // A list sorted by name moves the renamed tile.
        cols = reorder ? [...renamed].sort((a, b) => a.name.localeCompare(b.name)) : renamed;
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

  it('Enter finds the same tile when the rename moved it in the list', async () => {
    const { el, type, press, menuButton } = await renaming(true);
    type('Zebra');
    press('Enter');
    const tiles = Array.from(el.querySelectorAll('.collection-card'));
    expect(tiles.at(-1)!.contains(menuButton('Zebra'))).toBeTrue();
    expect(document.activeElement).toBe(menuButton('Zebra'));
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
    component.commitRename(makeCol({ id: 'col-1', name: 'Old Name' }));
    answerSave(store.dispatch as jasmine.Spy);
    expect(el.querySelector('.rename-input')).toBeNull();
  });

  it('removes the rename field on the next change detection when focus is sent elsewhere', async () => {
    const { el, fixture, component, type, store } = await renaming();
    type('New Name');
    // Focus is on another control when the answer comes.
    el.querySelector<HTMLElement>('.rename-input')!.blur();
    el.querySelector<HTMLElement>('.create-btn')!.focus();
    component.commitRename(makeCol({ id: 'col-1', name: 'Old Name' }), false);
    answerSave(store.dispatch as jasmine.Spy);
    fixture.detectChanges();
    expect(el.querySelector('.rename-input')).toBeNull();
  });
});

// ── Cover picker ─────────────────────────────────────────────────────────────

describe('CollectionListComponent — cover picker', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('openCoverPicker sets coverPickerCol and clears menu', async () => {
    const { component } = await setup();
    const col = makeCol({ id: 'col-1' });
    component.menuColId = 'col-1';
    component.openCoverPicker(col);
    expect(component.coverPickerCol).toEqual(col);
    expect(component.menuColId).toBeNull();
  });

  it('closeCoverPicker clears coverPickerCol', async () => {
    const { component } = await setup();
    component.coverPickerCol = makeCol();
    component.closeCoverPicker();
    expect(component.coverPickerCol).toBeNull();
  });

  it('onCoverSelected dispatches updateCollectionMeta with new uri', async () => {
    const { component, store } = await setup();
    const col = makeCol({ id: 'col-2', name: 'Art Deck', description: 'notes', coverUri: null });
    component.coverPickerCol = col;
    component.onCoverSelected(col, 'new-cover.jpg');
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCollectionMeta({
        id: 'col-2',
        name: 'Art Deck',
        description: 'notes',
        coverUri: 'new-cover.jpg',
      }),
    );
    expect(component.coverPickerCol).toBeNull();
  });

  it('onCoverSelected with null uri removes cover', async () => {
    const { component, store } = await setup();
    const col = makeCol({ id: 'col-2', name: 'Art Deck', description: null, coverUri: 'old.jpg' });
    component.onCoverSelected(col, null);
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCollectionMeta({
        id: 'col-2',
        name: 'Art Deck',
        description: null,
        coverUri: null,
      }),
    );
  });
});

// ── Delete ───────────────────────────────────────────────────────────────────

describe('CollectionListComponent — delete', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** Opens the tile menu and clicks Delete, the way a user does. */
  async function clickDelete(name = 'Binder A', cardCount = 3) {
    const ctx = await setup();
    ctx.store.setState({
      collection: { ...INITIAL_STATE.collection, collections: [makeCol({ name, cardCount })] },
    });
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

  const deleteAction = CollectionActions.deleteCollection({ id: 'col-1', name: 'Binder A' });

  it('clicking Delete in the menu sends nothing until the user confirms', async () => {
    const { store, dialog } = await clickDelete();
    expect(store.dispatch).not.toHaveBeenCalledWith(deleteAction);
    expect(dialog()).not.toBeNull();
  });

  it('the confirmation names the collection, its card count, and how long Undo lasts', async () => {
    const { dialog } = await clickDelete('Binder A', 3);
    const text = dialog()!.textContent ?? '';
    expect(text).toContain('Binder A');
    expect(text).toContain('3 cards');
    expect(text).toContain('You can undo it for a few seconds afterwards.');
    expect(dialog()!.getAttribute('role')).toBe('alertdialog');
  });

  it('calls an empty collection empty instead of counting 0 cards', async () => {
    const { dialog } = await clickDelete('Empty', 0);
    expect(dialog()!.textContent).toContain('This empty collection will be deleted');
    expect(dialog()!.textContent).not.toContain('0 cards');
  });

  it('says "1 card" for a single card', async () => {
    const { dialog } = await clickDelete('Single', 1);
    expect(dialog()!.textContent).toContain('its 1 card will');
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
});

// ── Load failure ─────────────────────────────────────────────────────────────

describe('CollectionListComponent — load failure', () => {
  afterEach(() => TestBed.resetTestingModule());

  function show(ctx: Awaited<ReturnType<typeof setup>>, patch: object) {
    ctx.store.setState({ collection: { ...INITIAL_STATE.collection, ...patch } });
    ctx.fixture.detectChanges();
    return ctx.fixture.nativeElement as HTMLElement;
  }

  it('shows the load error, not the empty state, when the first load fails', async () => {
    const ctx = await setup();
    const el = show(ctx, { listError: { status: 0 } });
    const panel = el.querySelector('app-load-error');
    expect(panel).not.toBeNull();
    expect(panel!.querySelector('.empty-title')!.textContent!.trim()).toBe(
      "Your collections didn't load",
    );
    expect(panel!.querySelector('.empty-sub')!.textContent!.trim()).toBe(
      'Check your connection and try again. Your cards are safe.',
    );
    expect(el.textContent).not.toContain('No collections yet');
    expect(el.querySelector('.loading-state')).toBeNull();
  });

  it('says how long to wait after a 429', async () => {
    const ctx = await setup();
    const el = show(ctx, {
      listError: { status: 429, message: 'Too many requests. Try again in 37 seconds.' },
    });
    expect(el.querySelector('app-load-error .empty-sub')!.textContent!.trim()).toBe(
      'Too many requests. Try again in 37 seconds.',
    );
  });

  it('Try again reloads the collections', async () => {
    const ctx = await setup();
    const el = show(ctx, { listError: { status: 0 } });
    el.querySelector<HTMLButtonElement>('app-load-error button')!.click();
    expect(ctx.store.dispatch).toHaveBeenCalledWith(CollectionActions.loadCollections());
  });

  it('keeps the panel and marks it busy while the retry is in flight', async () => {
    const ctx = await setup();
    const el = show(ctx, { listError: { status: 0 }, listLoading: true });
    const button = el.querySelector<HTMLButtonElement>('app-load-error button')!;
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent!.trim()).toBe('Trying again…');
    expect(el.querySelector('.loading-state')).toBeNull();
  });

  it('keeps the grid on screen when a refresh fails with collections loaded', async () => {
    const ctx = await setup();
    const el = show(ctx, { listError: { status: 0 }, collections: [makeCol()] });
    expect(el.querySelector('.collection-grid')).not.toBeNull();
    expect(el.querySelector('app-load-error')).toBeNull();
  });

  it('still says there are no collections when the load succeeded empty', async () => {
    const ctx = await setup();
    const el = show(ctx, {});
    expect(el.textContent).toContain('No collections yet');
    expect(el.querySelector('app-load-error')).toBeNull();
  });
});

// ── Keyboard and screen reader (#91) ─────────────────────────────────────────

describe('CollectionListComponent — keyboard and screen reader', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function withTiles() {
    const ctx = await setup();
    ctx.store.setState({
      collection: {
        ...INITIAL_STATE.collection,
        collections: [
          makeCol({ id: 'col-1', name: 'Binder A' }),
          makeCol({ id: 'col-2', name: 'Binder B' }),
        ],
      },
    });
    ctx.fixture.detectChanges();
    const el: HTMLElement = ctx.fixture.nativeElement;
    return { ...ctx, el };
  }

  const key = (target: Element, k: string): void => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  };

  it('each tile opens through a real link to its collection, named by the collection', async () => {
    const { el } = await withTiles();
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.collection-card a.col-link'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/collection/col-1',
      '/collection/col-2',
    ]);
    expect(links.map((a) => a.textContent!.trim())).toEqual(['Binder A', 'Binder B']);
    expect(links[0].closest('h2')).not.toBeNull();
  });

  // While its delete is in flight the tile stays, but cannot be opened or deleted again
  // (MtgEngine#27); the other tiles are untouched.
  it('marks only the tile being deleted as pending, busy and unopenable', async () => {
    const { el, fixture, store } = await withTiles();
    store.setState({
      collection: {
        ...INITIAL_STATE.collection,
        collections: [
          makeCol({ id: 'col-1', name: 'Binder A' }),
          makeCol({ id: 'col-2', name: 'Binder B' }),
        ],
        deletingIds: ['col-2'],
      },
    });
    fixture.detectChanges();
    const tiles = Array.from(el.querySelectorAll<HTMLElement>('.collection-card'));
    expect(tiles.map((t) => t.classList.contains('is-pending'))).toEqual([false, true]);
    expect(tiles.map((t) => t.getAttribute('aria-busy'))).toEqual([null, 'true']);
    expect(tiles.map((t) => t.querySelector('.card-count')!.textContent!.trim())).toEqual([
      '3 cards',
      'Deleting…',
    ]);
    expect(tiles.map((t) => t.querySelector<HTMLButtonElement>('.menu-btn')!.disabled)).toEqual([
      false,
      true,
    ]);
    const links = tiles.map((t) => t.querySelector<HTMLAnchorElement>('a.col-link')!);
    expect(links.map((a) => a.getAttribute('aria-disabled'))).toEqual([null, 'true']);
    expect(links.map((a) => a.getAttribute('tabindex'))).toEqual([null, '-1']);
  });

  it('the 3-dot trigger is named for its collection and reports the menu it opens', async () => {
    const { el, fixture } = await withTiles();
    const trigger = el.querySelectorAll<HTMLButtonElement>('.menu-btn')[1];
    expect(trigger.getAttribute('aria-label')).toBe('Options for Binder B');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    trigger.click();
    fixture.detectChanges();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu.getAttribute('aria-label')).toBe('Options for Binder B');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe(menu.id);
    expect(
      Array.from(menu.querySelectorAll('[role="menuitem"]')).map((i) => i.textContent!.trim()),
    ).toEqual(['Rename', 'Set Cover Image', 'Merge Into…', 'Delete']);
    expect(document.activeElement!.textContent!.trim()).toBe('Rename');
  });

  it('each tile menu row opens its own action for that collection, and nothing else', async () => {
    const { component } = await withTiles();
    const col = makeCol({ id: 'col-2', name: 'Binder B' });
    const reset = () => {
      component.renamingColId = null;
      component.coverPickerCol = null;
      component.mergeSource = null;
      component.deleteTarget = null;
      component.menuColId = 'col-2';
    };
    const state = () => [
      component.menuColId,
      component.renamingColId,
      component.coverPickerCol?.id ?? null,
      component.mergeSource?.id ?? null,
      component.deleteTarget?.id ?? null,
    ];
    const after = (id: string) => {
      reset();
      component.onMenuPick(id, col);
      return state();
    };
    expect(after('rename')).toEqual([null, 'col-2', null, null, null]);
    expect(after('cover')).toEqual([null, null, 'col-2', null, null]);
    expect(after('merge')).toEqual([null, null, null, 'col-2', null]);
    expect(after('delete')).toEqual([null, null, null, null, 'col-2']);
    expect(after('nonsense')).toEqual(['col-2', null, null, null, null]);
  });

  it('each row of the open tile menu shows its icon, and clicked, starts its own action for that collection', async () => {
    const { el, fixture, component } = await withTiles();
    const trigger = el.querySelectorAll<HTMLButtonElement>('.menu-btn')[1];
    const open = () => {
      component.renamingColId = null;
      component.coverPickerCol = null;
      component.mergeSource = null;
      component.deleteTarget = null;
      component.menuColId = null;
      fixture.detectChanges();
      trigger.click();
      fixture.detectChanges();
      return Array.from(
        document.querySelectorAll<HTMLButtonElement>('.tile-menu [role="menuitem"]'),
      );
    };
    const state = () => [
      component.renamingColId,
      component.coverPickerCol?.id ?? null,
      component.mergeSource?.id ?? null,
      component.deleteTarget?.id ?? null,
    ];
    const rows = open();
    expect(
      rows.map((r) => [
        r.textContent!.trim(),
        ...Array.from(r.querySelector('i')!.classList).sort(),
      ]),
    ).toEqual([
      ['Rename', 'bi', 'bi-pencil'],
      ['Set Cover Image', 'bi', 'bi-image'],
      ['Merge Into…', 'bi', 'bi-box-arrow-in-right'],
      ['Delete', 'bi', 'bi-trash'],
    ]);
    const click = (i: number) => {
      open()[i].click();
      fixture.detectChanges();
      return state();
    };
    expect(click(0)).toEqual(['col-2', null, null, null]);
    expect(click(1)).toEqual([null, 'col-2', null, null]);
    expect(click(2)).toEqual([null, null, 'col-2', null]);
  });

  it("Escape in the menu closes it and puts focus back on that tile's trigger", async () => {
    const { el, fixture } = await withTiles();
    const trigger = el.querySelectorAll<HTMLButtonElement>('.menu-btn')[1];
    trigger.click();
    fixture.detectChanges();
    key(document.activeElement!, 'Escape');
    fixture.detectChanges();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('Tab out of the menu closes it from the trigger, so the browser moves on from there', async () => {
    const { el, fixture } = await withTiles();
    const trigger = el.querySelectorAll<HTMLButtonElement>('.menu-btn')[1];
    trigger.click();
    fixture.detectChanges();
    expect(document.querySelector('.tile-menu')).not.toBeNull();
    key(document.activeElement!, 'Tab');
    fixture.detectChanges();
    expect(document.querySelector('.tile-menu[role=menu]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('a merge flies the art of a cover saved as a full scan, not the scan', async () => {
    const { fixture, component } = await withTiles();
    const host = 'https://cards.scryfall.io/';
    // The tiles ask for their pictures: no request leaves the test.
    spyOnProperty(HTMLImageElement.prototype, 'src', 'set');
    TestBed.inject(MockStore).setState({
      collection: {
        ...INITIAL_STATE.collection,
        collections: [
          makeCol({ id: 'col-1', coverUri: host + 'normal/front/a/b/card.jpg' }),
          makeCol({ id: 'col-2' }),
        ],
      },
    });
    fixture.detectChanges();
    component.onMenuPick(
      'merge',
      makeCol({ id: 'col-1', coverUri: host + 'normal/front/a/b/card.jpg' }),
    );
    component.confirmMerge({ targetId: 'col-2', checked: false });
    const ghost = document.querySelector<HTMLElement>('.fly-card-ghost')!;
    try {
      expect(ghost.style.backgroundImage).toBe(`url("${host}art_crop/front/a/b/card.jpg")`);
    } finally {
      ghost?.remove();
    }
  });

  it('the create form is a labelled modal dialog that starts in Name, with labelled fields', async () => {
    const { fixture } = await setup();
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLButtonElement>('.list-header .create-btn')!.click();
    fixture.detectChanges();
    const dialog = el.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(
      el.querySelector('#' + dialog.getAttribute('aria-labelledby'))!.textContent!.trim(),
    ).toBe('New collection');
    const name = dialog.querySelector<HTMLInputElement>('input[formControlName="name"]')!;
    const desc = dialog.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(name.labels![0].textContent!.trim()).toBe('Name');
    expect(desc.labels![0].textContent).toContain('Description');
    expect(dialog.querySelector('.modal-close-btn')!.getAttribute('aria-label')).toBe('Close');
    expect(document.activeElement).toBe(name);
  });

  it('Escape closes the create dialog without creating anything', async () => {
    const { fixture, store } = await setup();
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLButtonElement>('.list-header .create-btn')!.click();
    fixture.detectChanges();
    key(el.querySelector('[role="dialog"] input')!, 'Escape');
    fixture.detectChanges();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  /** What the server refused was the old text: its sentence goes when the text changes. */
  function typeInto(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  for (const field of ['name', 'description'] as const)
    it(`drops the server's reason in New Collection when the ${field} changes`, async () => {
      const { fixture, store } = await setup();
      const el: HTMLElement = fixture.nativeElement;
      el.querySelector<HTMLButtonElement>('.list-header .create-btn')!.click();
      fixture.detectChanges();
      typeInto(el.querySelector<HTMLInputElement>('#create-collection-name')!, 'Taken');
      fixture.detectChanges();
      el.querySelector<HTMLButtonElement>('.submit-btn')!.click();
      answerSave(store.dispatch, 'That name is taken.');
      fixture.detectChanges();
      expect(el.querySelector('.save-error')?.textContent).toContain('That name is taken.');

      const id = field === 'name' ? '#create-collection-name' : '#create-collection-desc';
      typeInto(el.querySelector<HTMLInputElement>(id)!, 'Another');
      fixture.detectChanges();
      expect(el.querySelector('.save-error')).toBeNull();
    });

  it("drops the server's reason and the red edge when the refused new name changes", async () => {
    const { fixture, store } = await setup();
    const el: HTMLElement = fixture.nativeElement;
    TestBed.inject(MockStore).setState({
      collection: { ...INITIAL_STATE.collection, collections: [makeCol({ name: 'Binder A' })] },
    });
    fixture.detectChanges();
    fixture.componentInstance.startRename(makeCol({ name: 'Binder A' }));
    const input = () => el.querySelector<HTMLInputElement>('.rename-input')!;
    typeInto(input(), 'Taken');
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    answerSave(store.dispatch, 'That name is taken.');
    fixture.detectChanges();
    expect(input().getAttribute('aria-invalid')).toBe('true');

    typeInto(input(), 'Free');
    fixture.detectChanges();
    expect(input().getAttribute('aria-invalid')).toBeNull();
    expect(el.querySelector('.save-error')).toBeNull();
  });
});

// ── A long name is whole (MtgEngine#1099, as on Decks) ───────────────────────

describe('CollectionListComponent — a wrapping tile name', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function withNames(names: string[]) {
    const ctx = await setup();
    ctx.store.setState({
      collection: {
        ...INITIAL_STATE.collection,
        collections: names.map((name, i) => makeCol({ id: `col-${i}`, name })),
      },
    });
    ctx.fixture.detectChanges();
    await settleLayout();
    ctx.fixture.detectChanges();
    return { ...ctx, el: ctx.fixture.nativeElement as HTMLElement };
  }

  it('shows the entire 120-character name inside the tile without an extra press', async () => {
    const { el } = await withNames(['A'.repeat(120)]);
    const name = el.querySelector<HTMLElement>('.col-name')!;
    expect(name.clientHeight).toBeGreaterThan(3 * parseFloat(getComputedStyle(name).lineHeight));
    expect(name.scrollHeight).toBe(name.clientHeight);
    expect(name.scrollWidth).toBe(name.clientWidth);
    expect(el.querySelector('.name-toggle')).toBeNull();
    const card = el.querySelector('.collection-card')!;
    expect(card.scrollWidth).toBe(card.clientWidth);
  });

  it('keeps a short name on one line', async () => {
    const { el } = await withNames(['Mono Red']);
    const name = el.querySelector<HTMLElement>('.col-name')!;
    expect(name.getBoundingClientRect().height).toBeLessThan(30);
  });
});
