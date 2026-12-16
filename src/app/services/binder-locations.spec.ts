import { CardFilters } from '../models/card-filters';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BinderLocations } from './binder-locations';
import { StorageLocationsService } from './storage-locations.service';
import { CardGridFilterService } from './card-grid-filter.service';
import { CollectionQueryState } from './collection-query-state';
import { CollectionCardDto } from '../models/collection.models';

describe('Location filters in a binder', () => {
  const row = (
    id: string,
    storageLocationId: string | null,
    language = 'en',
  ): CollectionCardDto => ({
    id,
    storageLocationId,
    language,
    quantity: 1,
    quantityFoil: 0,
    oracleId: 'same',
    cardDetails: null,
    scryfallId: null,
    board: 'main',
    notes: null,
    addedAt: '',
  });
  const rows = [row('b', 'binder'), row('d', 'deck'), row('n', null), row('j', 'binder', 'ja')];
  let filters: CardFilters;
  beforeEach(() => {
    filters = new CardFilters();
  });
  it('filters local rows by box then No location without stale memo hits', () => {
    expect(filters.location).toBe('');
    expect(filters.hasAny).toBeFalse();
    const rules = new CardGridFilterService();
    filters.location = 'binder';
    const visible = () => rules.apply(rows, filters.toState()).map((c) => c.id);
    expect(visible()).toEqual(['b', 'j']);
    filters.location = 'none';
    expect(visible()).toEqual(['n']);
    filters.location = 'deck';
    expect(visible()).toEqual(['d']);
    filters.location = 'gone';
    expect(visible()).toEqual([]);
    filters.clearFilters();
    expect(visible().length).toBe(4);
  });
  it('puts the location on a paged request and removes it on clear without resetting sort', () => {
    filters.location = 'none';
    filters.sort = 'quantity';
    const page = () => new CollectionQueryState().from(filters.toState(), true);
    expect(filters.hasAny).toBeTrue();
    expect(page()).toEqual(jasmine.objectContaining({ location: 'none', groupSameCard: true }));
    filters.location = 'binder';
    expect(page()).toEqual(jasmine.objectContaining({ location: 'binder' }));
    filters.clearFilters();
    expect(filters.location).toBe('');
    expect(filters.hasAny).toBeFalse();
    expect(page().sort).toBe('quantity');
    expect(JSON.stringify(page())).not.toContain('location');
  });
  it('intersects the selected location and language', () => {
    filters.location = 'binder';
    filters.language = 'en';
    expect(new CardGridFilterService().apply(rows, filters.toState()).map((c) => c.id)).toEqual([
      'b',
    ]);
  });
  describe('owner catalog', () => {
    let boxes: BinderLocations;
    const list = signal([
      { id: 'deck', name: 'Casual decks' },
      { id: 'binder', name: 'Trade binder' },
    ]);
    const load = jasmine.createSpy('load');
    beforeEach(() => {
      list.set([
        { id: 'deck', name: 'Casual decks' },
        { id: 'binder', name: 'Trade binder' },
      ]);
      load.calls.reset();
      TestBed.configureTestingModule({
        providers: [
          BinderLocations,
          { provide: StorageLocationsService, useValue: { list, load } },
        ],
      });
      boxes = TestBed.inject(BinderLocations);
    });
    it('waits for a private binder before requesting names, refreshes on open', () => {
      boxes.load();
      expect(load).not.toHaveBeenCalled();
      expect(boxes.options().map((item) => item.value)).toEqual(['', 'none']);
      boxes.enabled.set(true);
      boxes.load();
      expect(load).toHaveBeenCalledOnceWith(true);
      expect(boxes.options()).toEqual([
        { value: '', label: 'Any location' },
        { value: 'none', label: 'No location' },
        { value: 'deck', label: 'Casual decks' },
        { value: 'binder', label: 'Trade binder' },
      ]);
      expect(boxes.label('deck')).toBe('Casual decks');
      expect(boxes.label('binder')).toBe('Trade binder');
      expect(boxes.label('gone')).toBe('Location unavailable');
      expect(boxes.label('none')).toBe('No location');
    });
    it('keeps reserved labels distinct from real names', () => {
      list.set([
        { id: 'a', name: 'No location' },
        { id: 'b', name: 'Any location' },
        { id: 'c', name: 'Location unavailable' },
      ]);
      boxes.enabled.set(true);
      boxes.load();
      expect(boxes.label('a')).toBe('No location (saved)');
      expect(boxes.label('b')).toBe('Any location (saved)');
      expect(boxes.label('c')).toBe('Location unavailable (saved)');
    });
    it('orders by catalog, preserves sort inside each group and counts all finishes', () => {
      boxes.enabled.set(true);
      boxes.load();
      const cards = [{ ...rows[3], quantityFoil: 2, quantityEtched: 1 }, ...rows.slice(0, 3)];
      const groups = boxes.sections(cards);
      expect(groups.map((g) => [g.key, g.label, g.totalCount])).toEqual([
        ['deck', 'Casual decks', 1],
        ['binder', 'Trade binder', 5],
        ['none', 'No location', 1],
      ]);
      expect(groups[1].cards.map((c) => c.id)).toEqual(['j', 'b']);
      expect(boxes.sections(cards)).toBe(groups);
      expect(boxes.sections([])).toEqual([]);
      expect(boxes.sections([row('x', 'binder')]).map((g) => g.key)).toEqual(['binder']);
    });
    it('keeps unknown ids separate while loading and responds to fresh names on identical rows', () => {
      const groups = boxes.sections(rows);
      expect(groups.map((g) => g.label)).toEqual([
        'Location unavailable',
        'Location unavailable',
        'No location',
      ]);
      expect(groups.map((g) => g.key)).toEqual(['binder', 'deck', 'none']);
      boxes.enabled.set(true);
      boxes.load();
      expect(boxes.sections(rows)[0].label).toBe('Casual decks');
      list.set([{ id: 'binder', name: 'Red binder' }]);
      expect(boxes.sections(rows).map((g) => g.label)).toEqual([
        'Red binder',
        'Location unavailable',
        'No location',
      ]);
    });
  });
});
