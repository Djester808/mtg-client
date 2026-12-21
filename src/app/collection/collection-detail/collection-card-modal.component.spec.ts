import { Component, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { Subject, of, throwError } from 'rxjs';
import { CollectionApiService } from '../../services/collection-api.service';
import { PrintingsService } from '../../services/printings.service';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CollectionCardDto, CollectionDetailDto, PrintingDto } from '../../models/card.models';
import { CollectionCardModalComponent } from './collection-card-modal.component';
import { FinishPipe } from '../../pipes/finish.pipe';

/**
 * Stands in for the shared card modal, which needs a Router and the card API. It keeps
 * the projection slots, so the buttons this component projects render, and it holds the
 * inputs this component binds, so a spec can read what the modal was told to show.
 */
@Component({
  selector: 'app-card-modal',
  standalone: true,
  template: `<ng-content select="[title-action]"></ng-content
    ><ng-content select="[extra-top]"></ng-content><ng-content select="[extra]"></ng-content
    ><ng-content select="[info-tab]"></ng-content>`,
})
class CardModalStubComponent {
  @Input() card: unknown;
  @Input() printings: PrintingDto[] = [];
  @Input() viewedScryfallId: string | null = null;
  @Output() viewedScryfallIdChange = new EventEmitter<string | null>();
  @Input() flipped = false;
  @Output() flippedChange = new EventEmitter<boolean>();
  @Input() primaryScryfallId: string | null = null;
  @Input() alsoOwnedIds: string[] = [];
  @Input() countBadge: number | null = null;
  @Input() foilCountBadge: number | null = null;
  @Input() infoTabLabel: string | null = null;
  @Input() ownedEntry: CollectionCardDto | null = null;
  @Output() closed = new EventEmitter<void>();
}

@Component({ selector: 'app-copy-language-picker', standalone: true, template: '' })
class LanguagePickerStubComponent {
  @Input() value = 'en';
  @Output() valueChange = new EventEmitter<string>();
  @Input() normalCount = 0;
  @Input() foilCount = 0;
  @Input() etchedCount = 0;
}

@Component({ selector: 'app-collection-metadata', standalone: true, template: '' })
class MetadataStubComponent {
  @Input() canFile = false;
  @Input() collectionId = '';
  @Input() rowId = '';
  @Input() quantities: unknown;
  @Output() languageChanged = new EventEmitter<string>();
  @Output() saved = new EventEmitter<void>();
  @Output() locationRemoved = new EventEmitter<string>();
}

/** The page's place in the tree: a default-checked parent with the modal as a child. */
@Component({
  standalone: true,
  imports: [CollectionCardModalComponent],
  template: `<app-collection-card-modal [groupedTotals]="noGroups" />`,
})
class ModalHostComponent {
  @ViewChild(CollectionCardModalComponent, { static: true }) modal!: CollectionCardModalComponent;
  readonly noGroups = () => null;
}

const printing = (scryfallId: string) => ({ scryfallId }) as PrintingDto;

function makeCollectionCard(overrides: Partial<CollectionCardDto> = {}): CollectionCardDto {
  return {
    id: 'card-1',
    oracleId: 'oracle-1',
    scryfallId: 'scry-1',
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '',
    cardDetails: null,
    ...overrides,
  };
}

function makeCollection(cards: CollectionCardDto[] = []): CollectionDetailDto {
  return {
    id: 'col-1',
    name: 'Test',
    description: null,
    coverUri: null,
    createdAt: '',
    updatedAt: '',
    cards,
  };
}

/** A server-paged collection: the API filtered and sorted it, the client only shows it. */
function pagedCollection(cards: CollectionCardDto[] = []): CollectionDetailDto {
  return {
    ...makeCollection(cards),
    pageData: {
      page: 1,
      pageSize: 100,
      total: cards.length,
      totalRows: cards.length,
      valuation: { value: 0, priced: 0, copies: 0 },
      insights: [],
      setOptions: [],
      queryError: null,
    },
  };
}

const INITIAL_STATE = {
  collection: {
    collections: [],
    activeCollection: makeCollection() as CollectionDetailDto | null,
    listLoading: false,
    listError: null,
    detailLoading: false,
    detailError: null,
  },
};

describe('CollectionCardModalComponent', () => {
  let modal: CollectionCardModalComponent;
  let store: MockStore;
  let collectionApi: { lookupRows: jasmine.Spy };
  let printings: jasmine.SpyObj<PrintingsService>;

  /** Puts a collection in the store, the way the page receives it. */
  const show = (col: CollectionDetailDto | null) =>
    store.setState({ collection: { ...INITIAL_STATE.collection, activeCollection: col } });

  beforeEach(async () => {
    printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get']);
    printings.cached.and.returnValue(null);
    printings.get.and.returnValue(of([]));
    collectionApi = { lookupRows: jasmine.createSpy('lookupRows').and.returnValue(of([])) };

    TestBed.configureTestingModule({
      providers: [
        provideMockStore({ initialState: INITIAL_STATE }),
        { provide: CollectionApiService, useValue: collectionApi },
        { provide: PrintingsService, useValue: printings },
      ],
    });
    TestBed.overrideComponent(CollectionCardModalComponent, {
      set: {
        imports: [
          CommonModule,
          CardModalStubComponent,
          LanguagePickerStubComponent,
          MetadataStubComponent,
          FinishPipe,
        ],
      },
    });
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
  });

  afterEach(() => TestBed.resetTestingModule());

  /** Created without a render, so no template call can stand in for the code under test. */
  function create(): void {
    modal = TestBed.createComponent(CollectionCardModalComponent).componentInstance;
    modal.groupedTotals = () => null;
  }

  /**
   * Rendered inside a host, the way the page holds it, then only re-checked by
   * `fixture.detectChanges()`. The modal is OnPush, so a change it does not mark for check
   * never reaches the screen.
   */
  function render(): {
    fixture: ComponentFixture<ModalHostComponent>;
    shown: () => CardModalStubComponent | null;
  } {
    const fixture = TestBed.createComponent(ModalHostComponent);
    fixture.detectChanges();
    modal = fixture.componentInstance.modal;
    return {
      fixture,
      shown: () =>
        fixture.debugElement.query(By.directive(CardModalStubComponent))?.componentInstance ?? null,
    };
  }

  // ---- opening and closing ---------------------------------------

  describe('opening a card', () => {
    beforeEach(() => create());

    it('opens on the card’s own printing and language, front face up, without a fetch', () => {
      printings.cached.and.returnValue([printing('scry-newest')]);
      modal.modalFlipped = true;
      const card = makeCollectionCard({ scryfallId: 'scry-7', language: 'ja' });

      modal.open(card);

      expect(modal.selectedCard).toBe(card);
      expect(modal.modalViewScryfallId).toBe('scry-7');
      expect(modal.modalLanguage).toBe('ja');
      expect(modal.modalFlipped).toBeFalse();
      expect(printings.get).not.toHaveBeenCalled();
    });

    it('a card with no language opens in English', () => {
      modal.open(makeCollectionCard({ language: undefined }));
      expect(modal.modalLanguage).toBe('en');
    });

    it('a card with no printing opens on the newest cached printing', () => {
      printings.cached.and.returnValue([printing('scry-newest'), printing('scry-older')]);

      modal.open(makeCollectionCard({ scryfallId: null }));

      expect(modal.modalViewScryfallId).toBe('scry-newest');
      expect(printings.get).not.toHaveBeenCalled();
    });

    it('a card with no printing and an empty cached list stays unpicked', () => {
      printings.cached.and.returnValue([]);

      modal.open(makeCollectionCard({ scryfallId: null }));

      expect(modal.modalViewScryfallId).toBeNull();
      expect(printings.get).not.toHaveBeenCalled();
    });

    it('uncached printings are fetched and do not replace the card’s own printing', () => {
      printings.get.and.returnValue(of([printing('scry-newest')]));

      modal.open(makeCollectionCard({ oracleId: 'oracle-9', scryfallId: 'scry-7' }));

      expect(printings.get).toHaveBeenCalledOnceWith('oracle-9');
      expect(modal.modalViewScryfallId).toBe('scry-7');
    });

    it('no printings landing leaves the printing unpicked', () => {
      modal.open(makeCollectionCard({ scryfallId: null }));
      expect(modal.modalViewScryfallId).toBeNull();
    });

    it('printings landing after another card opened leave that card alone', () => {
      const late = new Subject<PrintingDto[]>();
      printings.get.and.returnValue(late);
      modal.open(makeCollectionCard({ oracleId: 'oracle-a', scryfallId: null }));
      printings.cached.and.returnValue([]);
      modal.open(makeCollectionCard({ oracleId: 'oracle-b', scryfallId: null }));

      late.next([printing('scry-a')]);

      expect(modal.modalViewScryfallId).toBeNull();
    });

    it('printings landing after the modal closed neither throw nor pick a printing', fakeAsync(() => {
      const late = new Subject<PrintingDto[]>();
      printings.get.and.returnValue(late);
      modal.open(makeCollectionCard({ oracleId: 'oracle-a', scryfallId: null }));
      modal.close();

      late.next([printing('scry-a')]);
      flush();

      expect(modal.selectedCard).toBeNull();
      expect(modal.modalViewScryfallId).toBeNull();
    }));

    it('lists the open card’s cached printings, and none with no card open', () => {
      const list = [printing('scry-1'), printing('scry-2')];
      printings.cached.and.callFake((oracleId: string) => (oracleId === 'oracle-1' ? list : null));
      expect(modal.modalPrintings).toEqual([]);

      modal.open(makeCollectionCard());
      expect(modal.modalPrintings).toBe(list);

      modal.open(makeCollectionCard({ oracleId: 'oracle-2' }));
      expect(modal.modalPrintings).toEqual([]);
    });
  });

  describe('on screen', () => {
    it('shows the modal on open and removes it when the modal closes', () => {
      const { fixture, shown } = render();
      expect(shown()).toBeNull();

      modal.open(makeCollectionCard());
      fixture.detectChanges();
      expect(shown()).not.toBeNull();

      shown()!.closed.emit();
      fixture.detectChanges();
      expect(shown()).toBeNull();
      expect(modal.selectedCard).toBeNull();
    });

    it('a close from the page, with no modal event, also removes it', () => {
      const { fixture, shown } = render();
      modal.open(makeCollectionCard());
      fixture.detectChanges();

      modal.close();
      fixture.detectChanges();

      expect(shown()).toBeNull();
    });

    it('swaps the printing hint for the add buttons once the printings land', () => {
      const late = new Subject<PrintingDto[]>();
      printings.get.and.returnValue(late);
      const { fixture } = render();
      modal.open(makeCollectionCard({ scryfallId: null }));
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.textContent).toContain('Select a printing below');
      expect(el.querySelectorAll('.modal-extra-wrap--top .modal-action-btn').length).toBe(0);

      late.next([printing('scry-newest')]);
      fixture.detectChanges();

      expect(modal.modalViewScryfallId).toBe('scry-newest');
      expect(el.textContent).not.toContain('Select a printing below');
      expect(el.querySelectorAll('.modal-extra-wrap--top .modal-action-btn').length).toBe(3);
    });

    // MtgEngine#418: one plus glyph on all three finish adds, one minus on the removes, and
    // a name on each that says which way it goes (a screen reader heard "Foil" twice).
    it('draws every finish button with the same icon and names its direction', () => {
      const { fixture } = render();
      show(
        makeCollection([makeCollectionCard({ quantity: 1, quantityFoil: 1, quantityEtched: 1 })]),
      );
      modal.open(makeCollectionCard({ quantity: 1, quantityFoil: 1, quantityEtched: 1 }));
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      const read = (sel: string) =>
        Array.from(el.querySelectorAll<HTMLButtonElement>(sel)).map((b) => ({
          name: b.getAttribute('aria-label'),
          label: b.textContent!.replace(/\s+/g, ' ').trim(),
          icons: Array.from(b.querySelectorAll('i'), (i) => i.className),
          type: b.type,
        }));
      expect(read('.modal-extra-wrap--top .modal-action-btn')).toEqual([
        { name: 'Add a regular copy', label: 'Regular', icons: ['bi bi-plus-lg'], type: 'button' },
        { name: 'Add a foil copy', label: '✦ Foil', icons: ['bi bi-plus-lg'], type: 'button' },
        { name: 'Add an etched copy', label: 'Etched', icons: ['bi bi-plus-lg'], type: 'button' },
      ]);
      expect(read('.modal-action-btn--remove')).toEqual([
        {
          name: 'Remove a regular copy',
          label: 'Regular',
          icons: ['bi bi-dash-lg'],
          type: 'button',
        },
        { name: 'Remove a foil copy', label: '✦ Foil', icons: ['bi bi-dash-lg'], type: 'button' },
        {
          name: 'Remove an etched copy',
          label: 'Etched',
          icons: ['bi bi-dash-lg'],
          type: 'button',
        },
      ]);
    });

    // MtgEngine#418: Move to… is the shared button, in sentence case at the control label type.
    it('sets Move to… in the control label type, not the old caps', () => {
      const { fixture } = render();
      show(makeCollection([makeCollectionCard()]));
      modal.open(makeCollectionCard());
      fixture.detectChanges();
      const move = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        '.modal-title-btn',
      )!;
      const style = getComputedStyle(move);
      const root = getComputedStyle(document.documentElement);
      expect(move.textContent!.trim()).toBe('Move to…');
      expect(style.textTransform).toBe('none');
      expect(style.letterSpacing).toBe('normal');
      expect(style.fontWeight).toBe(root.getPropertyValue('--ctl-font-weight').trim());
      expect(style.fontSize).toBe(root.getPropertyValue('--ctl-font-size').trim());
      expect(style.minHeight).toBe(root.getPropertyValue('--ctl-h').trim());
    });

    it('a paged card shows the opened row until the server rows land, then theirs', () => {
      const rows = new Subject<CollectionCardDto[]>();
      collectionApi.lookupRows.and.returnValue(rows);
      const opened = makeCollectionCard({ id: 'r1', quantity: 1 });
      show(pagedCollection([opened]));
      const { fixture, shown } = render();

      modal.open(opened);
      fixture.detectChanges();
      expect(shown()!.countBadge).toBe(1);

      rows.next([{ ...opened, quantity: 4 }]);
      fixture.detectChanges();
      expect(shown()!.countBadge).toBe(4);
    });

    it('a failed row lookup shows the paged card as not owned', () => {
      const rows = new Subject<CollectionCardDto[]>();
      collectionApi.lookupRows.and.returnValue(rows);
      const opened = makeCollectionCard({ id: 'r1', quantity: 1 });
      show(pagedCollection([opened]));
      const { fixture, shown } = render();
      modal.open(opened);
      fixture.detectChanges();
      expect(shown()!.ownedEntry?.id).toBe('r1');

      rows.error(new Error('offline'));
      fixture.detectChanges();

      expect(shown()!.ownedEntry).toBeNull();
      expect(shown()!.countBadge).toBeNull();
      expect(fixture.nativeElement.querySelector('.modal-title-btn')).toBeNull();
    });
  });

  // ---- owned rows on a paged collection --------------------------

  // MtgEngine#440: a refetch while the modal is open rebuilds Owned details, sheet and all.
  it('tells the page of deleted locations once, when the card closes', () => {
    const card = makeCollectionCard({ language: 'en' });
    show(makeCollection([card]));
    const { fixture } = render();
    const told: string[] = [];
    modal.locationRemoved.subscribe((id) => told.push(id));
    modal.open(card);
    fixture.detectChanges();
    const details = fixture.debugElement.query(By.directive(MetadataStubComponent))
      .componentInstance as MetadataStubComponent;

    details.locationRemoved.emit('a');
    details.locationRemoved.emit('b');
    expect(told).toEqual([]);

    modal.close();
    expect(told).toEqual(['a', 'b']);
    modal.close();
    expect(told).toEqual(['a', 'b']);
  });

  describe('paged rows', () => {
    const opened = makeCollectionCard({ id: 'r1', quantity: 1 });

    it('an unpaged collection, or none yet, asks the server nothing', () => {
      show(null);
      create();
      modal.open(opened);
      show(makeCollection([opened]));
      modal.open(opened);

      expect(collectionApi.lookupRows).not.toHaveBeenCalled();
    });

    it('a store update re-reads the open card’s rows', () => {
      show(pagedCollection([opened]));
      create();
      modal.open(opened);
      collectionApi.lookupRows.and.returnValue(of([{ ...opened, quantity: 6 }]));

      show(pagedCollection([{ ...opened, quantity: 5 }]));

      expect(collectionApi.lookupRows).toHaveBeenCalledTimes(2);
      expect(modal.viewedEntry(pagedCollection([]), opened)?.quantity).toBe(6);
    });

    it('a store update with no card open asks the server nothing', () => {
      create();
      show(pagedCollection([opened]));
      expect(collectionApi.lookupRows).not.toHaveBeenCalled();
    });

    it('a late answer to an earlier lookup does not replace the current rows', () => {
      const first = new Subject<CollectionCardDto[]>();
      const second = new Subject<CollectionCardDto[]>();
      collectionApi.lookupRows.and.returnValues(first, second);
      show(pagedCollection([opened]));
      create();
      modal.open(opened);
      modal.open(opened);

      second.next([{ ...opened, quantity: 2 }]);
      first.next([{ ...opened, quantity: 9 }]);
      expect(modal.viewedEntry(pagedCollection([]), opened)?.quantity).toBe(2);

      first.error(new Error('late'));
      expect(modal.viewedEntry(pagedCollection([]), opened)?.quantity).toBe(2);
    });

    it('rows landing after the modal closed neither throw nor replace the rows', fakeAsync(() => {
      const late = new Subject<CollectionCardDto[]>();
      collectionApi.lookupRows.and.returnValue(late);
      show(pagedCollection([opened]));
      create();
      modal.open(opened);
      modal.close();

      late.next([{ ...opened, quantity: 9 }]);
      flush();

      expect(modal.selectedCard).toBeNull();
      expect(modal.viewedEntry(pagedCollection([]), opened)?.quantity).toBe(1);
    }));

    it('a failed lookup after the modal closed neither throws nor clears the rows', fakeAsync(() => {
      const late = new Subject<CollectionCardDto[]>();
      collectionApi.lookupRows.and.returnValue(late);
      show(pagedCollection([opened]));
      create();
      modal.open(opened);
      modal.close();

      late.error(new Error('offline'));
      flush();

      expect(modal.selectedCard).toBeNull();
      expect(modal.viewedEntry(pagedCollection([]), opened)?.quantity).toBe(1);
    }));

    it('a failed lookup leaves no rows behind', () => {
      collectionApi.lookupRows.and.returnValue(throwError(() => new Error('offline')));
      show(pagedCollection([opened]));
      create();

      modal.open(opened);

      expect(modal.viewedEntry(pagedCollection([]), opened)).toBeNull();
      expect(modal.getAlsoOwnedIds(pagedCollection([]))).toEqual([]);
    });
  });

  // ---- count badges ----------------------------------------------

  describe('count badges', () => {
    const owned = makeCollectionCard({ id: 'r1', quantity: 3, quantityFoil: 1 });

    beforeEach(() => {
      create();
      modal.modalViewScryfallId = 'scry-1';
    });

    it('a grouped card shows the group’s totals, not the viewed row’s', () => {
      modal.groupedTotals = (oracleId) =>
        oracleId === 'oracle-1' ? { quantity: 5, quantityFoil: 2 } : null;

      expect(modal.modalCount(makeCollection([owned]), owned)).toBe(5);
      expect(modal.modalFoilCount(makeCollection([owned]), owned)).toBe(2);
    });

    it('an ungrouped card shows the viewed row’s copies', () => {
      expect(modal.modalCount(makeCollection([owned]), owned)).toBe(3);
      expect(modal.modalFoilCount(makeCollection([owned]), owned)).toBe(1);
    });

    it('a card the collection does not hold shows no badge', () => {
      expect(modal.modalCount(makeCollection([]), owned)).toBeNull();
      expect(modal.modalFoilCount(makeCollection([]), owned)).toBeNull();
    });
  });

  // ---- first copies ----------------------------------------------

  describe('a first copy', () => {
    const notHeld = makeCollection([]);
    const card = makeCollectionCard({ id: 'grid-1', scryfallId: 'scry-1' });
    const add = (request: Record<string, unknown>) =>
      CollectionActions.addCard({ collectionId: 'col-1', request } as never);

    beforeEach(() => {
      create();
      modal.modalViewScryfallId = 'scry-2';
    });

    it('a regular or foil add names the language only when it is not English', () => {
      const cases: [string | null, Record<string, unknown>][] = [
        ['ja', { language: 'ja' }],
        ['en', {}],
        [null, {}],
      ];
      for (const [language, extra] of cases) {
        modal.modalLanguage = language;
        (store.dispatch as jasmine.Spy).calls.reset();
        modal.modalIncrementNormal(notHeld, card);
        modal.modalIncrementFoil(notHeld, card);

        expect((store.dispatch as jasmine.Spy).calls.allArgs())
          .withContext(String(language))
          .toEqual([
            [add({ oracleId: 'oracle-1', scryfallId: 'scry-2', quantity: 1, ...extra })],
            [
              add({
                oracleId: 'oracle-1',
                scryfallId: 'scry-2',
                quantity: 0,
                quantityFoil: 1,
                ...extra,
              }),
            ],
          ]);
      }
    });

    it('an etched add always names the language, English when none is chosen', () => {
      const etched = (language: string) =>
        add({
          oracleId: 'oracle-1',
          scryfallId: 'scry-2',
          language,
          quantity: 0,
          quantityFoil: 0,
          quantityEtched: 1,
        });

      modal.modalChangeEtched(notHeld, card, 1);
      modal.modalLanguage = 'ja';
      modal.modalChangeEtched(notHeld, card, 1);

      expect((store.dispatch as jasmine.Spy).calls.allArgs()).toEqual([
        [etched('en')],
        [etched('ja')],
      ]);
    });

    it('etched − on a card the collection does not hold adds nothing', () => {
      modal.modalChangeEtched(notHeld, card, -1);
      expect(store.dispatch).not.toHaveBeenCalled();
    });

    it('with no printing picked the add buttons add nothing', () => {
      modal.modalViewScryfallId = null;

      modal.modalIncrementNormal(notHeld, card);
      modal.modalIncrementFoil(notHeld, card);
      modal.modalChangeEtched(notHeld, card, 1);

      expect(store.dispatch).not.toHaveBeenCalled();
    });
  });

  // ---- also owned ------------------------------------------------

  describe('getAlsoOwnedIds', () => {
    const selected = makeCollectionCard({ id: 'a', scryfallId: 'scry-1' });
    const rows = [
      selected,
      makeCollectionCard({ id: 'b', scryfallId: 'scry-2' }),
      makeCollectionCard({ id: 'c', scryfallId: null }),
      makeCollectionCard({ id: 'd', oracleId: 'oracle-other', scryfallId: 'scry-3' }),
      makeCollectionCard({ id: 'e', scryfallId: 'scry-1', language: 'ja' }),
    ];

    it('lists the open card’s other owned printings', () => {
      create();
      modal.open(selected);
      expect(modal.getAlsoOwnedIds(makeCollection(rows))).toEqual(['scry-2']);
    });

    it('lists nothing with no card open', () => {
      create();
      expect(modal.getAlsoOwnedIds(makeCollection(rows))).toEqual([]);
    });

    it('a paged collection reads the server rows, not the page', () => {
      collectionApi.lookupRows.and.returnValue(of(rows));
      show(pagedCollection([selected]));
      create();
      modal.open(selected);

      const page = pagedCollection([makeCollectionCard({ id: 'x', scryfallId: 'scry-5' })]);
      expect(modal.getAlsoOwnedIds(page)).toEqual(['scry-2']);
    });
  });

  describe('viewedEntry language', () => {
    it('with no language chosen it matches the card’s own language', () => {
      create();
      modal.modalViewScryfallId = 'scry-1';
      const col = makeCollection([
        makeCollectionCard({ id: 'en-row' }),
        makeCollectionCard({ id: 'ja-row', language: 'ja' }),
      ]);

      const card = makeCollectionCard({ id: 'x', language: 'ja' });
      expect(modal.viewedEntry(col, card)?.id).toBe('ja-row');
    });
  });

  // ---- removing copies -------------------------------------------

  describe('modalDecrementNormal', () => {
    beforeEach(() => {
      create();
      modal.modalViewScryfallId = 'scry-1';
    });

    it('dispatches updateCard with quantity-1 (not removeCard) when copies remain', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 3, quantityFoil: 0 });

      modal.modalDecrementNormal(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.updateCard({
          collectionId: 'col-1',
          cardId: 'c1',
          request: { quantity: 2, quantityFoil: 0 },
        }),
      );
    });

    it('dispatches removeCard only when the last copy of any kind is removed', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 1, quantityFoil: 0 });

      modal.modalDecrementNormal(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.removeCard({ collectionId: 'col-1', cardId: 'c1' }),
      );
    });

    it('dispatches updateCard to zero when foil copies still exist', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 1, quantityFoil: 2 });

      modal.modalDecrementNormal(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.updateCard({
          collectionId: 'col-1',
          cardId: 'c1',
          request: { quantity: 0, quantityFoil: 2 },
        }),
      );
    });

    it('is a no-op when quantity is already 0', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 0, quantityFoil: 1 });

      modal.modalDecrementNormal(makeCollection([card]), card);

      expect(store.dispatch).not.toHaveBeenCalled();
    });
  });

  describe('modalDecrementFoil', () => {
    beforeEach(() => {
      create();
      modal.modalViewScryfallId = 'scry-1';
    });

    it('dispatches updateCard with quantityFoil-1 (not removeCard) when foil copies remain', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 1, quantityFoil: 3 });

      modal.modalDecrementFoil(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.updateCard({
          collectionId: 'col-1',
          cardId: 'c1',
          request: { quantity: 1, quantityFoil: 2 },
        }),
      );
    });

    it('dispatches removeCard only when the last foil and no normal remain', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 0, quantityFoil: 1 });

      modal.modalDecrementFoil(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.removeCard({ collectionId: 'col-1', cardId: 'c1' }),
      );
    });

    it('dispatches updateCard to zero when normal copies still exist', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 2, quantityFoil: 1 });

      modal.modalDecrementFoil(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.updateCard({
          collectionId: 'col-1',
          cardId: 'c1',
          request: { quantity: 2, quantityFoil: 0 },
        }),
      );
    });

    it('is a no-op when quantityFoil is already 0', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 2, quantityFoil: 0 });

      modal.modalDecrementFoil(makeCollection([card]), card);

      expect(store.dispatch).not.toHaveBeenCalled();
    });
  });

  // ---- viewedEntry -----------------------------------------------

  describe('viewedEntry', () => {
    beforeEach(() => create());

    it('finds the row that pins the printing on screen', () => {
      const pinned = makeCollectionCard({ id: 'a', scryfallId: 'scry-2', quantity: 3 });
      const col = makeCollection([makeCollectionCard({ id: 'b', scryfallId: 'scry-1' }), pinned]);
      modal.modalViewScryfallId = 'scry-2';

      expect(modal.viewedEntry(col, pinned)?.id).toBe('a');
    });

    it('falls back to an unpinned row when no row pins the viewed printing', () => {
      // The regression: an unpinned row means "owned, printing unspecified", but the modal
      // always views a concrete printing, so matching on printing alone found nothing and
      // a card the grid showed as owned opened with a count of zero.
      const unpinned = makeCollectionCard({ id: 'u', scryfallId: null, quantity: 1 });
      const col = makeCollection([unpinned]);
      modal.modalViewScryfallId = 'scry-newest';

      const found = modal.viewedEntry(col, unpinned);
      expect(found?.id).toBe('u');
      expect(found?.quantity).toBe(1);
    });

    it('prefers the pinned row over the unpinned one for the same card', () => {
      const unpinned = makeCollectionCard({ id: 'u', scryfallId: null, quantity: 1 });
      const pinned = makeCollectionCard({ id: 'p', scryfallId: 'scry-9', quantity: 4 });
      const col = makeCollection([unpinned, pinned]);
      modal.modalViewScryfallId = 'scry-9';

      expect(modal.viewedEntry(col, pinned)?.id).toBe('p');
    });

    it('does not fall back to another row once any printing is pinned', () => {
      // Switching the modal to a printing you do not own must resolve to no row, so the
      // + button adds that printing. Falling through to the row you already had made it
      // increment the wrong printing — "it adds the default instead of the one I picked".
      const owned = makeCollectionCard({ id: 'p', scryfallId: 'scry-owned', quantity: 1 });
      const col = makeCollection([owned]);
      modal.modalViewScryfallId = 'scry-other';

      expect(modal.viewedEntry(col, owned)).toBeNull();
    });

    it('returns null for a card that is not in the collection', () => {
      const col = makeCollection([makeCollectionCard({ oracleId: 'other', scryfallId: null })]);
      modal.modalViewScryfallId = 'scry-1';

      expect(modal.viewedEntry(col, makeCollectionCard())).toBeNull();
    });

    it('re-resolves when the viewed printing changes', () => {
      const a = makeCollectionCard({ id: 'a', scryfallId: 'scry-1' });
      const b = makeCollectionCard({ id: 'b', scryfallId: 'scry-2' });
      const col = makeCollection([a, b]);

      modal.modalViewScryfallId = 'scry-1';
      expect(modal.viewedEntry(col, a)?.id).toBe('a');
      // Memoized on the printing, so switching must not serve the stale row.
      modal.modalViewScryfallId = 'scry-2';
      expect(modal.viewedEntry(col, a)?.id).toBe('b');
    });
  });

  // ---- notes -----------------------------------------------------

  describe('notes', () => {
    it('reading the notes box keeps the draft being typed', () => {
      create();
      const entry = makeCollectionCard({ id: 'r1', notes: 'abc' });
      modal.setNoteDraft('r1', 'abc');

      expect(modal.noteDraftValue(entry)).toBe('abc');
      expect(modal.noteDraftValue({ ...entry, notes: 'older' })).toBe('abc');
    });

    it('a draft the store now holds as the saved note gives way to later saved notes', () => {
      create();
      const entry = makeCollectionCard({ id: 'r1', notes: 'old' });
      modal.setNoteDraft('r1', 'typed');
      expect(modal.noteDraftValue(entry)).toBe('typed');

      show(makeCollection([{ ...entry, notes: 'typed' }]));

      expect(modal.noteDraftValue({ ...entry, notes: 'from another device' })).toBe(
        'from another device',
      );
    });

    it('a draft that differs from the saved note survives a store update', () => {
      create();
      const entry = makeCollectionCard({ id: 'r1', notes: 'old' });
      modal.setNoteDraft('r1', 'typed');

      show(makeCollection([{ ...entry, notes: 'old' }]));

      expect(modal.noteDraftValue(entry)).toBe('typed');
    });

    it('an empty notes box shows nothing when no note is saved', () => {
      create();
      expect(modal.noteDraftValue(makeCollectionCard({ id: 'r1', notes: null }))).toBe('');
    });

    it('a draft for a row the store update does not carry survives it', () => {
      create();
      modal.setNoteDraft('r2', 'typed');

      show(makeCollection([makeCollectionCard({ id: 'r1', notes: 'typed' })]));

      expect(modal.noteDraftValue(makeCollectionCard({ id: 'r2', notes: 'old' }))).toBe('typed');
    });

    it('a cleared note is done once the store saves no note', () => {
      create();
      const entry = makeCollectionCard({ id: 'r1', notes: 'old' });
      modal.setNoteDraft('r1', '');

      show(makeCollection([{ ...entry, notes: null }]));

      expect(modal.noteDraftValue({ ...entry, notes: 'later' })).toBe('later');
    });

    describe('saving on blur', () => {
      const col = makeCollection([]);
      const save = (notes: string | null) =>
        CollectionActions.updateCard({
          collectionId: 'col-1',
          cardId: 'r1',
          request: { quantity: 2, quantityFoil: 1, notes, updateNotes: true },
        });

      beforeEach(() => create());

      it('an untouched notes box saves nothing', () => {
        modal.saveNotes(col, makeCollectionCard({ id: 'r1', notes: null }));
        modal.saveNotes(col, makeCollectionCard({ id: 'r1', notes: 'kept' }));
        expect(store.dispatch).not.toHaveBeenCalled();
      });

      it('a draft equal to the saved note saves nothing and gives way to later notes', () => {
        const entry = makeCollectionCard({ id: 'r1', notes: 'same' });
        modal.setNoteDraft('r1', 'same');

        modal.saveNotes(col, entry);

        expect(store.dispatch).not.toHaveBeenCalled();
        expect(modal.noteDraftValue({ ...entry, notes: 'later' })).toBe('later');
      });

      it('a changed note is saved with the row’s copies', () => {
        modal.setNoteDraft('r1', 'new');
        modal.saveNotes(
          col,
          makeCollectionCard({ id: 'r1', notes: 'old', quantity: 2, quantityFoil: 1 }),
        );
        expect(store.dispatch).toHaveBeenCalledOnceWith(save('new'));
      });

      it('a cleared note is saved as no note', () => {
        modal.setNoteDraft('r1', '');
        modal.saveNotes(
          col,
          makeCollectionCard({ id: 'r1', notes: 'old', quantity: 2, quantityFoil: 1 }),
        );
        expect(store.dispatch).toHaveBeenCalledOnceWith(save(null));
      });
    });

    it('the paged card modal drops a draft its fresh rows hold as the saved note', () => {
      const entry = makeCollectionCard({ id: 'r1', notes: 'old' });
      show(pagedCollection([entry]));
      create();
      modal.setNoteDraft('r1', 'typed');
      collectionApi.lookupRows.and.returnValue(of([{ ...entry, notes: 'typed' }]));

      modal.open(entry);

      expect(collectionApi.lookupRows).toHaveBeenCalledWith('col-1', ['oracle-1']);
      expect(modal.noteDraftValue({ ...entry, notes: 'later' })).toBe('later');
    });
  });

  // ---- adding copies ---------------------------------------------

  describe('card modal copies', () => {
    const owned = makeCollectionCard({
      id: 'c1',
      scryfallId: 'scry-1',
      quantity: 2,
      quantityFoil: 1,
      quantityEtched: 1,
    });
    const col = makeCollection([owned]);
    const update = (request: { quantity: number; quantityFoil: number; quantityEtched?: number }) =>
      CollectionActions.updateCard({ collectionId: 'col-1', cardId: 'c1', request });

    beforeEach(() => {
      create();
      modal.modalViewScryfallId = 'scry-1';
    });

    it('+ adds a regular copy to the owned row', () => {
      modal.modalIncrementNormal(col, owned);
      expect(store.dispatch).toHaveBeenCalledOnceWith(update({ quantity: 3, quantityFoil: 1 }));
    });

    it('foil + adds a foil copy to the owned row', () => {
      modal.modalIncrementFoil(col, owned);
      expect(store.dispatch).toHaveBeenCalledOnceWith(update({ quantity: 2, quantityFoil: 2 }));
    });

    it('etched + adds an etched copy to the owned row', () => {
      modal.modalChangeEtched(col, owned, 1);
      expect(store.dispatch).toHaveBeenCalledOnceWith(
        update({ quantity: 2, quantityFoil: 1, quantityEtched: 2 }),
      );
    });

    it('− and foil − do nothing for a card the collection does not hold', () => {
      const empty = makeCollection([]);
      modal.modalDecrementNormal(empty, owned);
      modal.modalDecrementFoil(empty, owned);
      expect(store.dispatch).not.toHaveBeenCalled();
    });
  });
});
