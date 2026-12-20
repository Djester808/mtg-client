import { Subject, of } from 'rxjs';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DeckSuggestionsPanelComponent } from './deck-suggestions-panel.component';
import { DeckApiService, DeckDetailDto } from '../../services/deck-api.service';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { makeCard } from '../../testing/test-factories';

/**
 * The empty state is the whole panel until Generate has run, and Generate itself lives on
 * the commander bar — which only a deck with a commander has. Told to "click Generate", a
 * commanderless deck pointed at a button that was not on screen, with no way out of the
 * panel; these cover what each case now offers instead.
 */
function makeDeck(overrides: Partial<DeckDetailDto> = {}): DeckDetailDto {
  return {
    id: 'deck-1',
    name: 'Chief of the Wilds',
    coverUri: null,
    format: 'commander',
    commanderOracleId: null,
    tags: [],
    notes: null,
    isPublished: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    cards: [],
    ...overrides,
  };
}

describe('DeckSuggestionsPanelComponent — empty state', () => {
  let fixture: ComponentFixture<DeckSuggestionsPanelComponent>;
  let component: DeckSuggestionsPanelComponent;

  const text = () =>
    (fixture.nativeElement.querySelector('.sugg-empty') as HTMLElement).textContent?.replace(
      /\s+/g,
      ' ',
    ) ?? '';
  const emptyButton = () =>
    fixture.nativeElement.querySelector('.sugg-empty .sugg-empty-btn') as HTMLButtonElement | null;

  /** The button wears the page's primary-action class, not a look of its own. */
  const emptyButtonIsPagePrimary = () => emptyButton()?.classList.contains('add-btn-primary');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DeckSuggestionsPanelComponent],
      providers: [
        // The full list staggers its rows in; the dialog test renders it.
        provideNoopAnimations(),
        {
          provide: DeckApiService,
          useValue: jasmine.createSpyObj<DeckApiService>('DeckApiService', [
            'getSuggestionsStream',
          ]),
        },
        {
          provide: CardApiService,
          useValue: jasmine.createSpyObj<CardApiService>('CardApiService', [
            'searchCards',
            'getCandidates',
          ]),
        },
        {
          provide: PrintingsService,
          useValue: jasmine.createSpyObj<PrintingsService>('PrintingsService', ['get']),
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DeckSuggestionsPanelComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('replaces an in-flight pool request when its filter changes', () => {
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    const oldPage = new Subject<any>();
    api.getCandidates.and.returnValues(oldPage, of({ cards: [], total: 0 }));
    component.commanderCard = makeCard();
    component.openMore(component.categories[0]);
    expect(oldPage.observed).toBeTrue();
    component.onMoreQuerySearch('new query');
    expect(oldPage.observed).toBeFalse();
    expect(api.getCandidates).toHaveBeenCalledTimes(2);
    expect(api.getCandidates.calls.mostRecent().args[1]).toBe('new query');
    expect(component.moreCards).toEqual([]);
    component.closeMore();
    fixture.destroy();
  });

  // MtgEngine#92: the full list opens over the page, so it is a dialog a keyboard can use.
  it('opens the full list as a labelled dialog with focus inside, and Escape closes it', () => {
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    api.getCandidates.and.returnValue(of({ cards: [], total: 0 }));
    component.deck = makeDeck();
    component.commanderCard = makeCard();
    fixture.detectChanges();
    component.openMore(component.categories[0]);
    fixture.detectChanges();

    const dialog = document.querySelector<HTMLElement>('.sugg-more-modal')!;
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(
      document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent!.trim(),
    ).toBe(component.categories[0].label);
    expect(dialog.contains(document.activeElement)).toBeTrue();
    expect(dialog.querySelector('.sugg-more-close')!.getAttribute('aria-label')).toBe('Close');
    const chips = Array.from(dialog.querySelectorAll('.sugg-chip'));
    expect(chips.length).toBeGreaterThan(0);
    expect(chips.every((c) => c.hasAttribute('aria-pressed'))).toBeTrue();

    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    expect(component.moreCategory).toBeNull();
    expect(document.querySelector('.sugg-more-modal')).toBeNull();
    fixture.destroy();
  });

  it('points at Generate only when the commander bar that carries it is on screen', () => {
    component.deck = makeDeck();
    component.commanderCard = makeCard({ name: 'Chief of the Wilds' });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.sugg-generate-btn')).toBeTruthy();
    expect(text()).toContain('Generate');
    expect(emptyButton()).toBeNull();
  });

  it('offers a way to pick a commander when the deck has none', () => {
    component.deck = makeDeck();
    component.commanderCard = null;
    fixture.detectChanges();

    expect(text()).not.toContain('Click Generate');
    const btn = emptyButton();
    expect(btn).toBeTruthy();
    expect(emptyButtonIsPagePrimary())
      .withContext('same button vocabulary as "+ Add Cards" on this page')
      .toBeTrue();
    expect(btn!.textContent).toContain('Choose a Commander');
  });

  it('the commander button asks the deck page to open the picker', () => {
    component.deck = makeDeck();
    component.commanderCard = null;
    fixture.detectChanges();
    const asked = jasmine.createSpy('commanderRequested');
    component.commanderRequested.subscribe(asked);

    emptyButton()!.click();

    expect(asked).toHaveBeenCalled();
  });

  it('says suggestions are Commander-only on a deck of another format, with no button', () => {
    component.deck = makeDeck({ format: 'standard' });
    component.commanderCard = null;
    fixture.detectChanges();

    expect(component.isCommanderDeck).toBeFalse();
    expect(text()).toContain('Commander-only');
    expect(emptyButton()).toBeNull();
  });

  it('gives each category header its accent and that accent at 15% for the count chip', () => {
    component.deck = makeDeck();
    component.suggestions = { latestSet: [], topSynergy: [], gameChangers: [] };
    fixture.detectChanges();

    const headers = Array.from(
      fixture.nativeElement.querySelectorAll('.sugg-cat-header'),
    ) as HTMLElement[];
    expect(headers.length).toBe(3);
    for (const header of headers) {
      const hex = header.style.getPropertyValue('--accent').trim();
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      expect(header.style.getPropertyValue('--cat-tint').trim()).toBe(`rgb(${r} ${g} ${b} / 15%)`);
    }
  });
});
