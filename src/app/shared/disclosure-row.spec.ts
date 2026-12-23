import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';
import { RegisterComponent } from '../auth/register/register.component';
import { CollectionImportComponent } from '../components/collection-import/collection-import.component';
import { ExploreComponent } from '../explore/explore.component';
import { ExploreInsightsComponent } from '../explore/explore-insights/explore-insights.component';
import { ExploreApiService } from '../services/explore-api.service';
import { DeckApiService } from '../services/deck-api.service';
import { makeCard } from '../testing/test-factories';
import { importPrinting, importRow } from '../utils/collection-import.spec';

describe('Native disclosure rows', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        RegisterComponent,
        CollectionImportComponent,
        ExploreComponent,
        ExploreInsightsComponent,
      ],
      providers: [
        provideRouter([]),
        provideMockStore({ initialState: { auth: {} } }),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ExploreApiService,
          useValue: { directory: () => of({ commanders: [], fetchedAt: '2026-10-20' }) },
        },
        { provide: DeckApiService, useValue: { getDecks: () => of([]) } },
      ],
    });
  });

  function render<T>(fixture: ComponentFixture<T>): HTMLElement {
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    // Settle entry fades before checking marker opacity through its ancestors.
    const root: HTMLElement = fixture.nativeElement;
    root.getAnimations({ subtree: true }).forEach((animation) => {
      if (animation.effect?.getComputedTiming().iterations === 1) animation.finish();
    });
    return root;
  }

  function check(root: HTMLElement, title: string) {
    const row = Array.from(root.querySelectorAll<HTMLElement>('summary')).find((s) =>
      s.textContent?.trim().startsWith(title),
    )!;
    expect(row).withContext(title).toBeDefined();
    const details = row.parentElement as HTMLDetailsElement;
    details.open = false;
    const marker = row.querySelector<HTMLElement>(':scope > .disclosure-marker')!;
    expect(marker).withContext(title).toBeTruthy();
    function finish() {
      marker.getAnimations().forEach((a) => a.finish());
    }
    finish();
    const height = row.offsetHeight;
    expect(height).toBeGreaterThanOrEqual(44);
    // Karma loads global.scss without the app's Bootstrap Icons font and glyph rules.
    expect(marker.matches('.bi.bi-chevron-down[aria-hidden="true"]')).toBeTrue();
    expect(marker.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })).toBeTrue();
    expect(getComputedStyle(marker).transform).toBe('none');
    expect(getComputedStyle(row).boxShadow).toBe('none');
    row.click();
    finish();
    expect(details.open).toBeTrue();
    expect(getComputedStyle(marker).transform).toBe('matrix(-1, 0, 0, -1, 0, 0)');
    const reference = document.createElement('span');
    reference.style.boxShadow = 'inset 0 -2px 0 var(--accent)';
    row.appendChild(reference);
    const edge = getComputedStyle(reference).boxShadow;
    reference.remove();
    expect(edge).not.toBe('none');
    expect(getComputedStyle(row).boxShadow).toBe(edge);
    expect(getComputedStyle(row).borderBottomLeftRadius).toBe('0px');
    expect(getComputedStyle(row).borderBottomRightRadius).toBe('0px');
    expect(row.offsetHeight).toBe(height);
  }

  it('marks the terms when opened', () => {
    check(render(TestBed.createComponent(RegisterComponent)), 'Read the terms of use');
  });

  it('marks the commander directory when opened', () => {
    check(render(TestBed.createComponent(ExploreComponent)), 'Browse the full commander directory');
  });

  it('turns only the open insights markers', () => {
    const fixture = TestBed.createComponent(ExploreInsightsComponent);
    fixture.componentRef.setInput('page', {
      charts: [{ title: 'Rank over time', points: [{ label: '2026-01', value: 5 }] }],
      sections: [
        {
          tag: 'a',
          title: 'A',
          cards: [{ name: 'Card', card: makeCard({ name: 'Card' }), inclusion: 0.5, synergy: 0.1 }],
        },
      ],
    });
    const root = render(fixture);
    check(root, 'Detailed insights');
    check(root, 'Read chart values');
  });

  for (const title of ['Copy counts', 'Ready to import']) {
    it('marks the open import group ' + title, () => {
      const fixture = TestBed.createComponent(CollectionImportComponent);
      const sheet = fixture.componentInstance;
      sheet.collectionId = 'c1';
      sheet.collectionName = 'Binder';
      sheet.preview.set({
        source: 'moxfield',
        matched: 1,
        ambiguous: 0,
        unmatched: 0,
        invalid: 0,
        rows: [importRow({ match: importPrinting('clb', 'clb', '187') })],
      });
      check(render(fixture), title);
    });
  }
});
