import { CardFilters } from './card-filters';

describe('CardFilters — what counts as filtering', () => {
  it('does not count a blank search as a filter', () => {
    const filters = new CardFilters();
    filters.query = '   ';
    expect(filters.hasAny).toBeFalse();
    filters.query = ' bolt ';
    expect(filters.hasAny).toBeTrue();
    expect(filters.hasFacets).toBeFalse();
  });

  it('counts a Set alone as a filter beyond the search', () => {
    const filters = new CardFilters();
    filters.selectSet('m10');
    expect(filters.hasFacets).toBeTrue();
    expect(filters.hasAny).toBeTrue();
    filters.selectSet(null);
    expect(filters.hasFacets).toBeFalse();
  });
});
