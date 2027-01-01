import { ActivatedRoute, Router } from '@angular/router';
import { keptAddress } from './kept-address';

describe('Kept address', () => {
  it('writes the address as it was when asked, over whatever is there', () => {
    const navigate = jasmine.createSpy('navigate');
    const route = { snapshot: { queryParams: { rarity: 'rare' } } };
    const restore = keptAddress(
      { navigate } as unknown as Router,
      route as unknown as ActivatedRoute,
    );
    route.snapshot = { queryParams: { rarity: '' } };
    expect(navigate).not.toHaveBeenCalled();
    restore();
    expect(navigate).toHaveBeenCalledOnceWith([], {
      relativeTo: route as unknown as ActivatedRoute,
      queryParams: { rarity: 'rare' },
      replaceUrl: true,
    });
  });
});
