import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { CardFilters } from '../../models/card-filters';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { CollectionFiltersComponent } from './collection-filters.component';
import { IntroState } from '../../shared/intro-state';

// The panel's history entry (MtgEngine#1014). The browser's history is faked here;
// playwright/filters-back.spec.ts uses the real one.
describe('Collection filters and the Back button', () => {
  let fixture: ComponentFixture<CollectionFiltersComponent>;
  let state: Record<string, unknown>;
  let pushed: jasmine.Spy;
  let back: jasmine.Spy;
  const isPhone = signal(false);
  const isTouch = signal(false);
  const query = (selector: string): HTMLElement => fixture.nativeElement.querySelector(selector);
  const trigger = () => query('.filters-trigger');
  const expanded = () => trigger().getAttribute('aria-expanded');
  const click = (selector: string) => {
    query(selector).click();
    fixture.detectChanges();
  };
  /** The browser lands on an entry with this state. */
  const land = (next: Record<string, unknown>) => {
    state = next;
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
    fixture.detectChanges();
  };
  const held = { filtersPanel: true };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CollectionFiltersComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    isPhone.set(false);
    isTouch.set(false);
    Object.assign(TestBed.inject(BreakpointsService), { isPhone, isTouch });
    state = { navigationId: 3 };
    pushed = spyOn(history, 'pushState').and.callFake((data) => (state = data));
    spyOnProperty(history, 'state').and.callFake(() => state);
    back = spyOn(history, 'back');
    fixture = TestBed.createComponent(CollectionFiltersComponent);
    fixture.componentRef.setInput('filters', new CardFilters());
    fixture.detectChanges();
  });
  afterEach(() => fixture.destroy());

  for (const [device, phone, touch] of [
    ['a phone', true, false],
    ['a touch screen', false, true],
  ] as const) {
    it(`takes one entry on ${device} and gives it back on Done`, () => {
      isPhone.set(phone);
      isTouch.set(touch);
      click('.filters-trigger');
      expect(state).toEqual({ navigationId: 3, filtersPanel: true });
      click('.done');
      expect(pushed).toHaveBeenCalledTimes(1);
      expect(back).toHaveBeenCalledTimes(1);
    });
  }

  it('leaves history alone with a mouse', () => {
    click('.filters-trigger');
    click('.done');
    expect(pushed).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
  });

  it('shades the page under a popover only where Back closes it', () => {
    click('.filters-trigger');
    expect(query('.filter-scrim')).toBeNull();
    click('.done');
    isTouch.set(true);
    click('.filters-trigger');
    query('.filter-scrim').click();
    fixture.detectChanges();
    expect(expanded()).toBe('false');
  });

  it('closes on Back, without going back a second time', () => {
    isTouch.set(true);
    click('.filters-trigger');
    land({ navigationId: 3 });
    expect(expanded()).toBe('false');
    expect(document.activeElement).toBe(trigger());
    expect(back).not.toHaveBeenCalled();
  });

  it('stays open when a layer over it goes back to its entry', () => {
    isTouch.set(true);
    click('.filters-trigger');
    land(held);
    expect(expanded()).toBe('true');
  });

  it('opens again on Forward onto its entry, and takes no second one', () => {
    isTouch.set(true);
    land(held);
    expect(expanded()).toBe('true');
    expect(pushed).not.toHaveBeenCalled();
  });

  it('stays closed when Back has nothing to do with it', () => {
    land({ navigationId: 2 });
    expect(expanded()).toBe('false');
  });

  it('gives a popover dropdown the Back, and takes its own entry again', () => {
    isTouch.set(true);
    fixture.componentRef.setInput('binderId', 'binder');
    // A new binder closes an open panel: let the input land first.
    fixture.detectChanges();
    click('.filters-trigger');
    TestBed.inject(HttpTestingController)
      .expectOne('/api/collections/binder/filter-choices')
      .flush({ types: [], tags: ['Trade'] });
    fixture.detectChanges();
    const tag = query('.tag-field .asm-btn');
    tag.click();
    fixture.detectChanges();
    land({ navigationId: 3 });
    expect(tag.getAttribute('aria-expanded')).toBe('false');
    expect(expanded()).toBe('true');
    expect(state).toEqual({ navigationId: 3, filtersPanel: true });
    land({ navigationId: 3 });
    expect(expanded()).toBe('false');
  });

  it('takes an entry when a mouse window narrows while it is open, and only then', () => {
    isPhone.set(true);
    TestBed.flushEffects();
    expect(pushed).not.toHaveBeenCalled();
    isPhone.set(false);
    TestBed.flushEffects();
    click('.filters-trigger');
    isPhone.set(true);
    TestBed.flushEffects();
    expect(state).toEqual({ navigationId: 3, filtersPanel: true });
  });

  it('gives the entry back when its page takes it down open', () => {
    isTouch.set(true);
    click('.filters-trigger');
    fixture.destroy();
    expect(back).toHaveBeenCalledTimes(1);
  });

  /** A second panel, as a reload or a return to the page builds it. */
  const rebuild = async () => {
    fixture.destroy();
    fixture = TestBed.createComponent(CollectionFiltersComponent);
    fixture.componentRef.setInput('filters', new CardFilters());
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it('opens when it starts on its own entry, and takes no second one', async () => {
    // Nothing is on its way out: an earlier test's faked Back lands here.
    land({ navigationId: 3 });
    isTouch.set(true);
    state = { ...held };
    await rebuild();
    expect(expanded()).toBe('true');
    expect(pushed).not.toHaveBeenCalled();
  });

  it('waits for the intro to end before it opens on its entry', async () => {
    land({ navigationId: 3 });
    isTouch.set(true);
    state = { ...held };
    const intro = TestBed.inject(IntroState).playing;
    intro.set(true);
    await rebuild();
    land({ ...held });
    expect(expanded()).toBe('false');
    intro.set(false);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(expanded()).toBe('true');
  });

  it('does not open once it has already left the page', async () => {
    land({ navigationId: 3 });
    state = { ...held };
    const gone = TestBed.createComponent(CollectionFiltersComponent);
    gone.componentRef.setInput('filters', new CardFilters());
    gone.detectChanges();
    const opening = spyOn(gone.componentInstance, 'toggle');
    (gone.nativeElement as HTMLElement).remove();
    await Promise.resolve();
    expect(opening).not.toHaveBeenCalled();
  });

  // The binder's header draws its tools unseen while it loads (MtgEngine#1194): a panel opened
  // then takes no focus, the page's name takes it, and that closes the panel.
  it('opens on its entry once the page is drawn, not while it is unseen', async () => {
    land({ navigationId: 3 });
    isTouch.set(true);
    state = { ...held };
    fixture.destroy();
    fixture = TestBed.createComponent(CollectionFiltersComponent);
    fixture.componentRef.setInput('filters', new CardFilters());
    const host = fixture.nativeElement as HTMLElement;
    host.style.visibility = 'hidden';
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    expect(expanded()).toBe('false');
    host.style.visibility = '';
    await settle();
    expect(expanded()).toBe('true');
    expect(document.activeElement).toBe(query('.done'));
    expect(pushed).not.toHaveBeenCalled();
  });

  it('stays closed when built while its entry is being given back', async () => {
    isTouch.set(true);
    click('.filters-trigger');
    await rebuild();
    expect(expanded()).toBe('false');
    land({ navigationId: 3 });
    expect(expanded()).toBe('false');
  });

  it('closes once when a finger swipes on the scrim, not when it only rests', () => {
    isTouch.set(true);
    click('.filters-trigger');
    const scrim = query('.filter-scrim');
    const send = (type: string, clientX: number, clientY: number) => {
      const touches = [new Touch({ identifier: 1, target: scrim, clientX, clientY })];
      scrim.dispatchEvent(new TouchEvent(type, { touches }));
      fixture.detectChanges();
    };
    send('touchstart', 100, 40);
    send('touchmove', 100, 56);
    expect(expanded()).toBe('true');
    send('touchmove', 100, 57);
    expect(expanded()).toBe('false');
    send('touchmove', 100, 90);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('gives nothing back when taken down closed, even on its entry', () => {
    state = { ...held };
    fixture.destroy();
    expect(back).not.toHaveBeenCalled();
  });
});
