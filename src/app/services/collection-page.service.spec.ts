import { fakeAsync, tick } from '@angular/core/testing';
import { CollectionPageService } from './collection-page.service';
import { CollectionQueryState } from './collection-query-state';
import { CollectionDetailDto } from '../models/collection.models';
import { EMPTY_FILTER } from '../models/card-filters';
describe('Server collection paging', () => {
  function fixture(page = 1, total = 205): CollectionDetailDto {
    return {
      id: 'owned',
      cards: [{ id: 'row' }],
      pageData: { page, pageSize: 100, total, totalRows: 205 },
    } as CollectionDetailDto;
  }
  it('ends updating after failure and retries the same filter', fakeAsync(() => {
    const queries = new CollectionQueryState(),
      service = new CollectionPageService(queries),
      refresh = jasmine.createSpy();
    service.bind('owned', refresh);
    const col = fixture();
    service.rows(col, queries.from(EMPTY_FILTER, false));
    const query = queries.from({ ...EMPTY_FILTER, finish: 'foil' }, false);
    service.rows(col, query);
    service.fail();
    expect(service.pending).toBeTrue();
    expect(service.failed).toBeFalse();
    tick(180);

    service.fail();
    expect(service.pending).toBeFalse();
    expect(service.failed).toBeTrue();
    service.retry();
    expect(service.pending).toBeTrue();
    expect(service.failed).toBeFalse();
    tick(180);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(queries.get('owned')).toEqual(query);
    service.rows(fixture(), query);
    expect(service.pending).toBeFalse();
    service.destroy();
  }));
  it('stays failed, with its reason, through an edit in place until a page is read', fakeAsync(() => {
    const queries = new CollectionQueryState(),
      service = new CollectionPageService(queries);
    service.bind('owned', () => undefined);
    service.rows(fixture(), queries.from(EMPTY_FILTER, false));
    const query = queries.from({ ...EMPTY_FILTER, finish: 'foil' }, false);
    service.rows(fixture(), query);
    tick(180);
    service.fail('The server had a fault. Try again in a moment.');
    // A count changed on a tile rebuilds the page data from the same old rows.
    service.rows(fixture(), query);
    expect(service.failed).toBe('The server had a fault. Try again in a moment.');
    expect(service.hold).toBe('failed');
    service.rows(fixture(), query);
    service.loaded();
    expect(service.failed).toBeFalse();
    expect(service.hold).toBe('');
    service.destroy();
  }));
  it('keeps the hold when an older page arrives during the wait for a newer one', fakeAsync(() => {
    const queries = new CollectionQueryState(),
      service = new CollectionPageService(queries);
    service.bind('owned', () => undefined);
    service.rows(fixture(), queries.from(EMPTY_FILTER, false));
    service.rows(fixture(), queries.from({ ...EMPTY_FILTER, finish: 'foil' }, false));
    service.loaded();
    expect(service.hold).toBe('loading');
    tick(180);
    service.loaded();
    expect(service.hold).toBe('');
    service.destroy();
  }));
  it('names the page of the cards shown when the next one fails', fakeAsync(() => {
    const queries = new CollectionQueryState(),
      service = new CollectionPageService(queries);
    service.bind('owned', () => undefined);
    service.rows(fixture(), queries.from(EMPTY_FILTER, false));
    service.go(1);
    expect(service.index).toBe(1);
    tick(180);
    service.fail();
    expect(service.index).toBe(0);
    // Try again still asks for the page that was wanted.
    expect(queries.get('owned').page).toBe(2);
    service.destroy();
  }));
  it('counts a failure with an empty reason as a failure', fakeAsync(() => {
    const queries = new CollectionQueryState(),
      service = new CollectionPageService(queries);
    service.bind('owned', () => undefined);
    service.retry();
    tick(180);
    service.fail('');
    expect(service.failed).toBeTrue();
    expect(service.hold).toBe('failed');
    service.destroy();
  }));
  it('refreshes the first page with a restored mana filter', fakeAsync(() => {
    const queries = new CollectionQueryState();
    const service = new CollectionPageService(queries);
    const refresh = jasmine.createSpy();
    service.bind('owned', refresh);
    const request = queries.from({ ...EMPTY_FILTER, cmc: '6+' }, false);
    queries.set('owned', request);
    service.rows(fixture(), queries.get('owned'));
    tick(180);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(queries.get('owned').cmc).toBe('6+');
    service.destroy();
  }));
  it('resets paging and pending refresh when rebound to a different collection', fakeAsync(() => {
    const queries = new CollectionQueryState();
    const service = new CollectionPageService(queries);
    const first = jasmine.createSpy();
    const second = jasmine.createSpy();
    service.bind('first', first);
    service.rows(fixture(3), queries.from(EMPTY_FILTER, false));
    service.go(1);
    service.bind('second', second);
    tick(180);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    expect(service.index).toBe(0);
    expect(service.total).toBe(0);
    service.rows(fixture(), queries.from(EMPTY_FILTER, false));
    expect(queries.get('second').page).toBe(1);
    service.destroy();
  }));
  it('keeps only the returned page, requests the next page and retains query on refresh', fakeAsync(() => {
    const queries = new CollectionQueryState(),
      service = new CollectionPageService(queries),
      refresh = jasmine.createSpy();
    service.bind('owned', refresh);
    const request = queries.from(EMPTY_FILTER, false),
      col = fixture();
    expect(service.rows(col, request)).toBe(col.cards);
    expect(service.total).toBe(205);
    expect(service.pages).toBe(3);
    service.go(2);
    tick(180);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(queries.get('owned').page).toBe(3);
    expect(service.rows(fixture(3), request).length).toBe(1);
    expect(service.index).toBe(2);
    service.destroy();
  }));
  it('debounces full regex queries, resets page and cancels pending work on exit', fakeAsync(() => {
    const queries = new CollectionQueryState(),
      service = new CollectionPageService(queries),
      refresh = jasmine.createSpy();
    service.bind('owned', refresh);
    service.rows(fixture(), queries.from(EMPTY_FILTER, false));
    service.go(2);
    tick(180);
    refresh.calls.reset();
    service.rows(
      fixture(3),
      queries.from({ ...EMPTY_FILTER, query: '(?<=Card )204$', regex: true }, false),
    );
    tick(180);
    expect(queries.get('owned').page).toBe(1);
    expect(queries.get('owned').regex).toBeTrue();
    expect(refresh).toHaveBeenCalledTimes(1);
    service.go(1);
    service.destroy();
    tick(180);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(queries.get('other').page).toBe(1);
  }));
});
