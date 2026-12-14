import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { SafetyApiService } from './safety-api.service';

describe('SafetyApiService (MtgEngine#139)', () => {
  let api: SafetyApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    api = TestBed.inject(SafetyApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('escapes a username so it cannot reach another route', () => {
    api.block('a/../b c').subscribe();
    const req = http.expectOne('/api/safety/blocks/a%2F..%2Fb%20c');
    expect(req.request.method).toBe('PUT');
    req.flush(null);
    api.unblock('a/b').subscribe();
    expect(http.expectOne('/api/safety/blocks/a%2Fb').request.method).toBe('DELETE');
  });

  it('reads both lists from their own endpoints', () => {
    let blocks: unknown, hidden: unknown;
    api.blocks().subscribe((b) => (blocks = b));
    api.hidden().subscribe((h) => (hidden = h));
    http.expectOne({ method: 'GET', url: '/api/safety/blocks' }).flush([{ username: 'x' }]);
    http.expectOne({ method: 'GET', url: '/api/safety/hidden' }).flush([{ id: 'h' }]);
    expect(blocks).toEqual([{ username: 'x' }]);
    expect(hidden).toEqual([{ id: 'h' }]);
  });

  it('hides and shows again by kind and id', () => {
    api.hide('Post', 'p-1').subscribe();
    expect(http.expectOne('/api/safety/hidden/Post/p-1').request.method).toBe('PUT');
    api.unhide('Comment', 'c-1').subscribe();
    expect(http.expectOne('/api/safety/hidden/Comment/c-1').request.method).toBe('DELETE');
  });
});
