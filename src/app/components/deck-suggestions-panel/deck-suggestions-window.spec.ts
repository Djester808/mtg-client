import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';
import { DeckSuggestionsPanelComponent } from './deck-suggestions-panel.component';
import { DeckApiService, DeckDetailDto } from '../../services/deck-api.service';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { CollectionCardDto } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';

/** The card window as a suggestion draws it: what a press leaves on screen (MtgEngine#1156). */
describe('DeckSuggestionsPanelComponent — the card window', () => {
  let fixture: ComponentFixture<DeckSuggestionsPanelComponent>;
  let component: DeckSuggestionsPanelComponent;

  const card = makeCard({ oracleId: 'oracle-s', name: 'Signet' });
  const pick = { card, name: card.name, scryfallId: 'scry-s', score: 80, reason: 'Ramp' };
  const row = (over: Partial<CollectionCardDto> = {}) =>
    ({
      id: 'row-1',
      oracleId: 'oracle-s',
      scryfallId: 'scry-s',
      quantity: 1,
      quantityFoil: 0,
      quantityEtched: 0,
      board: 'side',
      cardDetails: card,
      ...over,
    }) as CollectionCardDto;
  const deck = (cards: CollectionCardDto[]) =>
    ({ id: 'deck-1', name: 'Deck', format: null, cards }) as unknown as DeckDetailDto;

  const q = <T extends Element = HTMLElement>(selector: string) =>
    document.querySelector<T>('.card-modal app-card-actions ' + selector)!;
  const shown = () => ({
    board: q('.board-row > span:last-child').textContent!.trim(),
    button: q('.fc-add').textContent!.trim(),
    icon: q('.fc-add i').className,
  });

  function open(cards: CollectionCardDto[]): void {
    fixture.componentRef.setInput('deck', deck(cards));
    component.selectedSuggestion = pick;
    fixture.detectChanges();
  }

  beforeEach(async () => {
    const printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get', 'failure']);
    printings.cached.and.returnValue(null);
    printings.get.and.returnValue(of([]));
    const cards = jasmine.createSpyObj<CardApiService>('CardApiService', ['getCardRulings']);
    cards.getCardRulings.and.returnValue(of([]));
    await TestBed.configureTestingModule({
      imports: [DeckSuggestionsPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideRouter([]),
        provideMockStore({ initialState: {} }),
        { provide: DeckApiService, useValue: {} },
        { provide: CardApiService, useValue: cards },
        { provide: PrintingsService, useValue: printings },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DeckSuggestionsPanelComponent);
    component = fixture.componentInstance;
    document.body.appendChild(fixture.nativeElement);
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    TestBed.resetTestingModule();
  });

  it('keeps the board and shows a check while a removal closes the window', () => {
    const removed: string[] = [];
    component.cardRemove.subscribe((id) => removed.push(id));
    open([row()]);
    expect(shown().board).toBe('Side');

    q<HTMLButtonElement>('.fc-add').click();
    fixture.componentRef.setInput('deck', deck([]));
    fixture.detectChanges();

    expect(removed).toEqual(['oracle-s']);
    expect(shown()).toEqual({ board: 'Side', button: 'Removed', icon: 'bi bi-check-lg' });
  });

  it('keeps the board and shows a check while an add closes the window', () => {
    open([]);

    q<HTMLButtonElement>('.fc-add').click();
    fixture.componentRef.setInput('deck', deck([row({ board: 'main' })]));
    fixture.detectChanges();

    expect(shown()).toEqual({ board: 'Main', button: 'Added to Main', icon: 'bi bi-check-lg' });
  });

  it('says how many copies a removal takes out', () => {
    open([row({ quantity: 2, quantityFoil: 1 })]);
    expect(shown().button).toBe('Remove all 3');
  });

  it('names a single copy’s removal', () => {
    open([row()]);
    expect(shown().button).toBe('Remove from Deck');
  });
});
