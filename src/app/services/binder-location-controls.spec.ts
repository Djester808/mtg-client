import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { By } from '@angular/platform-browser';
import { signal } from '@angular/core';
import { BinderLocations } from './binder-locations';
import { CollectionPageService } from './collection-page.service';
import { CollectionQueryState } from './collection-query-state';
import { PreferencesApiService } from './preferences-api.service';
import { saveAuth, clearAuth } from './auth-storage';
import { StorageLocationsService } from './storage-locations.service';
import { CollectionFiltersComponent } from '../components/collection-filters/collection-filters.component';
import { CollectionViewComponent } from '../components/collection-view/collection-view.component';
import { CardFilters } from '../models/card-filters';
import { CollectionDetailDto } from '../models/collection.models';

describe('Controls outside an owned binder', () => {
  it('opens the filters and lists existing grouping modes without requiring a catalog', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(CollectionFiltersComponent);
    fixture.componentRef.setInput('filters', new CardFilters());
    fixture.componentRef.setInput('binderId', 'other');
    fixture.detectChanges();
    fixture.componentInstance.toggle();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/collections/other/filter-choices')
      .flush({ types: [], tags: [] });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.location-field')).toBeNull();
    const view = TestBed.createComponent(CollectionViewComponent).componentInstance;
    expect(view.groups.some((g) => g.value === 'location')).toBeFalse();
    expect(view.groups.some((g) => g.value === 'name')).toBeTrue();
  });
});

describe('Binder location controls', () => {
  const list = signal([{ id: 'box', name: 'Blue' }]);
  const error = signal('');
  const load = jasmine.createSpy('load');
  let http: HttpTestingController;
  let locations: BinderLocations;
  beforeEach(() => {
    error.set('');
    list.set([{ id: 'box', name: 'Blue' }]);
    load.calls.reset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        BinderLocations,
        {
          provide: StorageLocationsService,
          useValue: { list, load, loading: signal(false), error },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    locations = TestBed.inject(BinderLocations);
  });
  afterEach(() => http.verify());
  const open = (offline = false, id = 'binder') => {
    const fixture = TestBed.createComponent(CollectionFiltersComponent);
    const filters = new CardFilters();
    fixture.componentRef.setInput('filters', filters);
    fixture.componentRef.setInput('offline', offline);
    fixture.componentRef.setInput('binderId', id);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.filters-trigger').click();
    if (!offline && id)
      http.expectOne('/api/collections/binder/filter-choices').flush({ types: [], tags: [] });
    fixture.detectChanges();
    return { fixture, filters };
  };
  it('shows a live chip for the chosen id and removes only that filter', () => {
    locations.enabled.set(true);
    const { fixture, filters } = open();
    expect(fixture.nativeElement.querySelector('.filter-token')).toBeNull();
    expect(load).toHaveBeenCalledOnceWith(true);
    const choose = fixture.debugElement.query(By.css('.location-field app-select-menu'));
    filters.language = 'ja';
    choose.triggerEventHandler('valueChange', 'box');
    fixture.detectChanges();
    expect(filters.location).toBe('box');
    const chip = (label: string) =>
      fixture.nativeElement.querySelector('[aria-label="Remove Location: ' + label + '"]');
    expect(chip('Blue')).not.toBeNull();
    list.set([{ id: 'box', name: 'Green' }]);
    fixture.detectChanges();
    expect(chip('Blue')).toBeNull();
    chip('Green').click();
    fixture.detectChanges();
    expect(filters.location).toBe('');
    expect(filters.language).toBe('ja');
    expect(chip('Green')).toBeNull();
  });
  it('retries a failed list without losing a filter', () => {
    locations.enabled.set(true);
    error.set('Unavailable');
    const { fixture } = open();
    expect(
      fixture.nativeElement.querySelector('.location-field [role=status]').textContent,
    ).toContain('Unavailable');
    fixture.nativeElement.querySelector('.location-field [role=status] button').click();
    expect(load.calls.count()).toBe(2);
  });
  it('hides location for wishlists', () => {
    const { fixture } = open();
    expect(fixture.nativeElement.querySelector('.location-field')).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
  it('skips the list when offline or when no collection is bound', () => {
    locations.enabled.set(true);
    open(true).fixture.destroy();
    open(false, '');
    expect(load).not.toHaveBeenCalled();
  });
  for (const enabled of [true, false])
    it('scopes Location to binder view, enabled ' + enabled, () => {
      locations.enabled.set(enabled);
      const view = TestBed.createComponent(CollectionViewComponent);
      for (const [key, value] of Object.entries({
        group: enabled ? 'location' : 'none',
        layout: 'visual',
        sort: 'name',
        direction: 'asc',
        density: 'half',
        text: false,
        zoom: 1,
        merged: false,
      }))
        view.componentRef.setInput(key, value);
      view.detectChanges();
      const choices = view.componentInstance.groups;
      expect(choices.find((g) => g.value === 'location')).toEqual(
        enabled ? { value: 'location', label: 'Location' } : undefined,
      );
      expect(choices.some((g) => g.value === 'name')).toBeTrue();
      if (enabled) expect(view.componentInstance.summary).toContain('by Location');
      expect(view.nativeElement.querySelector('[aria-describedby=merge-hint]').disabled).toBe(
        enabled,
      );
    });
  it('loads a pre-selected location immediately and resets page three on a switch', fakeAsync(() => {
    const state = new CollectionQueryState(),
      service = new CollectionPageService(state),
      refresh = jasmine.createSpy();
    service.bind('owned', refresh);
    const col = {
      id: 'owned',
      cards: [],
      pageData: { page: 1, pageSize: 100, total: 230, totalRows: 230 },
    } as unknown as CollectionDetailDto;
    const filters = new CardFilters();
    const show = () => service.rows(col, state.from(filters.toState(), false));
    show();
    tick(180);
    expect(refresh).not.toHaveBeenCalled();
    service.bind('owned', refresh);
    filters.location = 'box';
    show();
    tick(180);
    expect(refresh).toHaveBeenCalledTimes(1);
    service.go(2);
    tick(180);
    expect(state.get('owned').page).toBe(3);
    filters.location = 'none';
    show();
    tick(180);
    expect(state.get('owned')).toEqual(jasmine.objectContaining({ page: 1, location: 'none' }));
    service.destroy();
  }));
  for (const [group, expected] of [
    ['location', 'location'],
    ['name', 'name'],
    ['bad', undefined],
    ['', undefined],
  ] as const)
    it('keeps local grouping collection-only: ' + group, () => {
      const key = 'pref.display.binderowner';
      saveAuth('token-a', 'BinderOwner', true);
      try {
        localStorage.setItem(
          key,
          JSON.stringify({ collectionGroup: group, forumSort: 'location' }),
        );
        const received = jasmine.createSpy();
        TestBed.inject(PreferencesApiService).load().subscribe(received);
        http.expectOne('/api/preferences').flush(null, { status: 503, statusText: 'Offline' });
        const prefs = received.calls.mostRecent().args[0];
        expect(prefs.collectionGroup).toEqual(expected);
        expect(prefs.forumSort).toBeUndefined();
      } finally {
        localStorage.removeItem(key);
        clearAuth();
      }
    });
  it('persists grouping while preserving Build, zoom and the forum order on the owner profile', () => {
    const key = 'pref.display.binderowner';
    saveAuth('token-a', 'BinderOwner', true);
    try {
      localStorage.setItem(key, '{}');
      const profile = {
        collectionGroup: 'location',
        collectionZoom: 1.25,
        collectionSwapMode: true,
        forumSort: 'set',
      };
      const prefs = TestBed.inject(PreferencesApiService);
      const received = jasmine.createSpy();
      prefs.load().subscribe(received);
      http.expectOne('/api/preferences').flush(profile);
      expect(received).toHaveBeenCalledOnceWith(profile);
      prefs.save({ collectionZoom: 1.5 });
      const put = http.expectOne({ url: '/api/preferences', method: 'PUT' });
      expect(put.request.body).toEqual({ ...profile, collectionZoom: 1.5 });
      put.flush(null);
    } finally {
      localStorage.removeItem(key);
      clearAuth();
    }
  });
});
