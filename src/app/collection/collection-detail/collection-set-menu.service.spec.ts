import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { CardApiService } from '../../services/card-api.service';
import { CollectionSetMenuService } from './collection-set-menu.service';

describe('CollectionSetMenuService', () => {
  it('shares the menu catalogue with charts, keeping the code until the name arrives', () => {
    const sets = new Subject<{ code: string; name: string }[]>();
    const getSets = jasmine.createSpy().and.returnValue(sets);
    TestBed.configureTestingModule({
      providers: [CollectionSetMenuService, { provide: CardApiService, useValue: { getSets } }],
    });
    const service = TestBed.inject(CollectionSetMenuService);
    expect(service.name('MH3')).toBe('MH3');
    sets.next([{ code: 'mh3', name: 'Modern Horizons 3' }]);
    expect(service.options([{ value: 'mh3', label: 'MH3' }])[0].label).toBe(
      'MH3 · Modern Horizons 3',
    );
    expect(service.name('MH3')).toBe('Modern Horizons 3');
    expect(service.name('ABC')).toBe('ABC');
    expect(getSets).toHaveBeenCalledTimes(1);
  });
});
