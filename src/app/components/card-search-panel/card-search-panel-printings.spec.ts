import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, flush, TestBed, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Actions } from '@ngrx/effects';
import { provideMockStore } from '@ngrx/store/testing';
import { NEVER } from 'rxjs';
import { makeCard } from '../../testing/test-factories';
import { CardSearchPanelComponent } from './card-search-panel.component';

// MtgEngine#1080: the printing picker on a search result says that its list did not load.
describe('CardSearchPanelComponent printings that fail', () => {
  let fixture: ComponentFixture<CardSearchPanelComponent>;
  let http: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;
  const line = () => el().querySelector<HTMLElement>('.result-row app-load-error');
  const retry = () => line()!.querySelector<HTMLButtonElement>('button')!;
  const printings = () => http.expectOne((r) => r.url.endsWith('/printings'));

  function search(status: number, detail = '') {
    fixture.detectChanges();
    const field = el().querySelector<HTMLInputElement>('.search-input')!;
    field.value = 'Signet';
    field.dispatchEvent(new Event('input'));
    tick(1000);
    http
      .match((r) => r.url.includes('/cards/search'))
      .forEach((r) => r.flush([makeCard({ oracleId: 'o', name: 'Arcane Signet' })]));
    fixture.detectChanges();
    printings().flush({ detail }, { status, statusText: 'Failed' });
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CardSearchPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        // The collection strip reads the collection from the store.
        provideMockStore(),
        { provide: Actions, useValue: new Actions(NEVER) },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CardSearchPanelComponent);
  });

  it('says so in the result, and Try again loads them', fakeAsync(() => {
    search(500);
    expect(line()!.textContent).toContain("Printings didn't load");
    retry().click();
    fixture.detectChanges();
    expect(retry().getAttribute('aria-busy')).toBe('true');
    printings().flush([
      { scryfallId: 'p', setCode: 'eld', setName: 'Eldraine', collectorNumber: '1' },
    ]);
    fixture.detectChanges();
    expect(line()).toBeNull();
    expect(el().querySelector('.result-row .set-static')!.textContent).toContain('ELD');
    fixture.destroy();
    flush();
  }));

  it('stops loading when Try again finds no printings', fakeAsync(() => {
    search(502, "Printings didn't load. Try again.");
    expect(line()!.querySelector('.empty-title')!.textContent).toBe("Printings didn't load");
    retry().click();
    printings().flush([]);
    fixture.detectChanges();
    expect(line()).toBeNull();
    el().querySelector<HTMLButtonElement>('.result-row .result-set-menu .asm-btn')!.click();
    fixture.detectChanges();
    expect(document.querySelector('.asm-menu .app-menu-empty')!.textContent?.trim()).toBe(
      'No printings found',
    );
    http.expectNone('/api/cards/o/printings');
    fixture.destroy();
    flush();
  }));

  it('says none were found in the collection strip after an empty answer', fakeAsync(() => {
    // The strip is the board tile's; a narrow Karma window would draw rows instead.
    spyOn(fixture.componentInstance.breakpoints, 'isNavCollapsed').and.returnValue(false);
    fixture.componentInstance.boardMode = true;
    fixture.componentInstance.collectionId = 'col-1';
    search(502, "Printings didn't load. Try again.");
    el().querySelector<HTMLButtonElement>('.result-tile app-load-error button')!.click();
    printings().flush([]);
    fixture.detectChanges();
    el().querySelector<HTMLButtonElement>('.result-tile .fc-pick')!.click();
    fixture.detectChanges();
    expect(document.querySelector('.tile-menu')!.textContent).toContain('None found');
    fixture.destroy();
    flush();
  }));

  it('holds Try again for each 429, also when the two say the same', fakeAsync(() => {
    const wait = 'Too many requests. Try again in 3 seconds.';
    search(429, wait);
    expect(retry().getAttribute('aria-disabled')).toBe('true');
    tick(3100);
    fixture.detectChanges();
    retry().click();
    fixture.detectChanges();
    printings().flush({ detail: wait }, { status: 429, statusText: 'Too Many Requests' });
    fixture.detectChanges();
    expect(retry().getAttribute('aria-disabled')).toBe('true');
    fixture.destroy();
    flush();
  }));

  it('names the failure in the open picker instead of loading for ever', fakeAsync(() => {
    search(500);
    el().querySelector<HTMLButtonElement>('.result-row .result-set-menu .asm-btn')!.click();
    fixture.detectChanges();
    // Opening asks once more; answer it the same way.
    http
      .match((r) => r.url.endsWith('/printings'))
      .forEach((r) => r.flush(null, { status: 500, statusText: 'Failed' }));
    fixture.detectChanges();
    const empty = document.querySelector('.asm-menu .app-menu-empty')!;
    expect(empty.textContent).toContain("Printings didn't load");
    fixture.destroy();
    flush();
  }));
});
