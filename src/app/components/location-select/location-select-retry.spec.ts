import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, flush, TestBed, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideStore } from '@ngrx/store';
import { authReducer } from '../../store/auth/auth.reducer';
import { LocationSelectComponent } from './location-select.component';

// MtgEngine#1080: the same "too many requests" twice has to hold Try again twice.
describe('LocationSelectComponent with two equal 429 answers', () => {
  it('holds Try again for the second wait too', fakeAsync(() => {
    TestBed.configureTestingModule({
      imports: [LocationSelectComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideStore({ auth: authReducer }),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(LocationSelectComponent);
    const busy = () =>
      http
        .expectOne('/api/storage-locations')
        .flush(
          { detail: 'Too many requests. Try again in 3 seconds.' },
          { status: 429, statusText: 'Too Many Requests' },
        );
    const retry = () =>
      document.querySelector<HTMLButtonElement>('.place-overlay [role=alert] button')!;
    // A filed card: the picker reads the list to name its location.
    fixture.componentRef.setInput('value', 'a');
    fixture.detectChanges();
    busy();
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('button.place')!
      .click();
    fixture.detectChanges();
    // Opening the list may ask again.
    http
      .match('/api/storage-locations')
      .forEach((r) =>
        r.flush(
          { detail: 'Too many requests. Try again in 3 seconds.' },
          { status: 429, statusText: 'Too Many Requests' },
        ),
      );
    fixture.detectChanges();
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
