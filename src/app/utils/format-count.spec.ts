import { CurrencyPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { CollectionSelectBarComponent } from '../collection/collection-detail/collection-select-bar.component';
import { balanceCard, deckCards } from '../deck/deck-insights/deck-insights';
import { PriceGrouping } from '../deck/deck-insights/price-card';
import { DeckStats } from '../deck/deck-stats.service';
import { CardHistoryPanelComponent } from '../components/card-history-panel/card-history-panel.component';
import { describeDeletion } from '../components/confirm-dialog/describe-deletion';
import { deckExportOptions } from '../deck/deck-export-options';
import { DeckLegalityService } from '../deck/deck-legality.service';
import { importedNotice, importReview } from '../deck/deck-list/deck-import';
import { DeckPriceComponent } from '../deck/deck-price/deck-price.component';
import { formatCount } from './format-count';
import { CollectionImportRowDto } from '../models/collection-import.models';
import { DeckDetailDto } from '../services/deck-api.service';
import { queryNoticeOf } from '../store/collection/collection-failures';
import {
  importAssumedNote,
  importBulkLabel,
  importPageOptions,
  importRefusalNote,
} from './collection-import';
import { ImportRetry } from './import-retry';
import { selectionWords } from './seen-cards';

describe('thousands in display text', () => {
  it('groups every three digits, keeping small counts and zero', () => {
    expect([999, 1000, 1099, 1100, 1234, 9999, 10000, 1234567, 0].map(formatCount)).toEqual([
      '999',
      '1,000',
      '1,099',
      '1,100',
      '1,234',
      '9,999',
      '10,000',
      '1,234,567',
      '0',
    ]);
  });

  it('groups every finish in a history entry', () => {
    expect(CardHistoryPanelComponent.copies(1234, 2345, 3456)).toBe(
      '1,234 + 2,345 foil + 3,456 etched',
    );
  });

  it('groups the copy count in a delete confirmation', () => {
    expect(describeDeletion('collection', 1000)).toBe(
      'This collection and its 1,000 cards will be deleted. You can undo it for a few seconds afterwards.',
    );
  });

  it('groups both the tooltip and accessible price description', () => {
    const price = new DeckPriceComponent(new CurrencyPipe('en-US'));
    price.value = 1234;
    price.unpriced = 2345;
    expect(price.title).toBe('2,345 cards without a price');
    expect(price.label).toBe('$1,234.00, 2,345 cards without a price');
  });

  it('groups the export menu note', () => {
    expect(deckExportOptions(1000).find((o) => o.format === 'arena')?.notes).toEqual([
      'Leaves out the maybeboard (1,000 cards).',
    ]);
  });

  it('groups deck size for each format rule', () => {
    const service = new DeckLegalityService();
    for (const [legality, expected] of [
      [null, '1,234'],
      [{ minCards: 60 }, '1,234 (at least 60)'],
      [{ minCards: 100, maxCards: 100 }, '1,234 of 100'],
    ] as const) {
      expect(
        service.deckSize({ legality, legalityCheck: true } as unknown as DeckDetailDto, 1234).text,
      ).toBe(expected);
    }
  });

  it('groups both the import toast and open summary', () => {
    const issues = Array.from({ length: 1234 }, (_, line) => ({
      line: line + 1,
      text: 'Unknown',
      reason: 'unmatched',
    }));
    const deck = { name: 'Sample', cards: [{ quantity: 2345, quantityFoil: 0 }] } as DeckDetailDto;
    const result = { deck, issues, cardsResolved: 1, cardsTotal: 1235, unresolvedCards: [] };
    expect(importedNotice(result)).toBe('Imported “Sample”. 1,234 lines need a look.');
    expect(importReview(result).summary).toBe('2,345 cards added. 1,234 lines need a look.');
  });

  it('groups selection words and leaves ids alone', () => {
    const ids = new Set(Array.from({ length: 1234 }, (_, i) => String(i)));
    expect(selectionWords(ids, [], false)).toBe('1,234 cards');
  });

  it('groups a validation limit', () => {
    const err = new HttpErrorResponse({
      status: 400,
      error: { errors: { Query: ['maximum length of 1234'] } },
    });
    expect(queryNoticeOf(err)).toBe('The search can be at most 1,234 characters.');
  });

  it('groups import ranges and leaves their option values plain', () => {
    expect(importPageOptions(100123, 100).at(-1)).toEqual({
      value: '1001',
      label: '100,101–100,123',
    });
  });

  it('groups import buttons, finish notes and refusals', () => {
    expect(importBulkLabel(false, 1234)).toBe('Leave out 1,234');
    expect(importAssumedNote({ nonfoil: 1234, foil: 0, etched: 1000 })).toBe(
      'No finish given: 1,234 regular, 1,000 etched.',
    );
    expect(importRefusalNote({ lines: new Map(), unlisted: 1234 })).toBe(
      'Nothing imported. 1,234 more rows need a change. Import again to see them.',
    );
  });

  it('groups both counts in the live retry result', () => {
    const retry = new ImportRetry();
    const rows = [
      { line: 1, quantity: 1234 },
      { line: 2, quantity: 2345 },
    ] as CollectionImportRowDto[];
    retry.answered(rows, rows.slice(1));
    expect(retry.result()).toBe('1,234 cards loaded, 2,345 still missing');
    retry.reset();
  });

  it('groups the deck Insights note, subtype heading and ring names', () => {
    const stats = {
      total: 5000,
      curve: [],
      rarities: [],
      mostValuable: [{ label: 'Sol Ring', value: 2 }],
      unpriced: 1234,
      creatureSubtypes: [{ name: 'Elf', count: 2 }],
      creatureSubtypeCount: 1234,
      landSubtypes: [],
      manaPips: [{ color: 'G', count: 1234 }],
      manaProduction: [],
      tokensNeeded: [],
      emblemSources: [],
    } as unknown as DeckStats;
    const priced = { id: 'a', quantity: 1, quantityFoil: 0, cardDetails: { prices: { usd: 2 } } };
    const grouping = {
      mode: 'type',
      sections: [{ key: 'type-Artifact', label: 'Artifact', cards: [priced] }],
      commander: false,
    } as unknown as PriceGrouping;
    const cards = deckCards(stats, true, null!, null!, grouping);
    const card = (key: string) => cards.find((c) => c.key === key)!;
    // The note stands once, on the price card.
    expect(card('priceByGroup').note).toBe('1,234 cards have no price.');
    expect(card('mostValuable').note).toBeUndefined();
    expect(card('subtypes').title).toBe('Subtypes · Creature · top 5 of 1,234');
    expect(balanceCard(stats, new Set()).needed[0].name).toBe('Green, 1,234 needed, 100%');
  });

  it('groups the page size in Select all and the count of selected tiles', () => {
    const fixture = TestBed.createComponent(CollectionSelectBarComponent);
    fixture.componentRef.setInput('count', 1234);
    fixture.componentRef.setInput('total', 2345);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain('Select all 2,345');
    expect(text).toContain('1,234 selected');
    fixture.destroy();
  });
});
