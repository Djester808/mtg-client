import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { CollectionToolsComponent } from './collection-tools.component';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CollectionDetailDto } from '../../models/card.models';
import { UI_PREFERENCES_KEY, UiPreferencesService } from '../../services/ui-preferences.service';
describe('Collection value and exports', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    localStorage.removeItem(UI_PREFERENCES_KEY);
    TestBed.configureTestingModule({
      imports: [CollectionToolsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideMockStore()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  it('opens the import sheet beside the exports and reloads the collection after an import', () => {
    const f = setup(),
      store = TestBed.inject(MockStore),
      dispatch = spyOn(store, 'dispatch');
    const button = Array.from((f.nativeElement as HTMLElement).querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Import CSV',
    ) as HTMLButtonElement;
    button.click();
    f.detectChanges();
    const sheet = document.querySelector('app-collection-import');
    expect(sheet?.querySelector('h2')?.textContent).toBe('Import CSV');
    expect(sheet?.textContent).toContain('All cards');
    f.componentInstance.refresh();
    expect(dispatch).toHaveBeenCalledWith(
      CollectionActions.refreshCollection({ id: 'collection' }),
    );
    (sheet?.querySelector('.import-close') as HTMLButtonElement).click();
    f.detectChanges();
    expect(document.querySelector('app-collection-import')).toBeNull();
  });
  afterEach(() => {
    http.verify();
    localStorage.removeItem(UI_PREFERENCES_KEY);
  });
  function setup() {
    const f = TestBed.createComponent(CollectionToolsComponent);
    f.componentInstance.collection = {
      id: 'collection',
      name: 'All cards',
      cards: [
        { quantity: 2, quantityFoil: 1, cardDetails: { prices: { usd: 3, usdFoil: 5 } } },
        { quantity: 1, quantityFoil: 0, cardDetails: null },
      ],
    } as CollectionDetailDto;
    f.detectChanges();
    return f;
  }
  it('values regular and foil copies separately and hides the amount from the DOM persistently', () => {
    const f = setup(),
      c = f.componentInstance;
    expect(c.valuation).toEqual({ value: 11, priced: 3, copies: 4 });
    const first = c.valuation;
    expect(c.valuation).toBe(first);
    expect(f.nativeElement.textContent).toContain('$11.00');
    c.toggleValue();
    f.detectChanges();
    expect(f.nativeElement.textContent).not.toContain('$11.00');
    expect(f.nativeElement.textContent).toContain('Value hidden');
    expect(JSON.parse(localStorage.getItem(UI_PREFERENCES_KEY)!).hideCollectionValue).toBeTrue();
    c.toggleValue();
    expect(TestBed.inject(UiPreferencesService).state().hideCollectionValue).toBeFalse();
    f.destroy();
  });
  it('opens the value chart and all ten insights and respects hidden value', () => {
    const f = setup();
    f.componentInstance.showInsights.set(true);
    f.detectChanges();
    http.expectOne('/api/collections/collection/value-history?days=90').flush([]);
    const articles = f.nativeElement.querySelectorAll('app-collection-insights article');
    expect(articles.length).toBe(11);
    expect(articles[0].querySelector('h3').textContent).toBe('Value over time');
    f.componentInstance.toggleValue();
    f.detectChanges();
    expect(f.nativeElement.querySelector('app-collection-insights').textContent).toContain(
      'Show collection value',
    );
    f.destroy();
  });
  it('downloads both formats and revokes their object URLs', fakeAsync(() => {
    const f = setup(),
      c = f.componentInstance,
      click = spyOn(HTMLAnchorElement.prototype, 'click'),
      url = spyOn(URL, 'createObjectURL').and.returnValue('blob:test'),
      revoke = spyOn(URL, 'revokeObjectURL');
    for (const format of ['csv', 'text'] as const) {
      c.download(format);
      c.download(format);
      const request = http.expectOne('/api/collections/collection/export?format=' + format);
      expect(request.request.responseType).toBe('blob');
      request.flush(new Blob(['export']));
      expect(c.busy()).toBeFalse();
      expect(c.notice()).toContain('exported');
    }
    expect(click).toHaveBeenCalledTimes(2);
    expect(click.calls.all().map((call) => (call.object as HTMLAnchorElement).download)).toEqual([
      'collection.csv',
      'collection.txt',
    ]);
    expect(url).toHaveBeenCalledTimes(2);
    tick(1000);
    expect(revoke).toHaveBeenCalledTimes(2);
    f.destroy();
  }));
  it('allows retry after a failed export', () => {
    const f = setup(),
      c = f.componentInstance;
    c.download('csv');
    http
      .expectOne('/api/collections/collection/export?format=csv')
      .flush(new Blob(), { status: 500, statusText: 'Failed' });
    expect(c.error()).toBeTruthy();
    expect(c.busy()).toBeFalse();
    f.destroy();
  });

  it('keeps Insights beside the value and the exports at the far edge (MtgEngine#309)', () => {
    // On master `space-between` over three children floated Insights in the middle of the
    // bar, attached to neither the value nor the exports.
    const f = setup();
    const frame = document.createElement('div');
    frame.style.width = '1280px';
    frame.appendChild(f.nativeElement);
    document.body.appendChild(frame);
    const bar = (f.nativeElement as HTMLElement).querySelector('.collection-tools')!;
    const value = bar.querySelector('.collection-value')!.getBoundingClientRect();
    const insights = Array.from(bar.querySelectorAll('button'))
      .find((b) => b.textContent!.trim() === 'Insights')!
      .getBoundingClientRect();
    const exports = bar.querySelector('.export-actions')!.getBoundingClientRect();
    const edge = bar.getBoundingClientRect();
    expect(insights.left - value.right).toBeLessThanOrEqual(12);
    expect(edge.right - exports.right).toBe(32);
    // The value starts on the page header's 32px inset.
    expect(value.left - edge.left).toBe(32);
    f.destroy();
    frame.remove();
  });
});
