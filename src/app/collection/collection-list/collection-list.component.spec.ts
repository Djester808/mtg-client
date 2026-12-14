import { TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { CollectionListComponent } from './collection-list.component';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CollectionDto } from '../../models/card.models';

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
    providers: [
      provideMockStore({ initialState: INITIAL_STATE }),
      { provide: Router, useValue: { navigate: jasmine.createSpy() } },
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(CollectionListComponent);
  const component = fixture.componentInstance;
  const store = TestBed.inject(MockStore);
  spyOn(store, 'dispatch');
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
    component.startRename(new MouseEvent('click'), col);
    expect(component.renamingColId).toBe('col-1');
    expect(component.renameDraft).toBe('Deck Box');
    expect(component.menuColId).toBeNull();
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
      CollectionActions.updateCollectionMeta({
        id: 'col-1',
        name: 'New Name',
        description: 'desc',
        coverUri: 'cover.jpg',
      }),
    );
    expect(component.renamingColId).toBeNull();
  });

  it('commitRename does not dispatch when name is unchanged', async () => {
    const { component, store } = await setup();
    const col = makeCol({ id: 'col-1', name: 'Same Name' });
    component.renamingColId = 'col-1';
    component.renameDraft = 'Same Name';
    component.commitRename(col);
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(component.renamingColId).toBeNull();
  });

  it('commitRename does not dispatch when renameDraft is blank', async () => {
    const { component, store } = await setup();
    const col = makeCol({ id: 'col-1', name: 'Something' });
    component.renamingColId = 'col-1';
    component.renameDraft = '   ';
    component.commitRename(col);
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('cancelRename clears renamingColId', async () => {
    const { component } = await setup();
    component.renamingColId = 'col-1';
    component.cancelRename();
    expect(component.renamingColId).toBeNull();
  });
});

// ── Cover picker ─────────────────────────────────────────────────────────────

describe('CollectionListComponent — cover picker', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('openCoverPicker sets coverPickerCol and clears menu', async () => {
    const { component } = await setup();
    const col = makeCol({ id: 'col-1' });
    component.menuColId = 'col-1';
    component.openCoverPicker(new MouseEvent('click'), col);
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

// ── Delete / create ──────────────────────────────────────────────────────────

describe('CollectionListComponent — delete and create', () => {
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
    el.querySelector<HTMLButtonElement>('.menu-item-danger')!.click();
    ctx.fixture.detectChanges();
    // The dialog re-parents itself to <body>.
    const dialog = () => document.querySelector<HTMLElement>('app-confirm-dialog [role]');
    return { ...ctx, el, dialog };
  }

  const deleteAction = CollectionActions.deleteCollection({ id: 'col-1' });

  it('clicking Delete in the menu sends nothing until the user confirms', async () => {
    const { store, dialog } = await clickDelete();
    expect(store.dispatch).not.toHaveBeenCalledWith(deleteAction);
    expect(dialog()).not.toBeNull();
  });

  it('the confirmation names the collection, its card count, and that it cannot be undone', async () => {
    const { dialog } = await clickDelete('Binder A', 3);
    const text = dialog()!.textContent ?? '';
    expect(text).toContain('Binder A');
    expect(text).toContain('3 cards');
    expect(text).toContain('cannot be undone');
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

  it('submitCreate dispatches createCollection with trimmed name', async () => {
    const { component, store } = await setup();
    component.createForm.setValue({ name: '  My Deck  ', description: 'notes' });
    component.submitCreate();
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.createCollection({
        request: { name: 'My Deck', description: 'notes' },
      }),
    );
    expect(component.showCreateForm).toBeFalse();
  });

  it('submitCreate does not dispatch when form is invalid', async () => {
    const { component, store } = await setup();
    component.createForm.setValue({ name: '', description: '' });
    component.submitCreate();
    expect(store.dispatch).not.toHaveBeenCalled();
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
