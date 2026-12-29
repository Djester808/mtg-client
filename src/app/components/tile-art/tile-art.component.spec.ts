import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { TileArtComponent } from './tile-art.component';
import { TileRetryQueue } from './tile-retry-queue';

describe('Tile art recovery', () => {
  let visible: (el: Element, on: boolean) => void;
  beforeEach(() => {
    const observers = new Map<Element, IntersectionObserverCallback>();
    spyOn(window, 'IntersectionObserver').and.callFake(function (cb) {
      return {
        observe: (el: Element) => observers.set(el, cb),
        unobserve: (el: Element) => observers.delete(el),
        disconnect: () => {},
      } as unknown as IntersectionObserver;
    });
    visible = (el, on) =>
      observers.get(el)?.(
        [{ target: el, isIntersecting: on } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
  });
  function picture(src: string | null = '/scan?v=1') {
    const f = TestBed.createComponent(TileArtComponent);
    const el: HTMLElement = f.nativeElement;
    f.componentRef.setInput('name', 'Sol Ring');
    function set(url: string | null) {
      f.componentRef.setInput('src', url);
      f.detectChanges();
    }
    set(src);
    const img = () => el.querySelector('img');
    function fail() {
      img()?.dispatchEvent(new Event('error'));
      f.detectChanges();
      visible(el, true);
    }
    function url() {
      f.detectChanges();
      return img()?.getAttribute('src');
    }
    return { el, f, img, fail, url, set };
  }
  it('keeps the name and error stable through fresh attempts at 5, 15, 45 then 120 seconds', fakeAsync(() => {
    const a = picture();
    tick(150);
    a.f.detectChanges();
    expect(a.el.textContent).toContain('Sol Ring');
    for (const ms of [5000, 15000, 45000, 120000, 120000]) {
      const old = a.url();
      a.fail();
      expect(a.el.textContent).toContain("Picture didn't load");
      tick(ms - 1);
      expect(a.url()).toBe(old);
      tick(1);
      expect(a.url()).toMatch(/^\/scan\?v=1&.+/);
      expect(a.url()).not.toBe(old);
      expect(a.el.textContent).toContain("Picture didn't load");
    }
    a.img()?.dispatchEvent(new Event('load'));
    a.f.detectChanges();
    expect(a.el.textContent?.trim()).toBe('');
    // No tick: a loaded picture leaves no timer, or fakeAsync fails the test.
  }));
  it('keeps a missing address name-only and avoids flashing a cached image', fakeAsync(() => {
    const a = picture(null);
    window.dispatchEvent(new Event('online'));
    tick(120000);
    expect(a.url()).toBeUndefined();
    expect(a.el.textContent?.trim()).toBe('Sol Ring');
    a.set('/cached');
    expect(a.el.textContent?.trim()).toBe('');
    a.img()?.dispatchEvent(new Event('load'));
    tick(200);
    a.f.detectChanges();
    expect(a.el.textContent?.trim()).toBe('');
  }));
  it('pauses off screen, retries online, resets on a new face and cancels on destroy', fakeAsync(() => {
    const a = picture();
    a.fail();
    visible(a.el, false);
    tick(6000);
    window.dispatchEvent(new Event('online'));
    expect(a.url()).toBe('/scan?v=1');
    visible(a.el, true);
    window.dispatchEvent(new Event('online'));
    expect(a.url()).toContain('&');
    a.fail();
    a.set('/other');
    expect(a.el.textContent).not.toContain("Picture didn't load");
    a.fail();
    tick(5000);
    expect(a.url()).toMatch(/^\/other\?/);
    a.fail();
    const enqueue = spyOn(TestBed.inject(TileRetryQueue), 'enqueue');
    a.f.destroy();
    window.dispatchEvent(new Event('online'));
    expect(enqueue).not.toHaveBeenCalled();
    // No tick: fakeAsync fails the test if destroy left the retry timer behind.
  }));
  it('runs six retries across the page and gives the next tile a released slot', fakeAsync(() => {
    const tiles = Array.from({ length: 8 }, () => picture());
    tiles.forEach((a) => a.fail());
    tick(5000);
    const running = () => tiles.filter((a) => a.url()?.includes('&')).length;
    expect(running()).toBe(6);
    tiles[0].img()?.dispatchEvent(new Event('load'));
    expect(running()).toBe(7);
    tiles[1].f.destroy();
    expect(tiles[7].url()).toContain('&');
    tiles.forEach((a) => a.f.destroy());
  }));
});
