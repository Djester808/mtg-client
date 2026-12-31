import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { CardActionsComponent } from './card-actions.component';
import { CollectionCardDto } from '../../models/card.models';
import { DeckActions } from '../../store/deck/deck.actions';

const row = (over: Partial<CollectionCardDto> = {}): CollectionCardDto =>
  ({
    id: 'row-1',
    oracleId: 'oracle-1',
    scryfallId: 'scry-1',
    quantity: 1,
    quantityFoil: 0,
    quantityEtched: 0,
    notes: null,
    addedAt: '',
    cardDetails: null,
    board: 'side',
    ...over,
  }) as CollectionCardDto;

describe('CardActionsComponent', () => {
  let fixture: ComponentFixture<CardActionsComponent>;
  let store: MockStore;
  let host: HTMLElement;

  const set = (inputs: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  };
  const main = () => host.querySelector<HTMLButtonElement>('.fc-add')!;
  const words = () => main().textContent!.trim();
  const minus = () => host.querySelector<HTMLButtonElement>('.fc-dec')!;
  const press = (el: HTMLElement) => getComputedStyle(el).pointerEvents;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CardActionsComponent],
      providers: [provideMockStore({ initialState: {} }), provideNoopAnimations()],
    }).compileComponents();
    fixture = TestBed.createComponent(CardActionsComponent);
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    host = fixture.nativeElement;
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    TestBed.resetTestingModule();
  });

  it('keeps the board picker and its focus when the chosen board holds the card', () => {
    set({ board: 'main', chooseBoard: true, row: null });
    const trigger = host.querySelector<HTMLButtonElement>('.board-row .asm-btn')!;
    trigger.focus();

    set({ board: 'side', row: row() });

    expect(host.querySelector('.board-row .asm-btn')).toBe(trigger);
    expect(document.activeElement).toBe(trigger);
    expect(trigger.textContent).toContain('Side');
  });

  it('names the finish the main button adds when more than one is held', () => {
    set({ board: 'main', row: row({ quantityFoil: 1 }) });
    expect(words()).toBe('Add regular to Main');

    set({ row: row() });
    expect(words()).toBe('Add to Main');
  });

  it('draws a removal in the danger style, not the accent', () => {
    set({ board: 'main', label: 'Remove from Deck', remove: true });
    // The colour is read at once, not part way through the fade between the two.
    main().style.transition = 'none';
    const removal = getComputedStyle(main()).backgroundColor;
    set({ label: '', remove: false });
    const add = getComputedStyle(main()).backgroundColor;

    expect(removal).not.toBe(add);
  });

  it('shows a check for a finished press, whichever way it went', () => {
    set({ board: 'main', done: true, remove: true, label: 'Removed' });
    expect(main().querySelector('i')!.classList.value).toBe('bi bi-check-lg');

    set({ remove: false, label: 'Added to Main' });
    expect(main().querySelector('i')!.classList.value).toBe('bi bi-check-lg');
  });

  it('ignores a pointer on minus and plus for 400 ms after a row appears', fakeAsync(() => {
    set({ board: 'main', row: null });
    set({ row: row() });
    const plus = host.querySelector<HTMLButtonElement>('.fc-inc')!;

    expect([press(minus()), press(plus)]).toEqual(['none', 'none']);
    expect(press(main())).toBe('auto');
    tick(399);
    fixture.detectChanges();
    expect(press(minus())).toBe('none');
    tick(1);
    fixture.detectChanges();
    expect([press(minus()), press(plus)]).toEqual(['auto', 'auto']);
  }));

  it('ignores a pointer on the main button for 400 ms after a finish row goes', fakeAsync(() => {
    set({ board: 'main', row: row({ quantityFoil: 1 }) });

    // One of two rows goes, and later the last.
    for (const next of [row(), null]) {
      set({ row: next });
      expect(press(main())).toBe('none');
      tick(399);
      fixture.detectChanges();
      expect(press(main())).toBe('none');
      tick(1);
      fixture.detectChanges();
      expect(press(main())).toBe('auto');
    }
  }));

  it('lets the keyboard step at once after a row appears', fakeAsync(() => {
    set({ board: 'main', deckId: 'deck-1', row: null });
    const held = row();
    set({ row: held });

    // A key press is a click with no pointer.
    minus().click();

    expect(store.dispatch).toHaveBeenCalledOnceWith(
      DeckActions.buildStep({ deckId: 'deck-1', row: held, delta: -1, finish: 'nonfoil' }),
    );
    tick(400);
  }));

  it('takes a pointer at once on a row the window opened with', () => {
    set({ board: 'main', row: row() });
    expect(press(minus())).toBe('auto');
  });
});
