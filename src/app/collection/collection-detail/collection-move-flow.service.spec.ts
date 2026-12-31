import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { By } from '@angular/platform-browser';
import { Actions } from '@ngrx/effects';
import { Action } from '@ngrx/store';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { Subject } from 'rxjs';
import { CollectionCardDto, CollectionDto } from '../../models/card.models';
import { CollectionApiService } from '../../services/collection-api.service';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CollectionMoveFlow } from './collection-move-flow.service';

@Component({
  standalone: true,
  template: '<div class="side-list-row" data-oracle-id="bolt"></div>',
  providers: [CollectionMoveFlow],
})
class HostComponent {}

@Component({
  standalone: true,
  selector: 'app-move-status-test',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [CollectionMoveFlow],
  template: "{{ moves.moveBusy ? 'Moving' : moves.moveError }}",
})
class MoveStatusComponent {
  readonly moves = inject(CollectionMoveFlow);
}
@Component({
  standalone: true,
  imports: [MoveStatusComponent],
  template: '<app-move-status-test/>',
})
class StatusParentComponent {}

describe('CollectionMoveFlow', () => {
  const card: CollectionCardDto = {
    id: 'a',
    oracleId: 'bolt',
    scryfallId: null,
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '',
    cardDetails: null,
  };
  const second = { ...card, id: 'b', quantity: 3, quantityFoil: 1 };
  const target = { id: 'trade', name: 'Trades' };
  let flow: CollectionMoveFlow;
  let dispatched: jasmine.Spy;
  let created: Subject<CollectionDto>;
  let create: jasmine.Spy;
  let close: jasmine.Spy;
  let row: HTMLElement;
  let actions: Subject<Action>;
  function succeed() {
    actions.next(
      CollectionActions.moveCardsSuccess({
        collectionId: 'mine',
        targetCollectionId: 'trade',
        targetName: 'Trades',
        result: { removedCardIds: [...flow.selectedIds] } as never,
      }),
    );
  }
  beforeEach(() => {
    actions = new Subject<Action>();
    created = new Subject<CollectionDto>();
    create = jasmine.createSpy().and.returnValue(created);
    close = jasmine.createSpy();
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({
          initialState: { collection: { collections: [{ id: 'mine' }, target] } },
        }),
        { provide: CollectionApiService, useValue: { createCollection: create } },
        { provide: Actions, useValue: new Actions(actions) },
      ],
    });
    const fixture = TestBed.createComponent(HostComponent);
    row = fixture.nativeElement.querySelector('.side-list-row');
    flow = fixture.debugElement.injector.get(CollectionMoveFlow);
    dispatched = spyOn(TestBed.inject(MockStore), 'dispatch');
    flow.bind('mine', close);
    expect(dispatched).toHaveBeenCalledOnceWith(CollectionActions.loadCollections());
    dispatched.calls.reset();
  });
  it('offers only other binders and sends exactly the requested finishes', () => {
    flow.openMove(card);
    expect(flow.moveCard).toBe(card);
    expect(flow.moveBusy).toBeFalse();
    expect(flow.moveError).toBe('');
    expect(flow.moveLead(card)).toBe(
      'Move this card to another collection. It keeps when you added it and what it cost then.',
    );
    expect(flow.moveLead(second)).toContain('this card (3 regular · 1 foil)');
    expect(flow.moveLead({ ...card, quantityFoil: 1 })).toContain('(1 regular · 1 foil)');
    // Etched copies travel too, so the line names them (it used to say only "(1 normal)").
    expect(flow.moveLead({ ...card, quantityEtched: 1 })).toContain('(1 regular · 1 etched)');
    flow.confirmMove(card, 'mine');
    expect(dispatched).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    const counts = { quantity: 0, quantityFoil: 1, quantityEtched: 2 };
    flow.confirmMove(second, 'trade', counts);
    expect(dispatched).toHaveBeenCalledOnceWith(
      CollectionActions.moveCard({
        collectionId: 'mine',
        cardId: 'b',
        targetName: 'Trades',
        cardName: 'Card',
        request: {
          targetCollectionId: 'trade',
          ...counts,
          seen: { board: 'main', quantity: 3, quantityFoil: 1, quantityEtched: 0 },
        },
      }),
    );
    expect(flow.moveCard).toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('prevents duplicate creates, leaves a failed move retryable and clears the error on reopening', () => {
    flow.openMove(card);
    const submit = () => flow.confirmMove(card, '', { newName: 'Trades' });
    submit();
    submit();
    expect(create).toHaveBeenCalledOnceWith({ name: 'Trades' });
    expect(flow.moveBusy).toBeTrue();
    created.error(new Error());
    expect(flow.moveBusy).toBeFalse();
    expect(flow.moveError).toBe('The collection could not be created. Please retry.');
    expect(flow.moveCard).toBe(card);
    expect(dispatched).not.toHaveBeenCalled();
    flow.closeMove();
    flow.openMove(card);
    expect(flow.moveError).toBe('');
  });
  it('moves a whole row once the named destination exists', () => {
    flow.openMove(card);
    flow.confirmMove(card, '', { newName: 'Trades' });
    created.next(target as CollectionDto);
    expect(flow.moveBusy).toBeFalse();
    expect(flow.moveCard).toBeNull();
    expect(dispatched).toHaveBeenCalledOnceWith(
      CollectionActions.moveCard({
        collectionId: 'mine',
        cardId: 'a',
        targetName: 'Trades',
        cardName: 'Card',
        request: {
          targetCollectionId: 'trade',
          seen: { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 0 },
        },
      }),
    );
  });
  it('keeps Select active and clears the selection only on a valid bulk move', () => {
    expect(flow.selectMode).toBeFalse();
    expect(flow.bulkMoveOpen).toBeFalse();
    flow.toggleSelectMode();
    flow.openBulkMove();
    expect(flow.bulkMoveOpen).toBeFalse();
    flow.confirmBulkMove('trade');
    expect(dispatched).not.toHaveBeenCalled();
    const click = new MouseEvent('click');
    spyOn(click, 'stopPropagation');
    flow.toggleSelected(card, click);
    expect(click.stopPropagation).toHaveBeenCalledTimes(1);
    expect(flow.isSelected(card)).toBeTrue();
    expect(flow.bulkMoveHeading).toBe('Move 1 card');
    flow.toggleSelected(card, click);
    expect(flow.isSelected(card)).toBeFalse();
    flow.selectAll([card, second]);
    flow.clearSelection();
    expect(flow.selectedIds.size).toBe(0);
    flow.selectAll([card, second]);
    flow.toggleSelectMode();
    expect(flow.selectedIds.size).toBe(0);
    flow.toggleSelectMode();
    flow.selectAll([card, second]);
    expect(flow.selectMode).toBeTrue();
    expect(flow.bulkMoveHeading).toBe('Move 2 cards');
    flow.openBulkMove();
    expect(flow.bulkMoveOpen).toBeTrue();
    flow.confirmBulkMove('mine');
    expect(dispatched).not.toHaveBeenCalled();
    flow.confirmBulkMove('trade');
    expect(dispatched).toHaveBeenCalledOnceWith(
      CollectionActions.moveCards({
        collectionId: 'mine',
        targetCollectionId: 'trade',
        targetName: 'Trades',
        cardIds: ['a', 'b'],
        // No page is loaded here, so nothing was seen and the API would refuse.
        seen: ['a', 'b'].map(() => ({
          board: 'main' as const,
          quantity: 0,
          quantityFoil: 0,
          quantityEtched: 0,
        })),
        what: '2 cards',
      }),
    );
    expect(flow.bulkMoveOpen).toBeTrue();
    expect(flow.moveBusy).toBeTrue();
    expect(flow.selectedIds.size).toBe(2);
    flow.confirmBulkMove('trade');
    flow.closeBulkMove();
    expect(flow.bulkMoveOpen).toBeTrue();
    expect(dispatched).toHaveBeenCalledTimes(1);
    actions.next(
      CollectionActions.moveCardsFailure({
        collectionId: 'other',
        targetCollectionId: 'trade',
        error: 'Ignored',
      }),
    );
    expect(flow.moveBusy).toBeTrue();
    succeed();
    expect(flow.moveBusy).toBeFalse();
    expect(flow.bulkMoveOpen).toBeFalse();
    expect(flow.selectMode).toBeTrue();
    expect(flow.selectedIds.size).toBe(0);
    flow.selectAll([card]);
    succeed();
    expect(flow.isSelected(card)).toBeTrue();
  });
  it('keeps the chosen rows available after a failed move and cancellation', () => {
    flow.toggleSelectMode();
    flow.selectAll([card]);
    flow.openBulkMove();
    flow.confirmBulkMove('trade');
    expect(flow.moveError).toBe('');
    actions.next(
      CollectionActions.moveCardsFailure({
        collectionId: 'mine',
        targetCollectionId: 'trade',
        error: 'Not moved',
      }),
    );
    expect(flow.moveBusy).toBeFalse();
    expect(flow.bulkMoveOpen).toBeTrue();
    expect(flow.moveError).toBe('Not moved');
    flow.closeBulkMove();
    expect(flow.bulkMoveOpen).toBeFalse();
    expect(flow.isSelected(card)).toBeTrue();
    flow.openBulkMove();
    expect(flow.moveError).toBe('');
    flow.confirmBulkMove('trade');
    actions.next(
      CollectionActions.moveCardsFailure({
        collectionId: 'mine',
        targetCollectionId: 'trade',
        error: 'Please retry',
      }),
    );
    expect(flow.moveError).toBe('Please retry');
    flow.confirmBulkMove('trade');
    expect(flow.moveError).toBe('');
    succeed();
    expect(flow.selectedIds.size).toBe(0);
  });
  it('updates OnPush feedback while awaiting a move and on retryable failure', () => {
    const fixture = TestBed.createComponent(StatusParentComponent);
    const moves: CollectionMoveFlow = fixture.debugElement.query(By.directive(MoveStatusComponent))
      .componentInstance.moves;
    moves.bind('mine', close);
    moves.selectAll([card]);
    moves.openBulkMove();
    fixture.detectChanges();
    moves.confirmBulkMove('trade');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toBe('Moving');
    actions.next(
      CollectionActions.moveCardsFailure({
        collectionId: 'mine',
        targetCollectionId: 'trade',
        error: 'Selection unchanged',
      }),
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toBe('Selection unchanged');
  });
  it('sends the counts the grid drew for each selected row, in the order sent (#997)', () => {
    TestBed.inject(MockStore).setState({
      collection: {
        collections: [{ id: 'mine' }, target],
        activeCollection: { id: 'mine', cards: [card, { ...second, board: 'side' }] },
      },
    });
    flow.toggleSelectMode();
    flow.selectAll([second, card]);
    flow.openBulkMove();
    flow.confirmBulkMove('trade');
    const sent = dispatched.calls.mostRecent().args[0] as unknown as Record<string, unknown>;
    expect(sent['cardIds']).toEqual(['b', 'a']);
    expect(sent['seen']).toEqual([
      { board: 'side', quantity: 3, quantityFoil: 1, quantityEtched: 0 },
      { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 0 },
    ]);
  });
  it('keeps the counts from when the window opened, not ones read behind it (#997)', () => {
    const show = (quantity: number) =>
      TestBed.inject(MockStore).setState({
        collection: {
          collections: [{ id: 'mine' }, target],
          activeCollection: { id: 'mine', cards: [{ ...card, quantity }] },
        },
      });
    show(1);
    flow.toggleSelectMode();
    flow.selectAll([card]);
    flow.openBulkMove();
    show(7);
    flow.confirmBulkMove('trade');
    const sent = dispatched.calls.mostRecent().args[0] as unknown as {
      seen: { quantity: number }[];
    };
    expect(sent.seen.map((row) => row.quantity)).toEqual([1]);
  });

  it('marks only a changed-cards refusal as one to reload for (#997)', () => {
    const stale = () => (flow as unknown as { moveStale?: boolean }).moveStale;
    const fail = (more: object) =>
      actions.next(
        CollectionActions.moveCardsFailure({
          collectionId: 'mine',
          targetCollectionId: 'trade',
          error: 'Refused',
          ...more,
        }),
      );
    flow.selectAll([card]);
    flow.openBulkMove();
    flow.confirmBulkMove('trade');
    fail({ stale: true });
    expect(stale()).toBeTrue();
    flow.closeBulkMove();
    flow.openBulkMove();
    expect(stale()).toBeFalse();
    flow.confirmBulkMove('trade');
    fail({});
    expect(stale()).toBeFalse();
  });
  describe('card flights', () => {
    const image = 'data:image/svg+xml,%3Csvg%2F%3E';
    let animations: jasmine.Spy;
    let ghosts: HTMLElement[];
    let reduced: boolean;
    beforeEach(() => {
      reduced = document.documentElement.classList.contains('reduce-motion');
      document.documentElement.classList.remove('reduce-motion');
      spyOn(window, 'matchMedia').and.returnValue({ matches: false } as MediaQueryList);
      ghosts = [];
      animations = spyOn(Element.prototype, 'animate').and.callFake(function (this: HTMLElement) {
        ghosts.push(this);
        return {} as Animation;
      });
      const link = document.createElement('a');
      link.className = 'nav-link';
      link.href = '/collection';
      row.after(link);
      spyOn(link, 'getBoundingClientRect').and.returnValue(new DOMRect(20, 20, 80, 25));
    });
    afterEach(() => {
      document.documentElement.classList.toggle('reduce-motion', reduced);
      ghosts.forEach((g) => g.remove());
    });
    function tile(id: string, left: number, shown = true) {
      const wrap = document.createElement('div');
      wrap.className = 'card-wrap';
      wrap.dataset['cardId'] = id;
      const art = document.createElement('div');
      art.className = 'ct-art';
      // The tile's picture as app-tile-art draws it: loaded, or failed and kept out of sight.
      const host = document.createElement('app-tile-art');
      const img = document.createElement('img');
      img.src = image;
      img.classList.toggle('pending', !shown);
      Object.defineProperties(img, {
        complete: { value: true },
        naturalWidth: { value: shown ? 100 : 0 },
      });
      host.appendChild(img);
      art.appendChild(host);
      wrap.appendChild(art);
      row.after(wrap);
      spyOn(art, 'getBoundingClientRect').and.returnValue(new DOMRect(left, 220, 100, 70));
    }
    it('stages at most twelve visible cards at 70ms intervals without losing any from the move', fakeAsync(() => {
      const cards = Array.from({ length: 13 }, (_, i) => ({ ...card, id: 'visible' + i }));
      cards.forEach((entry, i) => tile(entry.id, 100 + i * 10));
      flow.selectAll([card, ...cards]);
      flow.confirmBulkMove('trade');
      succeed();
      expect(dispatched.calls.mostRecent().args[0].cardIds.length).toBe(14);
      tick(0);
      expect(ghosts.length).toBe(1);
      expect(ghosts[0].style.left).toBe('100px');
      expect(ghosts[0].style.backgroundImage).toContain(image);
      tick(69);
      expect(ghosts.length).toBe(1);
      tick(1);
      expect(ghosts.length).toBe(2);
      expect(ghosts[1].style.left).toBe('110px');
      tick(1000);
      expect(animations).toHaveBeenCalledTimes(12);
    }));
    it('flies the plain card shape for a tile whose picture failed', fakeAsync(() => {
      tile(card.id, 100, false);
      flow.selectAll([card]);
      flow.confirmBulkMove('trade');
      succeed();
      tick(0);
      expect(ghosts.length).toBe(1);
      expect(ghosts[0].style.backgroundImage).toBe('');
      expect(ghosts[0].style.backgroundColor).toBe('rgb(26, 23, 40)');
      tick(1000);
    }));
    it('skips flight if the destination link is hidden', fakeAsync(() => {
      tile(card.id, 140);
      row.parentElement!.querySelector('.nav-link')!.remove();
      flow.selectAll([card]);
      flow.confirmBulkMove('trade');
      succeed();
      tick(1000);
      expect(animations).not.toHaveBeenCalled();
    }));
    it('flies the selected printing using its art crop, then small and normal image fallbacks', () => {
      tile(card.id, 135);
      flow.confirmMove(card, 'trade');
      expect(animations).not.toHaveBeenCalled();
      expect(dispatched).toHaveBeenCalledOnceWith(
        CollectionActions.moveCard({
          collectionId: 'mine',
          cardId: 'a',
          targetName: 'Trades',
          cardName: 'Card',
          request: {
            targetCollectionId: 'trade',
            seen: { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 0 },
          },
        }),
      );
      const normal = { name: 'Bolt', imageUriNormal: image + '#normal' };
      const small = { ...normal, imageUriSmall: image + '#small' };
      const crop = { ...small, imageUriArtCrop: image + '#crop' };
      for (const details of [crop, small, normal]) {
        flow.confirmMove(
          { ...card, cardDetails: details as NonNullable<CollectionCardDto['cardDetails']> },
          'trade',
        );
      }
      expect(ghosts.map((g) => g.style.backgroundImage)).toEqual(
        ['crop', 'small', 'normal'].map((key) => 'url("' + image + '#' + key + '")'),
      );
    });
    it('lands an addition on the list header until its card row arrives', async () => {
      const pulse = jasmine.createSpy();
      const flight = { from: new DOMRect(68, 120, 60, 40), imageUrl: image };
      flow.flyIntoSideList(flight, 'waiting', pulse);
      expect(animations).not.toHaveBeenCalled();
      const header = document.createElement('div');
      header.className = 'side-list-header';
      row.after(header);
      spyOn(header, 'getBoundingClientRect').and.returnValue(new DOMRect(20, 20, 80, 25));
      flow.flyIntoSideList(flight, 'waiting', pulse);
      expect(ghosts.length).toBe(1);
      expect(ghosts[0].style.left).toBe('68px');
      expect(ghosts[0].style.backgroundImage).toContain(image);
      const animation = animations.calls.mostRecent().returnValue;
      animation.onfinish();
      await Promise.resolve();
      expect(pulse).not.toHaveBeenCalled();
      expect(ghosts[0].isConnected).toBeFalse();
    });
  });
  it('pulses only its own visible side-list row, including when motion is skipped', async () => {
    const pulse = jasmine.createSpy();
    const rect = spyOn(row, 'getBoundingClientRect');
    const run = () => flow.flyIntoSideList(undefined, 'bolt', pulse);
    rect.and.returnValue(new DOMRect(0, 0, 4, 5));
    run();
    rect.and.returnValue(new DOMRect(0, 0, 5, 4));
    run();
    rect.and.returnValue(new DOMRect(0, 0, 5, 5));
    flow.flyIntoSideList(undefined, 'other', pulse);
    expect(pulse).not.toHaveBeenCalled();
    run();
    expect(pulse).toHaveBeenCalledTimes(1);
    flow.flyIntoSideList({ from: new DOMRect(), imageUrl: null }, 'bolt', pulse);
    expect(pulse).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(pulse).toHaveBeenCalledTimes(2);
  });
});
