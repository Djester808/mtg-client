import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Actions } from '@ngrx/effects';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { NEVER, of } from 'rxjs';
import { CardSearchPanelComponent } from './card-search-panel.component';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { DeckActions } from '../../store/deck/deck.actions';
import { CardDto, CollectionCardDto } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';

/** The card window as Add cards draws it (MtgEngine#1156). */
describe('CardSearchPanelComponent — the card window in a deck', () => {
  let fixture: ComponentFixture<CardSearchPanelComponent>;
  let component: CardSearchPanelComponent;
  let store: MockStore;

  const card = makeCard({ oracleId: 'oracle-s', name: 'Signet' });
  const held: CollectionCardDto = {
    id: 'row-1',
    oracleId: 'oracle-s',
    scryfallId: 'scry-s',
    quantity: 1,
    quantityFoil: 0,
    quantityEtched: 0,
    board: 'main',
    cardDetails: card,
  } as CollectionCardDto;

  const q = <T extends Element = HTMLElement>(selector: string) =>
    document.querySelector<T>('.card-modal ' + selector)!;
  const main = () => q<HTMLButtonElement>('app-card-actions .fc-add');

  function show(inputs: Partial<CardSearchPanelComponent> = {}): void {
    const all: Partial<CardSearchPanelComponent> = {
      isDeckContext: true,
      deckId: 'deck-1',
      ruleBoard: 'main',
      previewCard: card,
      previewScryfallId: 'scry-s',
      ...inputs,
    };
    for (const [name, value] of Object.entries(all))
      (component as unknown as Record<string, unknown>)[name] = value;
    fixture.detectChanges();
  }

  beforeEach(async () => {
    const api = jasmine.createSpyObj<CardApiService>('CardApiService', [
      'searchCards',
      'getSets',
      'getCardRulings',
    ]);
    api.searchCards.and.returnValue(of([]));
    api.getSets.and.returnValue(of([]));
    api.getCardRulings.and.returnValue(of([]));
    const printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get', 'failure']);
    printings.cached.and.returnValue(null);
    printings.get.and.returnValue(of([]));
    await TestBed.configureTestingModule({
      imports: [CardSearchPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideRouter([]),
        provideMockStore({ initialState: {} }),
        { provide: CardApiService, useValue: api },
        { provide: PrintingsService, useValue: printings },
        { provide: Actions, useValue: new Actions(NEVER) },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CardSearchPanelComponent);
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    document.body.appendChild(fixture.nativeElement);
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    TestBed.resetTestingModule();
  });

  it('asks for the board chosen in the window', () => {
    const chosen: string[] = [];
    component.boardChange.subscribe((b) => chosen.push(b));
    show();

    q<HTMLButtonElement>('.board-row .asm-btn').click();
    fixture.detectChanges();
    Array.from(document.querySelectorAll<HTMLElement>('[role=option]'))
      .find((o) => o.textContent!.trim() === 'Side')!
      .click();

    expect(chosen).toEqual(['side']);
  });

  it('adds to the row the chosen board holds, not as a new card', () => {
    const added: unknown[] = [];
    component.cardAdd.subscribe((e) => added.push(e));
    show({ deckCards: [held] });

    main().click();

    expect(store.dispatch).toHaveBeenCalledOnceWith(
      DeckActions.buildStep({ deckId: 'deck-1', row: held, delta: 1, finish: 'nonfoil' }),
    );
    expect(added).toEqual([]);
  });

  it('makes the card the commander from the main button', () => {
    const added: { oracleId: string }[] = [];
    component.cardAdd.subscribe((e) => added.push(e));
    show({ commanderFilter: true });

    expect(main().textContent!.trim()).toBe('Make commander');
    main().click();

    expect(added.map((e) => e.oracleId)).toEqual(['oracle-s']);
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('warns about a card at its copy limit and still offers its row and the add', () => {
    show({
      deckCards: [held],
      ruleDeck: { cards: [held], format: 'commander', commanderOracleId: null },
    });

    expect(q('.rule-reason').textContent).toContain('Limit reached');
    expect(q('app-card-actions .fc-dec')).not.toBeNull();
    expect(main().getAttribute('aria-disabled')).toBeNull();
    expect(main().textContent!.trim()).toBe('Add to Main');
  });

  it('says Checking on the fit button while it runs, without changing its width', () => {
    show({ commanderCard: makeCard({ oracleId: 'oracle-c', name: 'Chief' }) });
    const fit = () => q<HTMLButtonElement>('.modal-title-actions .modal-title-btn');
    const width = fit().getBoundingClientRect().width;

    fit().click();
    fixture.detectChanges();

    expect(fit().textContent!.trim()).toBe('Checking…');
    expect(fit().getBoundingClientRect().width).toBe(width);
  });

  // The window is sideways for a touch screen on its side, and there the slot under the title
  // is beside the name. A desktop window of that shape keeps it over the picture. The pointer is
  // set here: GitHub's Chrome has none that hovers, a desktop's has one.
  for (const [pointer, isTouch, slot] of [
    ['touch', true, 'modal-side-actions'],
    ['mouse', false, 'modal-art-col'],
  ] as const)
    describe(`the fit answer’s place, ${pointer}`, () => {
      const answers = () => Array.from(document.querySelectorAll('.card-modal .fit-result'));
      const place = () =>
        answers()[0].closest('.modal-side-actions, .modal-art-col, .modal-info-col')!.className;
      const largeText = async (on: boolean) => {
        document.documentElement.toggleAttribute('data-large-text', on);
        // The attribute is watched: its change arrives after this task.
        await new Promise((done) => setTimeout(done));
        fixture.detectChanges();
      };

      beforeEach(() => {
        Object.assign(TestBed.inject(BreakpointsService), {
          // A phone on its side, or a small tablet: the navbar is collapsed.
          isPhone: signal(false),
          isNavCollapsed: signal(true),
          isShortLandscape: signal(true),
          isTouch: signal(isTouch),
        });
        fixture = TestBed.createComponent(CardSearchPanelComponent);
        component = fixture.componentInstance;
        document.body.appendChild(fixture.nativeElement);
        show({ commanderCard: makeCard({ oracleId: 'oracle-c', name: 'Chief' }) });
      });

      afterEach(() => {
        document.documentElement.removeAttribute('data-large-text');
        fixture.nativeElement.remove();
      });

      it('is under the title at large text, and moves back at normal text', async () => {
        expect([answers().length, place()]).toEqual([1, 'modal-info-col']);

        await largeText(true);
        expect([answers().length, place()]).toEqual([1, slot]);
        // First in its slot: before the picture, or before the controls beside the name.
        expect(answers()[0].previousElementSibling).toBeNull();

        await largeText(false);
        expect([answers().length, place()]).toEqual([1, 'modal-info-col']);
      });
    });

  it('gives a failed fit check its reason with no score, and offers the check again', () => {
    const commanderCard: CardDto = makeCard({ oracleId: 'oracle-c', name: 'Chief' });
    component.results = [card];
    show({ commanderCard, isOpen: true });

    component.setSynergyScore('oracle-s', {
      score: null,
      reason: 'The AI service did not answer.',
    });
    fixture.detectChanges();

    expect(q('.fit-result').textContent!.trim()).toBe('The AI service did not answer.');
    const panel: HTMLElement = fixture.nativeElement;
    expect(panel.querySelector('.fit-score')).toBeNull();
    expect(panel.querySelector('.fit-btn')).not.toBeNull();
    expect(panel.querySelector('.fit-reason')!.textContent!.trim()).toBe(
      'The AI service did not answer.',
    );
  });
});
