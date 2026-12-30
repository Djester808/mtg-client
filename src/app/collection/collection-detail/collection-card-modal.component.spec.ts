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
import { provideMockActions } from '@ngrx/effects/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Action } from '@ngrx/store';
import { CollectionCardModalComponent } from './collection-card-modal.component';
import { FinishCounterComponent } from '../../components/finish-counter/finish-counter.component';
import { FinishCounts } from '../../models/card-finishes';
import { ToastService } from '../../services/toast.service';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';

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
  @Input() countRow: FinishCounts | null = null;
  @Input() infoTabLabel: string | null = null;
  @Input() ownedEntry: CollectionCardDto | null = null;
  @Output() closed = new EventEmitter<void>();
}

@Component({ selector: 'app-copy-language-picker', standalone: true, template: '' })
class LanguagePickerStubComponent {
  @Input() value = 'en';
  @Output() valueChange = new EventEmitter<string>();
  @Input() label = '';
  @Input() row = false;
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
  let actions$: Subject<Action>;

  /** Puts a collection in the store, the way the page receives it. */
  const show = (col: CollectionDetailDto | null, pendingCardUpdates: Record<string, number> = {}) =>
    store.setState({
      collection: { ...INITIAL_STATE.collection, activeCollection: col, pendingCardUpdates },
    });

  beforeEach(async () => {
    printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get']);
    printings.cached.and.returnValue(null);
    printings.get.and.returnValue(of([]));
    collectionApi = { lookupRows: jasmine.createSpy('lookupRows').and.returnValue(of([])) };
    actions$ = new Subject<Action>();

    TestBed.configureTestingModule({
      providers: [
        provideMockStore({ initialState: INITIAL_STATE }),
        provideMockActions(() => actions$),
        provideNoopAnimations(),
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
          FinishCounterComponent,
          NeedsConnectionDirective,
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

  it('keeps the card window on the surviving printing and language while its lookup is pending', () => {
    const old = makeCollectionCard();
    const card = makeCollectionCard({ id: 'b', scryfallId: 'p', language: 'fr', quantity: 4 });
    const col = pagedCollection([old, { ...card, quantity: 3 }]);
    collectionApi.lookupRows.and.returnValue(of(col.cards));
    show(col);
    const { fixture, shown } = render();
    modal.open(old);
    fixture.detectChanges();
    collectionApi.lookupRows.and.returnValue(new Subject());
    show(pagedCollection([card]));
    actions$.next(
      CollectionActions.updateCardSuccess({
        collectionId: col.id,
        card,
        summary: null,
        removedIds: [old.id],
      }),
    );
    fixture.detectChanges();
    expect(modal.selectedCard).toEqual(card);
    expect(modal.modalLanguage).toBe('fr');
    expect(shown()?.viewedScryfallId).toBe('p');
    expect(shown()?.ownedEntry).toEqual(card);
    expect(shown()?.alsoOwnedIds).toEqual([]);
  });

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

    // MtgEngine#1174: the price chart follows the printing, so it must be the row's own.
    it('a card with no printing opens on the printing its row shows, cached or fetched', () => {
      const list = [
        { scryfallId: 'scry-newest', setCode: 'new', collectorNumber: '7' },
        { scryfallId: 'scry-row', setCode: 'old', collectorNumber: '7' },
      ] as PrintingDto[];
      const row = makeCollectionCard({
        scryfallId: null,
        cardDetails: { setCode: 'old', collectorNumber: '7' } as CollectionCardDto['cardDetails'],
      });
      printings.cached.and.returnValue(list);

      modal.open(row);
      const cached = modal.modalViewScryfallId;
      printings.cached.and.returnValue(null);
      printings.get.and.returnValue(of(list));
      modal.open(row);

      expect([cached, modal.modalViewScryfallId]).toEqual(['scry-row', 'scry-row']);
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

    it('swaps the printing hint for the finish counter once the printings land', () => {
      const late = new Subject<PrintingDto[]>();
      printings.get.and.returnValue(late);
      const { fixture } = render();
      modal.open(makeCollectionCard({ scryfallId: null }));
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.textContent).toContain('Select a printing below');
      expect(el.querySelector('app-finish-counter')).toBeNull();

      late.next([printing('scry-newest')]);
      fixture.detectChanges();

      expect(modal.modalViewScryfallId).toBe('scry-newest');
      expect(el.textContent).not.toContain('Select a printing below');
      expect(el.querySelector('app-finish-counter')).not.toBeNull();
    });

    // MtgEngine#636: one counter row per owned finish under the art, and nothing over it.
    it('puts the language row and one counter row per owned finish under the art', () => {
      const { fixture } = render();
      const row = makeCollectionCard({ quantity: 2, quantityFoil: 1, quantityEtched: 2 });
      show(makeCollection([row]));
      modal.open(row);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      const under = el.querySelector('[extra]')!;
      expect(el.querySelector('[extra-top]')).toBeNull();
      const picker = fixture.debugElement.query(By.directive(LanguagePickerStubComponent))
        .componentInstance as LanguagePickerStubComponent;
      expect([picker.label, picker.row]).toEqual(['Language', true]);
      expect(under.contains(el.querySelector('app-copy-language-picker'))).toBeTrue();
      expect(
        Array.from(under.querySelectorAll('app-finish-counter .fc-stepper'), (s) =>
          s.getAttribute('aria-label'),
        ),
      ).toEqual(['Regular', 'Foil', 'Etched']);
      expect(under.querySelector('.fc-add-row')).toBeNull();
    });

    it('offers to add only the finishes the viewed printing comes in', async () => {
      printings.cached.and.returnValue([
        { ...printing('scry-1'), finishes: ['nonfoil', 'foil'] },
        { ...printing('scry-2'), finishes: ['nonfoil'] },
      ]);
      const { fixture, shown } = render();
      const row = makeCollectionCard({ quantity: 3 });
      show(makeCollection([row]));
      modal.open(row);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.fc-add')!.textContent!.trim()).toBe('Add foil');

      // The other printing, held in no finish here, comes only in regular.
      shown()!.viewedScryfallIdChange.emit('scry-2');
      fixture.detectChanges();
      // The regular row folds away (no animation under the test's noop engine, one tick).
      await fixture.whenStable();
      expect(el.querySelector('.fc-row')).toBeNull();
      expect(el.querySelector('.fc-add')!.textContent!.trim()).toBe('Add regular');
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

    it('turns Move to… off while the status line is up', () => {
      const { fixture } = render();
      show(makeCollection([makeCollectionCard()]));
      modal.open(makeCollectionCard());
      fixture.detectChanges();
      const move = () =>
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
          '.modal-title-btn',
        )!;
      expect(move().disabled).toBeFalse();

      TestBed.inject(ToastService).setStatus('Can’t reach the server.');
      fixture.detectChanges();

      expect(move().disabled).toBeTrue();
      TestBed.inject(ToastService).setStatus(null);
    });

    it('a paged card shows the opened row until the server rows land, then theirs', () => {
      const rows = new Subject<CollectionCardDto[]>();
      collectionApi.lookupRows.and.returnValue(rows);
      const opened = makeCollectionCard({ id: 'r1', quantity: 1 });
      show(pagedCollection([opened]));
      const { fixture, shown } = render();

      modal.open(opened);
      fixture.detectChanges();
      expect(shown()!.countRow?.quantity).toBe(1);

      rows.next([{ ...opened, quantity: 4 }]);
      fixture.detectChanges();
      expect(shown()!.countRow?.quantity).toBe(4);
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
      expect(shown()!.countRow).toBeNull();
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
        oracleId === 'oracle-1' ? { quantity: 5, quantityFoil: 2, quantityEtched: 1 } : null;

      expect(modal.modalCounts(makeCollection([owned]), owned)).toEqual({
        quantity: 5,
        quantityFoil: 2,
        quantityEtched: 1,
      });
    });

    it('an ungrouped card shows the viewed row’s copies', () => {
      const counts = modal.modalCounts(makeCollection([owned]), owned);
      expect([counts?.quantity, counts?.quantityFoil]).toEqual([3, 1]);
    });

    it('a card the collection does not hold shows no badge', () => {
      expect(modal.modalCounts(makeCollection([]), owned)).toBeNull();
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

    it('adds one copy of the finish on the viewed printing, in the chosen language', () => {
      const cases: [string | null, string][] = [
        ['ja', 'ja'],
        [null, 'en'],
      ];
      for (const [chosen, language] of cases) {
        modal.modalLanguage = chosen;
        (store.dispatch as jasmine.Spy).calls.reset();
        modal.changeFinish(notHeld, card, { finish: 'nonfoil', delta: 1 });
        modal.changeFinish(notHeld, card, { finish: 'foil', delta: 1 });
        modal.changeFinish(notHeld, card, { finish: 'etched', delta: 1 });

        const request = (quantity: number, quantityFoil: number, quantityEtched: number) =>
          add({
            oracleId: 'oracle-1',
            scryfallId: 'scry-2',
            language,
            quantity,
            quantityFoil,
            quantityEtched,
          });
        expect((store.dispatch as jasmine.Spy).calls.allArgs())
          .withContext(String(chosen))
          .toEqual([[request(1, 0, 0)], [request(0, 1, 0)], [request(0, 0, 1)]]);
      }
    });

    it('a card opened in its own language adds in that language', () => {
      modal.modalLanguage = null;
      modal.changeFinish(notHeld, makeCollectionCard({ language: 'de' }), {
        finish: 'foil',
        delta: 1,
      });
      expect((store.dispatch as jasmine.Spy).calls.mostRecent().args[0].request.language).toBe(
        'de',
      );
    });

    it('− or no step on a card the collection does not hold adds nothing', () => {
      modal.changeFinish(notHeld, card, { finish: 'etched', delta: -1 });
      modal.changeFinish(notHeld, card, { finish: 'etched', delta: 0 });
      expect(store.dispatch).not.toHaveBeenCalled();
    });

    it('with no printing picked an add adds nothing', () => {
      modal.modalViewScryfallId = null;
      modal.changeFinish(notHeld, card, { finish: 'nonfoil', delta: 1 });
      expect(store.dispatch).not.toHaveBeenCalled();
    });

    it('shows the first copy busy until the server answers, then its row', () => {
      modal.changeFinish(notHeld, card, { finish: 'foil', delta: 1 });
      expect(modal.counterRow(notHeld, card)).toEqual({
        quantity: 0,
        quantityFoil: 1,
        quantityEtched: 0,
      });
      expect(modal.counterBusy(notHeld, card)).toEqual(['foil']);

      const row = makeCollectionCard({
        id: 'new',
        scryfallId: 'scry-2',
        quantity: 0,
        quantityFoil: 1,
      });
      actions$.next(
        CollectionActions.addCardSuccess({ collectionId: 'col-1', card: row, summary: null }),
      );
      const held = makeCollection([row]);
      expect(modal.counterRow(held, card)).toBe(row);
      expect(modal.counterBusy(held, card)).toEqual([]);
    });

    it('drops the busy first copy when the server refuses it', () => {
      modal.changeFinish(notHeld, card, { finish: 'etched', delta: 1 });
      actions$.next(
        CollectionActions.addCardFailure({
          collectionId: 'col-1',
          error: "This printing doesn't come in etched.",
        }),
      );
      expect(modal.counterRow(notHeld, card)).toBeNull();
      expect(modal.counterBusy(notHeld, card)).toEqual([]);
    });

    it('shows a first copy only on the printing and language it was added to', () => {
      modal.changeFinish(notHeld, card, { finish: 'foil', delta: 1 });
      modal.modalViewScryfallId = 'scry-3';
      expect(modal.counterRow(notHeld, card)).toBeNull();
      expect(modal.counterBusy(notHeld, card)).toEqual([]);
      modal.modalViewScryfallId = 'scry-2';
      modal.modalLanguage = 'ja';
      expect(modal.counterRow(notHeld, card)).toBeNull();
    });

    it('opening another card forgets a first copy in flight', () => {
      modal.changeFinish(notHeld, card, { finish: 'foil', delta: 1 });
      modal.open(makeCollectionCard({ scryfallId: 'scry-2' }));
      expect(modal.counterRow(notHeld, card)).toBeNull();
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

  describe('the finish counter on a held row', () => {
    /** The rendered modal on `row`, and a press of one of its counter's buttons. */
    function openOn(col: CollectionDetailDto, row: CollectionCardDto) {
      const { fixture, shown } = render();
      show(col);
      modal.open(row);
      fixture.detectChanges();
      const press = (name: string) => {
        (fixture.nativeElement as HTMLElement)
          .querySelector<HTMLButtonElement>(`app-finish-counter button[aria-label="${name}"]`)!
          .click();
        fixture.detectChanges();
      };
      return { fixture, press, shown };
    }

    it('a step keeps the row and writes every finish’s new count', () => {
      const row = makeCollectionCard({ id: 'c1', quantity: 3, quantityFoil: 1, quantityEtched: 2 });
      const { press } = openOn(makeCollection([row]), row);

      press('Remove a regular copy');
      press('Add an etched copy');

      expect((store.dispatch as jasmine.Spy).calls.allArgs()).toEqual([
        [
          CollectionActions.updateCard({
            row,
            collectionId: 'col-1',
            cardId: 'c1',
            request: { quantity: 2, quantityFoil: 1 },
          }),
        ],
        [
          CollectionActions.updateCard({
            row,
            collectionId: 'col-1',
            cardId: 'c1',
            request: { quantity: 3, quantityFoil: 1, quantityEtched: 3 },
          }),
        ],
      ]);
    });

    it('the card’s last copy removes the row, which leaves the counter at once', async () => {
      collectionApi.lookupRows.and.callFake(() => of([row]));
      const row = makeCollectionCard({ id: 'c1', quantity: 0, quantityFoil: 1 });
      const col = pagedCollection([row]);
      const { fixture, press } = openOn(col, row);

      press('Remove a foil copy');

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.removeCard({
          row,
          collectionId: 'col-1',
          cardId: 'c1',
        }),
      );
      // A lookup read before the remove landed still lists it: the counter does not.
      show(pagedCollection([]));
      fixture.detectChanges();
      expect(modal.viewedEntry(pagedCollection([]), row)).toBeNull();
      await fixture.whenStable();
      expect((fixture.nativeElement as HTMLElement).querySelector('.fc-row')).toBeNull();
    });

    it('a row the remove could not take comes back', () => {
      collectionApi.lookupRows.and.callFake(() => of([row]));
      const row = makeCollectionCard({ id: 'c1', quantity: 1 });
      const col = pagedCollection([row]);
      openOn(col, row).press('Remove a regular copy');
      expect(modal.viewedEntry(col, row)).toBeNull();

      actions$.next(CollectionActions.removeCardFailure({ collectionId: 'col-1', error: 'no' }));

      expect(modal.viewedEntry(col, row)?.id).toBe('c1');
    });

    it('a landed remove stops hiding its own row, not another still on its way', () => {
      const answers = new Subject<CollectionCardDto[]>();
      collectionApi.lookupRows.and.returnValue(answers);
      const row = makeCollectionCard({ id: 'c1', quantity: 1 });
      const other = makeCollectionCard({
        id: 'c2',
        scryfallId: 'scry-2',
        quantity: 0,
        quantityFoil: 1,
      });
      const col = pagedCollection([row]);
      const { fixture, press, shown } = openOn(col, row);
      answers.next([row, other]);
      press('Remove a regular copy');
      shown()!.viewedScryfallIdChange.emit('scry-2');
      fixture.detectChanges();
      press('Remove a foil copy');
      actions$.next(
        CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'c1', summary: null }),
      );
      // A lookup read before c2's remove landed still lists both.
      answers.next([row, other]);
      expect(modal.viewedEntry(col, row)).toBeNull();
      modal.modalViewScryfallId = 'scry-1';
      expect(modal.viewedEntry(col, row)?.id).toBe('c1');
    });

    it('a paged row with a change in flight shows the store’s count, not a lookup read before it', () => {
      const looked = makeCollectionCard({ id: 'c1', quantity: 2 });
      collectionApi.lookupRows.and.returnValue(of([looked]));
      const optimistic = { ...looked, quantity: 3 };
      const { fixture } = openOn(pagedCollection([looked]), looked);

      show(pagedCollection([optimistic]), { c1: 1 });
      fixture.detectChanges();
      expect(modal.viewedEntry(pagedCollection([optimistic]), looked)?.quantity).toBe(3);
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('.fc-num')!.textContent!.trim(),
      ).toBe('3');

      // Nothing in flight: the lookup is the truth, even where the page differs.
      show(pagedCollection([optimistic]), {});
      expect(modal.viewedEntry(pagedCollection([optimistic]), looked)?.quantity).toBe(2);
    });

    it('a step down that leaves copies keeps the paged row on screen', () => {
      const row = makeCollectionCard({ id: 'c1', quantity: 3, quantityFoil: 1 });
      collectionApi.lookupRows.and.returnValue(of([row]));
      const col = pagedCollection([row]);
      openOn(col, row).press('Remove a regular copy');
      expect(modal.viewedEntry(col, row)?.id).toBe('c1');
    });

    it('a first copy answered twice is one row', () => {
      const answers = new Subject<CollectionCardDto[]>();
      collectionApi.lookupRows.and.returnValue(answers);
      const opened = makeCollectionCard({ id: 'c1', scryfallId: 'scry-1', quantity: 1 });
      const col = pagedCollection([opened]);
      openOn(col, opened);
      answers.next([opened]);
      const added = makeCollectionCard({ id: 'c2', scryfallId: 'scry-2', quantityFoil: 1 });
      for (const quantityFoil of [1, 2])
        actions$.next(
          CollectionActions.addCardSuccess({
            collectionId: 'col-1',
            card: { ...added, quantityFoil },
            summary: null,
          }),
        );
      modal.modalViewScryfallId = 'scry-2';
      expect(modal.getAlsoOwnedIds(col)).toEqual(['scry-2']);
      expect(modal.viewedEntry(col, opened)?.quantityFoil).toBe(2);
    });

    it('a change the server saved keeps its count until the next lookup reads it', () => {
      const looked = makeCollectionCard({ id: 'c1', quantity: 2 });
      collectionApi.lookupRows.and.returnValue(of([looked]));
      const saved = { ...looked, quantity: 2, quantityEtched: 1 };
      openOn(pagedCollection([looked]), looked);

      actions$.next(
        CollectionActions.updateCardSuccess({ collectionId: 'col-1', card: saved, summary: null }),
      );
      // Another row's answer leaves this one alone.
      actions$.next(
        CollectionActions.updateCardSuccess({
          collectionId: 'col-1',
          card: makeCollectionCard({ id: 'c9', quantity: 7 }),
          summary: null,
        }),
      );

      expect(modal.viewedEntry(pagedCollection([]), looked)).toEqual(saved);
    });

    it('an undo read after the remove landed shows the row, with no lookup between', () => {
      const answers = new Subject<CollectionCardDto[]>();
      collectionApi.lookupRows.and.returnValue(answers);
      const row = makeCollectionCard({ id: 'c1', quantity: 1 });
      const other = makeCollectionCard({ id: 'c2', scryfallId: 'scry-2', quantity: 2 });
      const col = pagedCollection([row]);
      const { press } = openOn(col, row);
      answers.next([row, other]);
      press('Remove a regular copy');
      actions$.next(
        CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'c1', summary: null }),
      );
      // The landed remove takes the row out of the rows read so far, and only that row.
      expect(modal.viewedEntry(col, row)).toBeNull();
      modal.modalViewScryfallId = 'scry-2';
      expect(modal.viewedEntry(col, row)?.id).toBe('c2');
      modal.modalViewScryfallId = 'scry-1';
      // The lookup that answers the undo is the first one after the remove: it lists the row.
      answers.next([row, other]);
      expect(modal.viewedEntry(col, row)?.id).toBe('c1');
    });

    it('a refused first copy leaves the paged card’s rows as they were', fakeAsync(() => {
      const opened = makeCollectionCard({ id: 'c1', scryfallId: 'scry-1', quantity: 1 });
      collectionApi.lookupRows.and.returnValue(of([opened]));
      const col = pagedCollection([opened]);
      openOn(col, opened);
      actions$.next(CollectionActions.addCardFailure({ collectionId: 'col-1', error: 'no' }));
      flush();
      expect(modal.viewedEntry(col, opened)).toBe(opened);
    }));

    it('a first copy’s answer keeps the card’s other rows', () => {
      const opened = makeCollectionCard({ id: 'c1', scryfallId: 'scry-1', quantity: 1 });
      collectionApi.lookupRows.and.returnValue(of([opened]));
      const col = pagedCollection([opened]);
      openOn(col, opened);
      const added = makeCollectionCard({ id: 'c2', scryfallId: 'scry-2', quantityFoil: 1 });
      actions$.next(
        CollectionActions.addCardSuccess({ collectionId: 'col-1', card: added, summary: null }),
      );
      expect(modal.viewedEntry(col, opened)).toBe(opened);
    });

    it('a refused first copy leaves the counter on screen at once', async () => {
      // A card the binder holds no row of: the lookup finds none.
      const card = makeCollectionCard({ id: 'grid-1', scryfallId: 'scry-1', quantity: 1 });
      const { fixture, press } = openOn(pagedCollection([]), card);
      press('Add a regular copy');
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('.fc-row[data-finish=nonfoil] .fc-count.is-busy')).not.toBeNull();

      actions$.next(CollectionActions.addCardFailure({ collectionId: 'col-1', error: 'no' }));
      fixture.detectChanges();
      await fixture.whenStable();

      expect(el.querySelector('.fc-row')).toBeNull();
    });

    it('a first copy the server added joins the paged card’s rows at once', () => {
      const answers = new Subject<CollectionCardDto[]>();
      collectionApi.lookupRows.and.returnValue(answers);
      const opened = makeCollectionCard({ id: 'c1', scryfallId: 'scry-1', quantity: 1 });
      const col = pagedCollection([opened]);
      const { fixture, shown } = openOn(col, opened);
      answers.next([opened]);
      shown()!.viewedScryfallIdChange.emit('scry-2');
      fixture.detectChanges();
      const added = makeCollectionCard({
        id: 'c2',
        scryfallId: 'scry-2',
        quantity: 0,
        quantityFoil: 1,
      });

      actions$.next(
        CollectionActions.addCardSuccess({ collectionId: 'col-1', card: added, summary: null }),
      );

      expect(modal.viewedEntry(col, opened)?.id).toBe('c2');
      expect(modal.getAlsoOwnedIds(col)).toEqual(['scry-2']);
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
          row: makeCollectionCard({ id: 'r1', notes: 'old', quantity: 2, quantityFoil: 1 }),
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
      CollectionActions.updateCard({
        row: owned,
        collectionId: 'col-1',
        cardId: 'c1',
        request,
      });

    beforeEach(() => {
      create();
      modal.modalViewScryfallId = 'scry-1';
    });

    it('+ adds a regular copy to the owned row', () => {
      modal.changeFinish(col, owned, { finish: 'nonfoil', delta: 1 });
      expect(store.dispatch).toHaveBeenCalledOnceWith(update({ quantity: 3, quantityFoil: 1 }));
    });

    it('foil + adds a foil copy to the owned row', () => {
      modal.changeFinish(col, owned, { finish: 'foil', delta: 1 });
      expect(store.dispatch).toHaveBeenCalledOnceWith(update({ quantity: 2, quantityFoil: 2 }));
    });

    it('etched − takes an etched copy from the owned row, which keeps its others', () => {
      modal.changeFinish(col, owned, { finish: 'etched', delta: -1 });
      expect(store.dispatch).toHaveBeenCalledOnceWith(
        update({ quantity: 2, quantityFoil: 1, quantityEtched: 0 }),
      );
      // Copies are left, so the row is not hidden as removed.
      expect(modal.viewedEntry(col, owned)).toBe(owned);
    });

    it('− does nothing for a card the collection does not hold', () => {
      modal.changeFinish(makeCollection([]), owned, { finish: 'nonfoil', delta: -1 });
      expect(store.dispatch).not.toHaveBeenCalled();
    });
  });
});
