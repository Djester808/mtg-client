import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, flush, TestBed, tick } from '@angular/core/testing';
import { provideStore } from '@ngrx/store';
import { CardFilters } from '../../models/card-filters';
import { BinderLocations } from '../../services/binder-locations';
import { authReducer } from '../../store/auth/auth.reducer';
import { CollectionFiltersComponent } from './collection-filters.component';

// MtgEngine#1080: the same "too many requests" twice has to hold Try again twice.
describe('Collection filters location line with two equal 429 answers', () => {
  it('holds Try again for the second wait too', fakeAsync(() => {
    TestBed.configureTestingModule({
      imports: [CollectionFiltersComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideStore({ auth: authReducer }),
        BinderLocations,
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const busy = () =>
      http
        .expectOne('/api/storage-locations')
        .flush(
          { detail: 'Too many requests. Try again in 3 seconds.' },
          { status: 429, statusText: 'Too Many Requests' },
        );
    TestBed.inject(BinderLocations).enabled.set(true);
    const fixture = TestBed.createComponent(CollectionFiltersComponent);
    fixture.componentRef.setInput('filters', new CardFilters());
    fixture.componentRef.setInput('binderId', 'binder');
    fixture.componentRef.setInput('copies', 200);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('.filters-trigger')!.click();
    fixture.detectChanges();
    http
      .expectOne('/api/collections/binder/filter-choices')
      .flush({ types: ['Creature'], tags: [] });
    busy();
    fixture.detectChanges();
    const retry = () => el.querySelector<HTMLButtonElement>('.location-problem button')!;
    tick(3100);
    fixture.detectChanges();
    retry().click();
    fixture.detectChanges();
    busy();
    fixture.detectChanges();

    expect(retry().getAttribute('aria-disabled')).toBe('true');
    retry().click();
    http.expectNone('/api/storage-locations');
    fixture.destroy();
    flush();
  }));
});
