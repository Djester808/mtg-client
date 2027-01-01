import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick, flush } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideStore, Store } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { appReducers, AuthActions } from '../store';
import { makeCard } from '../testing/test-factories';
import { HomeComponent } from '../home/home.component';
import { ExploreComponent } from '../explore/explore.component';
import { BackgroundPickerComponent } from '../tools/life-counter/background-picker/background-picker.component';
import { CardSearchPanelComponent } from './card-search-panel/card-search-panel.component';
import { CoverPickerModalComponent } from './cover-picker-modal/cover-picker-modal.component';
import { CardScannerComponent } from './card-scanner/card-scanner.component';
import { LoadErrorComponent } from './load-error/load-error.component';
import { LoadMoreDirective } from './load-error/load-more.directive';
import { Component } from '@angular/core';

const detail = 'This pattern is not valid. Check its brackets and symbols.';
const refused = { status: 400, statusText: 'Bad Request' };
const cards = '/api/cards/search';
const words = (q: string) => `(name:"${q}" or o:"${q}")`;

/** A "Load more" whose next page is refused: the reason takes the button's place. */
@Component({
  standalone: true,
  imports: [LoadErrorComponent, LoadMoreDirective],
  template: `<div>
    <div class="above"></div>
    @if (failed) {
      <app-load-error heading="More cards didn't load" message="Refused." [reasonOnly]="true" />
    } @else {
      <button appLoadMore>Load more</button>
    }
  </div>`,
})
class RefusedPageHostComponent {
  failed = false;
}

describe('Refused card searches', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideStore(appReducers),
        provideEffects(),
      ],
    });
    TestBed.inject(Store).dispatch(
      AuthActions.loginSuccess({ username: 'reader', token: 'signed-in' }),
    );
    http = TestBed.inject(HttpTestingController);
  });

  const screens = [
    [HomeComponent, '.search-input', 350, 60],
    [CardSearchPanelComponent, '.search-input', 350, 20],
    [CoverPickerModalComponent, '.cp-search input', 350, 40],
    [BackgroundPickerComponent, '.si-input', 550, 24],
    [CardScannerComponent, '.si-input', 0, 13],
    [ExploreComponent, '.explore-search input', 200, 0],
    [ExploreComponent, '.explore-search input', 0, 0],
  ] as const;
  for (const [component, selector, delay, limit] of screens) {
    it(
      component.name +
        (delay ? ' typing' : ' submit') +
        ' explains refusals, clears on edit and preserves 503 handling',
      fakeAsync(() => {
        const f = TestBed.createComponent<unknown>(component);
        const instance = f.componentInstance;
        if (instance instanceof CardScannerComponent) instance.state = 'guess';
        if (instance instanceof CardSearchPanelComponent) {
          instance.isOpen = true;
          instance.offersPopular = true;
          instance.setSortBy('popular');
        }
        if (instance instanceof ExploreComponent) {
          instance.searchKind = 'card';
          http
            .expectOne('/api/explore/commanders')
            .flush({ commanders: [], fetchedAt: new Date().toISOString() });
        }
        f.detectChanges();
        tick();
        const host: HTMLElement = f.nativeElement;
        const field = host.querySelector<HTMLInputElement>(selector)!;
        const scanner = instance instanceof CardScannerComponent;
        const url = limit ? cards : '/api/explore/search';
        function type(value: string) {
          field.value = value;
          field.dispatchEvent(new Event('input'));
          f.detectChanges();
        }
        function ask(q: string) {
          type(q);
          if (!delay) field.form!.dispatchEvent(new Event('submit', { cancelable: true }));
          tick(delay);
          const request = http.expectOne((r) => r.url === url);
          const params = request.request.params;
          expect(request.request.method).toBe('GET');
          expect(params.get('q')).toBe(
            limit === 40 ? `name:"${q}"` : selector === '.search-input' ? words(q) : q,
          );
          if (limit) expect(params.get('limit')).toBe(String(limit));
          else expect(params.get('kind')).toBe('card');
          if (limit === 20) expect(params.get('sortBy')).toBe('popular');
          return request;
        }
        const retry = () =>
          Array.from(host.querySelectorAll('button')).find(
            (b) => b.textContent?.trim() === 'Try again',
          );
        ask('[a').flush({ detail }, refused);
        tick(349);
        f.detectChanges();
        expect(host.textContent).not.toContain(detail);
        expect(retry()).toBeUndefined();
        http.expectNone((r) => r.url === url);
        tick(1);
        f.detectChanges();
        expect(host.textContent).toContain(detail);
        tick(40);
        f.detectChanges();
        expect(
          host.querySelector(scanner ? '.session-note.is-error' : 'app-load-error .le-text')
            ?.textContent,
        ).toContain(detail);
        expect(retry()).toBeUndefined();
        const regions = Array.from(host.querySelectorAll('[role=alert],[role=status],[aria-live]'));
        expect(regions.filter((r) => r.textContent?.includes(detail)).length).toBe(1);
        type('[ab');
        expect(host.textContent).not.toContain(detail);
        expect(host.textContent).not.toMatch(/No cards found|No results found|Nothing matched/);
        ask('t:land').flush({}, { status: 503, statusText: 'Unavailable' });
        f.detectChanges();
        if (delay === 200) {
          // Suggestions have always been silent on temporary failures.
          expect(retry()).toBeUndefined();
        } else {
          expect(retry()).toBeDefined();
          retry()!.focus();
          retry()!.click();
          tick(delay);
          f.detectChanges();
          if (!scanner)
            expect(host.querySelector('.le-action')?.getAttribute('aria-busy')).toBe('true');
          http.expectOne((r) => r.url === url).flush({ detail }, refused);
          tick(350);
          f.detectChanges();
          expect(host.textContent).toContain(detail);
          expect(retry()).toBeUndefined();
          tick();
          expect(document.activeElement).not.toBe(document.body);
          type('');
          expect(host.textContent).not.toContain(detail);
        }
        f.destroy();
        flush();
      }),
    );
  }

  for (const [component, idle] of [
    [HomeComponent, '.search-idle'],
    [CardSearchPanelComponent, '.search-hint'],
  ] as const) {
    it(`${component.name} keeps shown cards without the start state when typing over a held refusal`, fakeAsync(() => {
      const f = TestBed.createComponent<HomeComponent | CardSearchPanelComponent>(component);
      if (f.componentInstance instanceof CardSearchPanelComponent)
        f.componentInstance.isOpen = true;
      f.detectChanges();
      const host: HTMLElement = f.nativeElement;
      const type = (q: string) => {
        f.componentInstance.searchText.setValue(q);
        f.detectChanges();
      };
      const sent = (q: string) => {
        tick(350);
        return http.expectOne((r) => r.url === cards && r.params.get('q')!.includes(words(q)));
      };
      type('ring');
      sent('ring').flush([makeCard({ name: 'Sol Ring' })]);
      type('[a');
      sent('[a').flush({ detail }, refused);
      tick(100);
      type('[a ');
      expect(host.querySelector(idle)).toBeNull();
      // The same trimmed words are asked again, so the reason can come back.
      sent('[a').flush({ detail }, refused);
      tick(350);
      f.detectChanges();
      expect(host.textContent).toContain(detail);
      f.destroy();
      flush();
    }));
  }

  it('leaves no timer and no late reason when the panel closes during the hold', fakeAsync(() => {
    const f = TestBed.createComponent(CardSearchPanelComponent);
    f.componentInstance.isOpen = true;
    f.detectChanges();
    f.componentInstance.searchText.setValue('[a');
    tick(350);
    http.expectOne((r) => r.url === cards).flush({ detail }, refused);
    tick(100);
    f.componentInstance.isOpen = false;
    f.detectChanges();
    // The emptied field has its own debounce. Past it, fakeAsync fails on a leftover timer.
    tick(350);
    f.detectChanges();
    expect(f.nativeElement.textContent).not.toContain(detail);
    f.destroy();
  }));

  it('drops a shown refusal, with no Try again, when the panel turns to Find Commander', fakeAsync(() => {
    const f = TestBed.createComponent(CardSearchPanelComponent);
    f.componentInstance.isOpen = true;
    f.detectChanges();
    f.componentInstance.searchText.setValue('[a');
    tick(350);
    http.expectOne((r) => r.url === cards).flush({ detail }, refused);
    tick(350);
    f.detectChanges();
    f.componentRef.setInput('commanderFilter', true);
    f.detectChanges();
    expect(f.nativeElement.querySelector('app-load-error')).toBeNull();
    f.destroy();
    flush();
  }));

  it('does not claim an empty result while the cover window waits for the edited words', fakeAsync(() => {
    const f = TestBed.createComponent(CoverPickerModalComponent);
    f.detectChanges();
    const host: HTMLElement = f.nativeElement;
    const field = host.querySelector<HTMLInputElement>('.cp-search input')!;
    const type = (q: string) => {
      field.value = q;
      field.dispatchEvent(new Event('input'));
      f.detectChanges();
    };
    type('[a');
    tick(350);
    http.expectOne((r) => r.url === cards).flush({ detail }, refused);
    tick(350);
    f.detectChanges();
    type('[ab');
    expect(host.textContent).not.toContain('No results found');
    f.destroy();
    flush();
  }));

  describe('Explore submit', () => {
    function explore() {
      const f = TestBed.createComponent(ExploreComponent);
      f.componentInstance.searchKind = 'card';
      http
        .expectOne('/api/explore/commanders')
        .flush({ commanders: [], fetchedAt: new Date().toISOString() });
      f.detectChanges();
      tick(); // ngModel registers its control in a microtask.
      const host: HTMLElement = f.nativeElement;
      const field = host.querySelector<HTMLInputElement>('.explore-search input')!;
      const type = (q: string) => {
        field.value = q;
        field.dispatchEvent(new Event('input'));
        f.detectChanges();
      };
      const submit = (q: string) => {
        type(q);
        field.form!.dispatchEvent(new Event('submit', { cancelable: true }));
        f.detectChanges();
        return http.expectOne((r) => r.url === '/api/explore/search');
      };
      return { f, host, type, submit };
    }

    it('keeps a retryable failure and its Try again while the reader types', fakeAsync(() => {
      const { f, host, type, submit } = explore();
      submit('ring').flush({}, { status: 503, statusText: 'Unavailable' });
      f.detectChanges();
      type('r');
      expect(host.querySelector('.le-action')?.textContent?.trim()).toBe('Try again');
      // A refusal of the newer words replaces it: one message, not two.
      type('[a');
      tick(200);
      http.expectOne((r) => r.url === '/api/explore/search').flush({ detail }, refused);
      tick(350);
      f.detectChanges();
      expect(host.textContent).toContain(detail);
      expect(host.querySelector('.le-action')).toBeNull();
      f.destroy();
      flush();
    }));

    const unavailable = { status: 503, statusText: 'Unavailable' };

    it('clears the older suggestions when the words are refused', fakeAsync(() => {
      const { f, host, type } = explore();
      const suggested = () => host.querySelector('[aria-label="Search suggestions"]');
      const answer = () => http.expectOne((r) => r.url === '/api/explore/search');
      type('ri');
      tick(200);
      answer().flush([{ name: 'Sol Ring', kind: 'card', quantity: 1 }]);
      f.detectChanges();
      expect(suggested()).not.toBeNull();
      type('ri[');
      tick(200);
      answer().flush({ detail }, refused);
      tick(350);
      f.detectChanges();
      expect(host.textContent).toContain(detail);
      expect(suggested()).toBeNull();
      f.destroy();
      flush();
    }));

    it('does not put a refusal of old words under new ones when they are retried', fakeAsync(() => {
      const { f, host, type, submit } = explore();
      submit('ring').flush({}, unavailable);
      f.detectChanges();
      type('r');
      host.querySelector<HTMLButtonElement>('.le-action')!.click();
      http.expectOne((r) => r.url === '/api/explore/search').flush({ detail }, refused);
      tick(350);
      f.detectChanges();
      expect(host.textContent).not.toContain(detail);
      expect(host.querySelector('app-load-error')).toBeNull();
      f.destroy();
      flush();
    }));

    it('offers no retry of a query once refused, even when edited during the hold', fakeAsync(() => {
      const { f, host, type, submit } = explore();
      submit('ring').flush({}, unavailable);
      f.detectChanges();
      host.querySelector<HTMLButtonElement>('.le-action')!.click();
      http.expectOne((r) => r.url === '/api/explore/search').flush({ detail }, refused);
      tick(100);
      type('r');
      tick(350);
      f.detectChanges();
      expect(host.querySelector('app-load-error')).toBeNull();
      f.destroy();
      flush();
    }));

    it('keeps the failed directory and its Try again after a refused submit', fakeAsync(() => {
      const f = TestBed.createComponent(ExploreComponent);
      f.componentInstance.searchKind = 'card';
      http.expectOne('/api/explore/commanders').flush({}, unavailable);
      f.detectChanges();
      tick();
      const host: HTMLElement = f.nativeElement;
      const field = host.querySelector<HTMLInputElement>('.explore-search input')!;
      field.value = '[a';
      field.dispatchEvent(new Event('input'));
      field.form!.dispatchEvent(new Event('submit', { cancelable: true }));
      http.expectOne((r) => r.url === '/api/explore/search').flush({ detail }, refused);
      tick(350);
      f.detectChanges();
      expect(host.textContent).toContain(detail);
      expect(host.textContent).toContain("Community data didn't load");
      expect(host.querySelector('.le-action')?.textContent?.trim()).toBe('Try again');
      f.destroy();
      flush();
    }));

    it('lets a submitted search finish while the reader types on', fakeAsync(() => {
      const { f, type, submit } = explore();
      const request = submit('ring');
      type('r');
      expect(request.cancelled).toBeFalse();
      request.flush([]);
      expect(f.componentInstance.directoryTitle()).toBe('Search results');
      expect(f.componentInstance.loading()).toBeFalse();
      f.destroy();
      flush();
    }));

    for (const when of ['before the answer', 'during the hold'] as const) {
      it(`never shows a refusal for words edited ${when}`, fakeAsync(() => {
        const { f, host, type, submit } = explore();
        const request = submit('[a');
        if (when === 'before the answer') type('r');
        request.flush({ detail }, refused);
        if (when === 'during the hold') {
          tick(100);
          type('r');
        }
        tick(350);
        f.detectChanges();
        expect(host.textContent).not.toContain(detail);
        expect(f.componentInstance.loading()).toBeFalse();
        f.destroy();
        flush();
      }));
    }
  });

  for (const [component, selector, debounce] of [
    [CoverPickerModalComponent, '.cp-search input', 350],
    [BackgroundPickerComponent, '.si-input', 250],
  ] as const) {
    it(`${component.name} shows no old reason when an edit comes late in the hold`, fakeAsync(() => {
      const f = TestBed.createComponent<unknown>(component);
      f.detectChanges();
      tick();
      const host: HTMLElement = f.nativeElement;
      const field = host.querySelector<HTMLInputElement>(selector)!;
      const type = (q: string) => {
        field.value = q;
        field.dispatchEvent(new Event('input'));
        f.detectChanges();
      };
      type('[a');
      // The picker's request starts 300 ms after its field's own pause.
      tick(debounce === 250 ? 550 : 350);
      http.expectOne((r) => r.url === cards).flush({ detail }, refused);
      tick(300);
      type('[ab');
      tick(100);
      f.detectChanges();
      expect(host.textContent).not.toContain(detail);
      f.destroy();
      flush();
    }));
  }

  it('does not ask a refused scanner search again on submit', fakeAsync(() => {
    const f = TestBed.createComponent(CardScannerComponent);
    f.componentInstance.state = 'guess';
    f.detectChanges();
    tick();
    const host: HTMLElement = f.nativeElement;
    const field = host.querySelector<HTMLInputElement>('.si-input')!;
    field.value = '[a';
    field.dispatchEvent(new Event('input'));
    f.detectChanges();
    const submit = () => field.form!.dispatchEvent(new Event('submit', { cancelable: true }));
    submit();
    http.expectOne((r) => r.url === cards).flush({ detail }, refused);
    tick(350);
    f.detectChanges();
    submit();
    http.expectNone((r) => r.url === cards);
    f.destroy();
    flush();
  }));

  for (const [place, height] of [
    ['show', 0],
    ['keep', 5000],
  ] as const) {
    it(`says a refused Load more once, and ${place}s the page`, fakeAsync(() => {
      const f = TestBed.createComponent(RefusedPageHostComponent);
      f.detectChanges();
      const host: HTMLElement = f.nativeElement;
      host.querySelector<HTMLElement>('.above')!.style.height = `${height}px`;
      const button = host.querySelector('button')!;
      button.focus({ preventScroll: true });
      // A click with no click count is a key's: the reader who may be elsewhere on the page.
      button.click();
      const scroll = spyOn(Element.prototype, 'scrollIntoView');
      f.componentInstance.failed = true;
      f.detectChanges();
      tick(50);
      f.detectChanges();
      expect(document.activeElement).toBe(host.querySelector('app-load-error'));
      expect(host.querySelector('[role=alert]')!.textContent).toBe('');
      expect(scroll.calls.all().map((call) => (call.object as Element).className)).toEqual(
        place === 'show' ? ['le-text'] : [],
      );
      f.destroy();
      flush();
    }));
  }

  it('brings a reason into view only for a reader who is in a text field', fakeAsync(() => {
    const scroll = spyOn(Element.prototype, 'scrollIntoView');
    const scrollsFor = (tag: 'input' | 'button') => {
      scroll.calls.reset();
      const focus = document.body.appendChild(document.createElement(tag));
      focus.focus();
      const f = TestBed.createComponent(LoadErrorComponent);
      f.componentRef.setInput('heading', 'Search');
      f.componentRef.setInput('message', detail);
      f.componentRef.setInput('reasonOnly', true);
      f.detectChanges();
      flush();
      focus.remove();
      f.destroy();
      return scroll.calls.count();
    };
    expect(scrollsFor('input')).toBe(1);
    expect(scrollsFor('button')).toBe(0);
  }));

  it('keeps good cards during a partial pattern, cancels stale answers and replaces a refusal with connection advice', fakeAsync(() => {
    const f = TestBed.createComponent(HomeComponent);
    f.detectChanges();
    const host: HTMLElement = f.nativeElement;
    const search = (q: string) => {
      f.componentInstance.searchText.setValue(q);
      tick(350);
      return http.expectOne((r) => r.url === cards && r.params.get('q') === words(q));
    };
    search('ring').flush([makeCard({ name: 'Sol Ring' })]);
    search('[a').flush({ detail }, refused);
    tick(349);
    f.detectChanges();
    expect(host.querySelectorAll('.card-tile').length).toBe(1);
    expect(host.querySelector('app-load-error')).toBeNull();
    const old = search('[ab');
    const latest = search('[abc]');
    latest.flush([makeCard({ name: 'Arcane Signet' })]);
    expect(old.cancelled).toBeTrue();
    tick(500);
    f.detectChanges();
    expect(host.querySelectorAll('.card-tile').length).toBe(1);
    expect(host.querySelector('app-load-error')).toBeNull();
    search('[x').flush({ detail }, refused);
    tick(350);
    f.detectChanges();
    expect(host.textContent).toContain(detail);
    search('land').error(new ProgressEvent('error'));
    f.detectChanges();
    expect(host.textContent).not.toContain(detail);
    expect(host.textContent).toContain('Cannot reach the server. Check your connection.');
    expect(host.querySelector('.le-action')?.textContent?.trim()).toBe('Try again');
    // A limit is not a refusal of the words: no hold, and the retry stays.
    search('busy').flush({ detail }, { status: 429, statusText: 'Too Many Requests' });
    f.detectChanges();
    expect(host.querySelector('.le-action')?.textContent?.trim()).toBe('Try again');
    f.destroy();
    flush();
  }));
});
