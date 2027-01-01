import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { CollectionFiltersComponent } from './collection-filters.component';
import { HostSheet } from './filter-tokens';

// A page with filters of its own in the shared sheet (MtgEngine#1195). The browser's history is
// faked here; playwright/explore-filter-sheet.spec.ts uses the real one.
@Component({
  standalone: true,
  imports: [CollectionFiltersComponent],
  template: `<app-collection-filters [host]="sheet()">
    <input cfSheet aria-label="Own control" />
  </app-collection-filters>`,
})
class HostPageComponent {
  readonly names = signal(['Red', 'Rare']);
  readonly cleared = jasmine.createSpy('clear').and.callFake(() => this.names.set([]));
  readonly restore = jasmine.createSpy('restore');
  readonly sheet = signal<HostSheet>(this.make());
  make(): HostSheet {
    return {
      key: 'own',
      count: '3 of 5 cards',
      tokens: this.names().map((name) => ({
        name,
        remove: () => {
          this.names.update((all) => all.filter((n) => n !== name));
        },
      })),
      clear: () => this.cleared(),
      keepAddress: () => this.restore,
    };
  }
  /** What a real page's computed does once its own state has moved. */
  redraw(): void {
    this.sheet.set(this.make());
  }
}

describe('Collection filters with a host page', () => {
  let fixture: ComponentFixture<HostPageComponent>;
  let state: Record<string, unknown>;
  let back: jasmine.Spy;
  const isPhone = signal(true);
  const query = (selector: string): HTMLElement => fixture.nativeElement.querySelector(selector);
  const chips = () =>
    [...fixture.nativeElement.querySelectorAll('.filter-token')].map((el: HTMLElement) =>
      el.textContent!.trim(),
    );
  const click = (selector: string) => {
    query(selector).click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HostPageComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    Object.assign(TestBed.inject(BreakpointsService), { isPhone, isTouch: signal(true) });
    state = {};
    spyOn(history, 'pushState').and.callFake((data) => (state = data));
    spyOnProperty(history, 'state').and.callFake(() => state);
    back = spyOn(history, 'back');
    fixture = TestBed.createComponent(HostPageComponent);
    fixture.detectChanges();
  });
  afterEach(() => fixture.destroy());

  it('shows the page count, chips and controls, and marks history with the page key', () => {
    expect(chips()).toEqual(['Red', 'Rare']);
    expect(query('.badge-count').textContent).toContain('2');
    click('.filters-trigger');
    expect(query('.binder-panel').textContent).toContain('3 of 5 cards');
    expect(query('.binder-panel [aria-label="Own control"]')).not.toBeNull();
    expect(query('.phone-options')).toBeNull();
    expect(state['filtersPanel']).toBe('own');
  });

  it('puts focus in the place of a removed chip once the page has dropped it', fakeAsync(() => {
    document.body.appendChild(fixture.nativeElement);
    click('.filter-token');
    fixture.componentInstance.redraw();
    fixture.detectChanges();
    tick();
    expect(chips()).toEqual(['Rare']);
    expect(document.activeElement).toBe(query('.filter-token'));
    click('.filter-token');
    fixture.componentInstance.redraw();
    fixture.detectChanges();
    flush();
    expect(document.activeElement).toBe(query('.filters-trigger'));
    fixture.nativeElement.remove();
  }));

  it('leaves Clear all to the page', () => {
    click('.filter-tokens .clear');
    expect(fixture.componentInstance.cleared).toHaveBeenCalledTimes(1);
  });

  it('writes the address again after giving its history entry back', fakeAsync(() => {
    click('.filters-trigger');
    click('.done');
    const restore = fixture.componentInstance.restore;
    expect(back).toHaveBeenCalledTimes(1);
    tick();
    expect(restore).not.toHaveBeenCalled();
    state = {};
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
    expect(restore).not.toHaveBeenCalled();
    tick();
    expect(restore).toHaveBeenCalledTimes(1);
  }));

  it('writes the address again when Back has already landed', fakeAsync(() => {
    click('.filters-trigger');
    state = {};
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
    tick();
    expect(back).not.toHaveBeenCalled();
    expect(fixture.componentInstance.restore).toHaveBeenCalledTimes(1);
  }));
});
