import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { CardApiService } from './card-api.service';

describe('CardApiService catalog contracts', () => {
  let api: CardApiService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    api = TestBed.inject(CardApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it('preserves candidate filtering, zero mana bounds, paging and ranking', () => {
    api
      .getCandidates(
        'commander',
        '  elves  ',
        'all',
        {
          types: ['Creature', 'Artifact'],
          cmcMin: 0,
          cmcMax: 4,
          focus: ['tokens', 'draw'],
          rank: 'synergy',
        },
        12,
        24,
      )
      .subscribe((result) => expect(result.total).toBe(0));
    const req = http.expectOne((r) => r.url === '/api/cards/candidates');
    expect(req.request.method).toBe('GET');
    expect(
      Object.fromEntries(req.request.params.keys().map((k) => [k, req.request.params.get(k)])),
    ).toEqual({
      commanderOracleId: 'commander',
      scope: 'all',
      limit: '12',
      offset: '24',
      q: 'elves',
      types: 'Creature,Artifact',
      cmcMin: '0',
      cmcMax: '4',
      focus: 'tokens,draw',
      rank: 'synergy',
    });
    req.flush({ total: 0, cards: [] });
  });
  it('omits empty optional candidate filters', () => {
    api.getCandidates('commander', ' ', 'latest').subscribe();
    const req = http.expectOne((r) => r.url === '/api/cards/candidates');
    expect(req.request.params.keys().sort()).toEqual([
      'commanderOracleId',
      'limit',
      'offset',
      'scope',
    ]);
    req.flush({ total: 0, cards: [] });
  });
  it('keeps catalog search flags and paging intact', () => {
    api.searchCards('Elf', 20, 40, 'price', 'desc', true, true, true).subscribe();
    const req = http.expectOne((r) => r.url === '/api/cards/search');
    expect(req.request.params.get('q')).toBe('Elf');
    expect(req.request.params.get('offset')).toBe('40');
    expect(req.request.params.get('matchCase')).toBe('true');
    expect(req.request.params.get('matchWord')).toBe('true');
    expect(req.request.params.get('useRegex')).toBe('true');
    req.flush([]);
  });
  it('omits colorMode entirely from card and set searches without a mode', () => {
    api.searchCards('c:g').subscribe();
    api.getSets('c:g').subscribe();
    for (const path of ['search', 'sets']) {
      const req = http.expectOne((r) => r.url === '/api/cards/' + path);
      expect(req.request.params.has('colorMode')).withContext(path).toBeFalse();
      req.flush([]);
    }
  });
  it('sends the chosen colorMode with card and set searches', () => {
    api.searchCards('c:g', 20, 0, 'name', 'asc', false, false, false, 'exactly').subscribe();
    api.getSets('c:g', 'exactly').subscribe();
    for (const path of ['search', 'sets']) {
      const req = http.expectOne((r) => r.url === '/api/cards/' + path);
      expect(req.request.params.getAll('colorMode')).withContext(path).toEqual(['exactly']);
      req.flush([]);
    }
  });
  it('retains the card scanner request independently of gameplay', () => {
    api.identifyCard('test-image').subscribe();
    const req = http.expectOne('/api/vision/identify-card');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ imageBase64: 'test-image' });
    req.flush({ verified: false, error: 'No card found' });
  });
});
