import { Type } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';
import { AccountSafetyComponent } from '../../account/account-safety.component';
import { AccountSecurityComponent } from '../../account/account-security.component';
import { AccountIdentityComponent } from '../account-identity/account-identity.component';
import { CardCommunityComponent } from '../card-community/card-community.component';
import { CardHistoryPanelComponent } from '../card-history-panel/card-history-panel.component';
import { CollectionValueChartComponent } from '../collection-value-chart/collection-value-chart.component';
import { CommanderDirectoryComponent } from '../../explore/commander-directory/commander-directory.component';
import { PublicCollectionComponent } from '../../community/public-collection/public-collection.component';
import { CommanderListComponent } from '../../commanders/commander-list/commander-list.component';
import { ExploreComponent } from '../../explore/explore.component';
import { EmailVerificationComponent } from '../email-verification/email-verification.component';
import { LocationManagerComponent } from '../location-manager/location-manager.component';
import { KeywordSheetComponent } from '../keyword-sheet/keyword-sheet.component';

const WAIT = 'Too many requests. Try again in 37 seconds.';

/** Every read that draws its own Retry button (MtgEngine#982), with the sentence it keeps on a 500. */
const HOSTS: {
  name: string;
  type: Type<unknown>;
  own: string;
  inputs?: Record<string, unknown>;
  start?: (fixture: ComponentFixture<unknown>) => void;
  owner?: boolean;
}[] = [
  { name: 'account safety', type: AccountSafetyComponent, own: "Hidden and blocked didn't load" },
  {
    name: 'account security',
    type: AccountSecurityComponent,
    own: "Account settings didn't load",
  },
  {
    name: 'deck privacy',
    type: AccountIdentityComponent,
    own: "Privacy settings didn't load",
  },
  {
    name: 'card community usage',
    type: CardCommunityComponent,
    own: "Community usage didn't load",
    inputs: { oracleId: 'o' },
  },
  {
    name: 'card history',
    type: CardHistoryPanelComponent,
    own: "This card's history didn't load",
    inputs: { oracleId: 'o' },
  },
  {
    name: 'collection value chart',
    type: CollectionValueChartComponent,
    own: "Value history didn't load",
    inputs: { collectionId: 'c' },
  },
  {
    name: 'commander directory',
    type: CommanderDirectoryComponent,
    own: "The directory didn't load",
  },
  { name: 'public collection', type: PublicCollectionComponent, own: "Counts didn't load" },
  { name: 'commander list', type: CommanderListComponent, own: "Commanders didn't load" },
  { name: 'explore', type: ExploreComponent, own: "Community data didn't load" },
  {
    name: 'email status',
    type: EmailVerificationComponent,
    own: "Your email status didn't load",
  },
  {
    name: 'manage locations',
    type: LocationManagerComponent,
    own: "Locations didn't load",
  },
  {
    name: 'keyword sheet',
    type: KeywordSheetComponent,
    own: "That keyword didn't load",
    start: (f) => (f.componentInstance as KeywordSheetComponent).show('Flying'),
  },
];

describe('reads with their own retry (MtgEngine#982, #1010)', () => {
  let http: HttpTestingController;

  function open(host: (typeof HOSTS)[number]): ComponentFixture<unknown> {
    TestBed.configureTestingModule({
      imports: [host.type],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideMockStore({ initialState: { auth: { token: 't', username: 'u' } } }),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { data: {}, paramMap: convertToParamMap({}) },
            paramMap: of(convertToParamMap({ username: 'u' })),
            queryParamMap: of(convertToParamMap({})),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(host.type);
    for (const [key, value] of Object.entries(host.inputs ?? {}))
      fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    host.start?.(fixture);
    fixture.detectChanges();
    return fixture;
  }

  const panel = (f: ComponentFixture<unknown>) =>
    (f.nativeElement as HTMLElement).querySelector('app-load-error') ??
    document.querySelector('app-load-error');

  function fail(f: ComponentFixture<unknown>, status: number): void {
    // Location manager is moved to <body>, so look there too.
    for (const request of http.match(() => true))
      if (!request.cancelled)
        request.flush(status === 429 ? { detail: WAIT } : { title: 'Error' }, {
          status,
          statusText: 'x',
          headers: { 'content-type': 'application/problem+json' },
        });
    f.detectChanges();
  }

  for (const host of HOSTS) {
    it(`${host.name}: a 429 says the wait and holds Retry until it ends`, fakeAsync(() => {
      const f = open(host);
      fail(f, 429);
      const shown = panel(f)!;
      expect(shown.querySelector('.empty-title')!.textContent!.trim()).toBe(host.own);
      expect(shown.querySelector('.empty-sub')!.textContent!.trim()).toBe(WAIT);
      const button = shown.querySelector('button')!;
      expect(button.getAttribute('aria-disabled')).toBe('true');
      button.click();
      expect(http.match(() => true).length)
        .withContext('held retry')
        .toBe(0);
      tick(36_999);
      f.detectChanges();
      expect(button.getAttribute('aria-disabled')).toBe('true');
      tick(1);
      f.detectChanges();
      expect(button.getAttribute('aria-disabled')).toBeNull();
      button.click();
      expect(http.match(() => true).length)
        .withContext('retry after the wait')
        .toBeGreaterThan(0);
      f.destroy();
      flush();
    }));

    it(`${host.name}: a 500 keeps its own sentence and says the server failed`, fakeAsync(() => {
      const f = open(host);
      fail(f, 500);
      const shown = panel(f)!;
      expect(shown.querySelector('.empty-title')!.textContent!.trim()).toBe(host.own);
      expect(shown.querySelector('.empty-sub')!.textContent!.trim()).toBe(
        'The server had a fault. Try again in a moment.',
      );
      expect(shown.querySelector('button')!.getAttribute('aria-disabled')).toBeNull();
      f.destroy();
      flush();
    }));
  }
});
