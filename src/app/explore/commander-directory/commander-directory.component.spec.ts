import { By } from '@angular/platform-browser';
import { SelectMenuComponent } from '../../components/select-menu/select-menu.component';
import { fakeAsync, tick, flush, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { CommanderDirectoryComponent } from './commander-directory.component';
import { makeCard } from '../../testing/test-factories';
describe('Commander directory screen', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CommanderDirectoryComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    // The row of controls is the wide screen's; Karma's own window is not one to rely on.
    Object.assign(TestBed.inject(BreakpointsService), {
      isPhone: signal(false),
      isShortLandscape: signal(false),
    });
  });
  afterEach(() => TestBed.inject(HttpTestingController).verify());
  it('renders server totals and rows, sends filter changes and offers retry after failures', () => {
    const f = TestBed.createComponent(CommanderDirectoryComponent),
      page = f.componentInstance,
      http = TestBed.inject(HttpTestingController);
    f.detectChanges();
    http.expectOne('/api/explore/directory').flush({
      commanders: [{ name: 'Commander', card: makeCard({ oracleId: 'c' }), decks: 20, rank: 3 }],
      total: 101,
      page: 2,
      pageSize: 40,
    });
    f.detectChanges();
    expect(f.nativeElement.querySelector('.directory-rows a').textContent).toContain('Commander');
    expect(page.total()).toBe(101);
    expect(page.page()).toBe(2);
    expect(page.size()).toBe(40);
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    page.change('identity', 'WU');
    expect(navigate).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({
        queryParams: { d_identity: 'WU', d_page: null, d_window: null },
        queryParamsHandling: 'merge',
      }),
    );
    page.retry();
    http
      .expectOne('/api/explore/directory')
      .flush('offline', { status: 502, statusText: 'Unavailable' });
    f.detectChanges();
    expect(page.failed()?.message).toBe('The server is unavailable. Try again in a moment.');
    expect(f.nativeElement.querySelector('app-load-error').textContent).toContain(
      "The directory didn't load",
    );
    page.retry();
    http
      .expectOne('/api/explore/directory')
      .flush({ commanders: [], total: 0, page: 1, pageSize: 40 });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('No commanders match');
    f.destroy();
  });
  for (const [identity, pressed, toggle, expected] of [
    ['', '', 'C', 'C'],
    ['C', 'C', 'C', ''],
    ['c', 'C', 'U', 'U'],
    ['WU', 'WU', 'C', 'C'],
    ['guw', 'WUG', 'B', 'WUBG'],
    ['WUBRG', 'WUBRG', 'B', 'WURG'],
    ['XU', 'U', 'R', 'UR'],
    ['CW', 'W', 'W', ''],
    ['XX', '', 'G', 'G'],
  ]) {
    it(
      'reads identity "' +
        identity +
        '" and writes ' +
        (expected || 'no filter') +
        ' after ' +
        toggle,
      fakeAsync(() => {
        const router = TestBed.inject(Router);
        router.navigate([], { queryParams: { d_identity: identity || null, d_page: 3 } });
        tick();
        const f = TestBed.createComponent(CommanderDirectoryComponent);
        const http = TestBed.inject(HttpTestingController);
        f.detectChanges();
        const first = http.expectOne(
          '/api/explore/directory?' + (identity ? 'identity=' + identity + '&' : '') + 'page=3',
        );
        if (identity.includes('X')) first.flush({}, { status: 400, statusText: 'Invalid' });
        else first.flush({ commanders: [], total: 0, page: 1, pageSize: 40 });
        f.detectChanges();
        const chips: HTMLButtonElement[] = Array.from(
          f.nativeElement.querySelectorAll('.color-chip'),
        );
        expect(chips.map((b) => b.title)).toEqual([
          'White',
          'Blue',
          'Black',
          'Red',
          'Green',
          'Colorless',
        ]);
        expect(
          chips
            .map((b, i) => (b.getAttribute('aria-pressed') === 'true' ? 'WUBRGC'[i] : ''))
            .join(''),
        ).toBe(pressed);
        chips['WUBRGC'.indexOf(toggle)].click();
        tick();
        expect(router.url).toBe('/' + (expected ? '?d_identity=' + expected : ''));
        http
          .expectOne('/api/explore/directory' + (expected ? '?identity=' + expected : ''))
          .flush({ commanders: [], total: 0, page: 1, pageSize: 40 });
        f.destroy();
      }),
    );
  }
  for (const window of ['all', 'week']) {
    it(`opens an old d_window=${window} link like any other and drops the key on the next edit`, fakeAsync(() => {
      const router = TestBed.inject(Router);
      router.navigate([], { queryParams: { d_window: window, d_sort: 'rank' } });
      tick();
      const f = TestBed.createComponent(CommanderDirectoryComponent);
      const http = TestBed.inject(HttpTestingController);
      f.detectChanges();
      http
        .expectOne('/api/explore/directory?sort=rank')
        .flush({ commanders: [], total: 0, page: 1, pageSize: 40 });
      f.detectChanges();
      const menus = f.debugElement
        .queryAll(By.directive(SelectMenuComponent))
        .map((el) => (el.componentInstance as SelectMenuComponent).ariaLabel);
      expect(menus).toEqual(['Color match', 'Sort', 'Direction', 'Page size']);
      f.componentInstance.change('dir', 'asc');
      tick();
      expect(router.url).toBe('/?d_sort=rank&d_dir=asc');
      http
        .expectOne('/api/explore/directory?sort=rank&dir=asc')
        .flush({ commanders: [], total: 0, page: 1, pageSize: 40 });
      f.destroy();
    }));
  }
  it('sends every directory menu value and preserves an unknown sort', fakeAsync(() => {
    const router = TestBed.inject(Router);
    router.navigate([], { queryParams: { d_sort: 'other' } });
    tick();
    const f = TestBed.createComponent(CommanderDirectoryComponent);
    const http = TestBed.inject(HttpTestingController);
    f.detectChanges();
    http
      .expectOne('/api/explore/directory?sort=other')
      .flush({}, { status: 400, statusText: 'Bad request' });
    f.detectChanges();
    expect(f.nativeElement.querySelector('.directory-controls').textContent).toContain('other');
    for (const [name, value, query] of [
      ['Sort', 'rank', 'sort=rank'],
      ['Direction', 'asc', 'sort=rank&dir=asc'],
      ['Page size', '100', 'sort=rank&dir=asc&pageSize=100'],
      ['Color match', 'exact', 'mode=exact&sort=rank&dir=asc&pageSize=100'],
    ]) {
      const menu: SelectMenuComponent = f.debugElement
        .queryAll(By.directive(SelectMenuComponent))
        .find((el) => el.componentInstance.ariaLabel === name)!.componentInstance;
      menu.valueChange.emit(menu.options.find((o) => o.value === value)!.value);
      tick();
      http
        .expectOne('/api/explore/directory?' + query)
        .flush({ commanders: [], page: 1, total: 0, pageSize: 100 });
      f.detectChanges();
    }
    expect(f.nativeElement.querySelector('app-load-error')).toBeNull();
    f.destroy();
  }));

  it('says to sign in to search only on a 401, and keeps its advice for a refused query', async () => {
    await TestBed.inject(Router).navigateByUrl('/?d_q=atraxa');
    const f = TestBed.createComponent(CommanderDirectoryComponent),
      page = f.componentInstance,
      http = TestBed.inject(HttpTestingController);
    const read = () => http.expectOne((r) => r.url === '/api/explore/directory');
    f.detectChanges();
    read().flush({ detail: 'Server words.' }, { status: 400, statusText: 'Bad Request' });
    expect(page.failed()?.message).toBe('Check the filters or try again.');
    page.retry();
    read().flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(page.failed()?.message).toBe('Sign in to search');
    f.destroy();
  });

  it('puts the search, Sort and one Filters sheet above a phone list', fakeAsync(() => {
    for (const [phone, sideways] of [
      [true, false],
      [false, true],
    ]) {
      Object.assign(TestBed.inject(BreakpointsService), {
        isPhone: signal(phone),
        isShortLandscape: signal(sideways),
      });
      const router = TestBed.inject(Router);
      router.navigate([], { queryParams: { d_identity: 'R', d_mode: 'exact' } });
      tick();
      const f = TestBed.createComponent(CommanderDirectoryComponent);
      const page = f.componentInstance;
      const http = TestBed.inject(HttpTestingController);
      f.detectChanges();
      expect(page.sheet().count).toBe('… commanders');
      http
        .expectOne((r) => r.url === '/api/explore/directory')
        .flush({ commanders: [], total: 1, page: 1, pageSize: 40 });
      f.detectChanges();
      expect(page.sheet().key).toBe('directory');
      expect(page.sheet().count).toBe('1 commander');
      expect(page.sheet().tokens.map((t) => t.name)).toEqual([
        'Color: Red',
        'Exactly these colors',
      ]);
      expect(page.sortOptions()[0].buttonPrefix).toBe('Sort');
      expect(f.nativeElement.querySelector('.sheet-tools .filters-trigger')).not.toBeNull();
      expect(f.nativeElement.querySelector('.directory-controls.fields.ordering')).toBeNull();
      page.sheet().clear();
      tick();
      expect(router.url).toBe('/');
      http
        .expectOne('/api/explore/directory')
        .flush({ commanders: [], total: 0, page: 1, pageSize: 40 });
      f.destroy();
      flush();
    }
  }));

  for (const answer of ['lands', 'fails'] as const) {
    it(`asks nothing more for Done when the running request ${answer}`, fakeAsync(() => {
      const router = TestBed.inject(Router);
      router.navigate([], { queryParams: { d_identity: 'R' } });
      tick();
      const f = TestBed.createComponent(CommanderDirectoryComponent);
      const page = f.componentInstance;
      const http = TestBed.inject(HttpTestingController);
      const read = () => http.match((r) => r.url === '/api/explore/directory');
      f.detectChanges();
      const [running] = read();
      // Done: the sheet gives its entry back, so the old address shows until it is rewritten.
      const restore = page.sheet().keepAddress();
      router.navigate([], { queryParams: {} });
      tick();
      expect(read()).toEqual([]);
      expect(running.cancelled).toBeFalse();
      if (answer === 'fails') running.flush(null, { status: 500, statusText: 'Down' });
      restore();
      tick();
      expect(read()).toEqual([]);
      expect(router.url).toBe('/?d_identity=R');
      if (answer === 'lands') {
        running.flush({ commanders: [], total: 7, page: 1, pageSize: 40 });
        expect(page.total()).toBe(7);
        expect(page.loading()).toBeFalse();
      } else {
        f.detectChanges();
        expect(page.failed()).not.toBeNull();
        expect(f.nativeElement.querySelector('app-load-error')).not.toBeNull();
        page.retry();
        expect(read().length).toBe(1);
      }
      f.destroy();
      flush();
    }));
  }
});
