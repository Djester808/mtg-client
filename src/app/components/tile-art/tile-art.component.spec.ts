import { Component, NgZone } from '@angular/core';
import {
  ComponentFixture,
  TestBed,
  discardPeriodicTasks,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { TileArtComponent } from './tile-art.component';

@Component({
  standalone: true,
  imports: [TileArtComponent],
  template: `<app-tile-art cover [src]="url" /><app-tile-art [src]="url" />`,
})
class CoverAndCardComponent {
  url = 'https://cards.scryfall.io/normal/front/a/b/card.jpg';
}

it('requests art only for the cover and keeps the same printing framed as a card', () => {
  // Observe the native requests without ever sending them.
  const src = spyOnProperty(HTMLImageElement.prototype, 'src', 'set');
  const fixture = TestBed.createComponent(CoverAndCardComponent);
  fixture.detectChanges();
  expect(src.calls.allArgs()).toEqual([
    ['https://cards.scryfall.io/art_crop/front/a/b/card.jpg'],
    [fixture.componentInstance.url],
  ]);
});

describe('Tile art recovery', () => {
  let visible: (el: Element, on: boolean) => void;
  let observed: Set<Element>;
  let disconnected: number;
  let tab: DocumentVisibilityState;
  let made: ComponentFixture<TileArtComponent>[];

  beforeEach(() => {
    let report: IntersectionObserverCallback = () => {};
    observed = new Set();
    disconnected = 0;
    tab = 'visible';
    made = [];
    spyOnProperty(document, 'visibilityState').and.callFake(() => tab);
    spyOn(window, 'IntersectionObserver').and.callFake(function (cb) {
      report = cb;
      return {
        observe: (el: Element) => observed.add(el),
        unobserve: (el: Element) => observed.delete(el),
        disconnect: () => disconnected++,
      } as unknown as IntersectionObserver;
    });
    visible = (el, on) =>
      report(
        [{ target: el, isIntersecting: on } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
  });
  afterEach(() => {
    made.forEach((f) => f.destroy());
    document.body.querySelectorAll('[data-tile-test]').forEach((n) => n.remove());
  });

  function picture(src: string | null = '/scan?v=1') {
    const f = TestBed.createComponent(TileArtComponent);
    made.push(f);
    const el: HTMLElement = f.nativeElement;
    f.componentRef.setInput('name', 'Sol Ring');
    function set(url: string | null) {
      f.componentRef.setInput('src', url);
      f.detectChanges();
    }
    set(src);
    const img = () => el.querySelector('img');
    let seen: HTMLImageElement | null = null;
    /** True once per new image, which is one request. */
    function asked() {
      const now = img();
      const fresh = now !== seen;
      seen = now;
      return fresh;
    }
    asked();
    function answer(event: 'load' | 'error') {
      img()!.dispatchEvent(new Event(event));
      f.detectChanges();
    }
    function fail() {
      answer('error');
      visible(el, true);
    }
    return { el, f, img, asked, answer, fail, set };
  }
  const tiles = (n: number) => Array.from({ length: n }, () => picture());
  const asking = (all: ReturnType<typeof tiles>) => all.filter((a) => a.asked());

  it('uses the full text size from 150px on a failed face with room for the name', () => {
    const a = picture();
    a.f.componentRef.setInput('framed', true);
    a.el.classList.add('fixed-face', 'scan');
    a.el.setAttribute('data-large-text', '');
    a.el.style.cssText = 'width:149px;--text-scale:2;font-family:"DejaVu Sans"';
    a.fail();
    const label = a.el.querySelector('b')!;
    expect(label.textContent).toBe('Sol Ring');
    const message = a.el.querySelector('.message')!;
    expect(parseFloat(getComputedStyle(message).fontSize)).toBeCloseTo(13.41);
    // Full size up to the app's 160%; past that it grows only with the face.
    for (const scale of [1.6, 2])
      for (const width of [150, 155, 159]) {
        a.el.style.width = width + 'px';
        a.el.style.setProperty('--text-scale', String(scale));
        const size = Math.min(12 * scale, width * 0.128);
        for (const text of [message, label])
          expect(parseFloat(getComputedStyle(text).fontSize))
            .withContext(`${width} at ${scale}`)
            .toBeCloseTo(size);
        expect(a.el.scrollHeight).toBe(a.el.clientHeight);
      }
  });

  it('keeps long two-sided names whole from 150px to 159px at large and double text', () => {
    const names = [
      'Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel',
      'Ulrich of the Krallenhorde // Ulrich, Uncontested Alpha',
    ];
    const cut: string[] = [];
    for (const font of ['"DejaVu Sans"', '"Segoe UI"'])
      for (const name of names) {
        const a = picture();
        a.f.componentRef.setInput('name', name);
        a.f.componentRef.setInput('framed', true);
        a.el.classList.add('fixed-face', 'scan');
        a.el.setAttribute('data-large-text', '');
        a.fail();
        // A forum post's card also keeps its name below the quantity badge.
        for (const top of [() => '8px', (scale: number) => `${12 + 16 * scale}px`])
          for (const scale of [1.6, 2])
            for (const width of [150, 155, 159]) {
              a.el.style.cssText = `width:${width}px;--text-scale:${scale};font-family:${font};--tile-name-top:${top(scale)}`;
              const where = `${font} ${width} x${scale} top ${top(scale)} ${name}`;
              const message = a.el.querySelector('.message')!;
              const label = message.querySelector('b')!;
              if (message.scrollHeight > message.clientHeight) cut.push(`cut: ${where}`);
              if (message.scrollWidth > message.clientWidth) cut.push(`wide: ${where}`);
              // One box for each word: two mean the word broke over two lines.
              for (const word of name.matchAll(/[A-Za-z]+/g)) {
                const range = document.createRange();
                range.setStart(label.firstChild!, word.index!);
                range.setEnd(label.firstChild!, word.index! + word[0].length);
                if (range.getClientRects().length > 1) cut.push(`split ${word[0]}: ${where}`);
              }
            }
      }
    expect(cut).toEqual([]);
  });

  it('gives a small failed face to the whole two-sided name at large text', () => {
    const a = picture();
    const name = 'Archangel Avacyn // Avacyn, the Purifier';
    a.f.componentRef.setInput('name', name);
    a.f.componentRef.setInput('framed', true);
    a.el.classList.add('fixed-face', 'scan');
    a.el.style.cssText = 'width:150px;--text-scale:2;font-family:"DejaVu Sans"';
    const wrapper = document.createElement('div');
    wrapper.setAttribute('data-tile-test', '');
    wrapper.setAttribute('data-large-text', '');
    document.body.append(wrapper);
    wrapper.append(a.el);
    a.fail();
    const note = a.el.querySelector('.message span')!;
    expect(getComputedStyle(note).display).toBe('none');
    const label = a.el.querySelector('b')!;
    expect(label.textContent).toBe(name);
    expect(label.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(a.el.scrollHeight).toBe(a.el.clientHeight);
    a.el.style.width = '239px';
    expect(getComputedStyle(note).display).toBe('none');
    a.el.style.width = '240px';
    expect(getComputedStyle(note).display).toBe('block');
    wrapper.removeAttribute('data-large-text');
    a.el.style.cssText = 'width:150px;--text-scale:1';
    expect(getComputedStyle(note).display).toBe('block');
  });

  it('keeps the reader’s text size on a face with room for the whole name', () => {
    const a = picture();
    const name = 'Invasion of New Capenna // Holy Frazzle-Cannon';
    a.f.componentRef.setInput('name', name);
    a.f.componentRef.setInput('framed', true);
    a.el.classList.add('fixed-face', 'scan');
    a.el.style.cssText = 'width:160px;--text-scale:2;font-family:"DejaVu Sans"';
    a.el.setAttribute('data-large-text', '');
    a.fail();
    const message = a.el.querySelector('.message')!;
    expect(getComputedStyle(message).fontSize).toBe('24px');
    expect(a.el.scrollHeight).toBe(a.el.clientHeight);
  });

  it('uses the icon below 90px on a fixed face and the card name from 90px, even without a URL', () => {
    const a = picture(null);
    a.el.classList.add('fixed-face');
    a.f.componentRef.setInput('framed', true);
    a.f.detectChanges();
    document.body.append(a.el);
    for (const width of [89, 90]) {
      a.el.style.width = width + 'px';
      const message = a.el.querySelector('.message')!;
      const icon = a.el.querySelector('.bi-image')!;
      expect(icon).not.toBeNull();
      expect(getComputedStyle(icon).display).toBe(width < 90 ? 'grid' : 'none');
      expect(getComputedStyle(message).display).toBe(width < 90 ? 'none' : 'grid');
      expect(message.textContent).toBe('Sol Ring');
    }
  });

  it('keeps the frame and shows the failure sentence only from 90px', fakeAsync(() => {
    for (const width of [89, 90]) {
      const a = picture();
      a.f.componentRef.setInput(
        'name',
        'Sol Ring with a very long name that cannot resize its picture',
      );
      a.f.componentRef.setInput('framed', true);
      a.f.detectChanges();
      a.el.style.width = width + 'px';
      a.el.style.aspectRatio = '5 / 7';
      document.body.append(a.el);
      const height = () => a.el.getBoundingClientRect().height;
      const original = height();
      tick(121);
      expect(a.el.textContent).toContain('Sol Ring');
      expect(height()).toBe(original);
      a.fail();
      const note = a.el.querySelector('.message span')!;
      expect(note.textContent).toBe("Picture didn't load");
      expect(getComputedStyle(note).display).toBe(width < 90 ? 'none' : 'block');
      expect(a.el.getAttribute('aria-hidden')).toBe('true');
      expect(height()).toBe(original);
      tick(5000);
      a.answer('load');
      expect(height()).toBe(original);
      expect(a.el.querySelector('.message')).toBeNull();
    }
  }));

  it('fills the slot it frames, and grows past it for its words only when asked', fakeAsync(() => {
    const a = picture();
    a.f.componentRef.setInput('framed', true);
    const slot = document.createElement('div');
    slot.dataset['tileTest'] = '';
    slot.style.cssText = 'width: 100px; height: 140px; --text-scale: 2';
    slot.append(a.el);
    document.body.append(slot);
    a.fail();
    expect(a.el.getBoundingClientRect().width).toBe(100);
    expect(a.el.getBoundingClientRect().height).toBe(140);

    slot.style.height = 'auto';
    a.el.style.aspectRatio = '5 / 7';
    a.el.classList.add('grows');
    const box = a.el.getBoundingClientRect();
    const words = a.el.querySelector('.message')!.getBoundingClientRect();
    expect(box.height).toBeGreaterThan(140);
    expect(words.bottom).toBeLessThanOrEqual(box.bottom);
    a.f.destroy();
  }));

  it('keeps a decorative frame visible without a second name while its image is unavailable', fakeAsync(() => {
    const a = picture(null);
    a.f.componentRef.setInput('framed', true);
    a.f.componentRef.setInput('name', '');
    a.set('/other');
    tick(120);
    expect(a.el.querySelector('.bi-image')).not.toBeNull();
    a.fail();
    expect(a.el.querySelector('.bi-image')).not.toBeNull();
    expect(a.el.textContent?.trim()).toBe('');
    expect(a.el.getAttribute('aria-hidden')).toBe('true');
    a.f.destroy();
  }));

  it('asks again for the same address, keeps the words meanwhile and stops after three tries once others load', fakeAsync(() => {
    const a = picture();
    a.fail();
    picture('/other').answer('load');
    for (const ms of [5000, 15000, 45000]) {
      tick(ms - 1);
      expect(a.asked()).toBeFalse();
      tick(1);
      expect(a.asked()).toBeTrue();
      expect(a.img()!.getAttribute('src')).toBe('/scan?v=1');
      expect(a.el.textContent).toContain("Picture didn't load");
      a.answer('error');
    }
    tick(600_000);
    expect(a.asked()).toBeFalse();
  }));

  it('keeps a missing address name-only and avoids flashing a cached image', fakeAsync(() => {
    const a = picture(null);
    tick(120000);
    expect(a.img()).toBeNull();
    expect(a.el.textContent?.trim()).toBe('Sol Ring');
    a.set('/cached');
    expect(a.el.textContent?.trim()).toBe('');
    a.answer('load');
    tick(200);
    a.f.detectChanges();
    expect(a.el.textContent?.trim()).toBe('');
    expect(a.el.classList).not.toContain('no-cover');
  }));

  it('sends one test request, then three at a time once it succeeds', fakeAsync(() => {
    const all = tiles(8);
    all.forEach((a) => a.fail());
    tick(5000);
    const [probe, ...more] = asking(all);
    expect(more.length).toBe(0);
    probe.answer('load');
    const first = asking(all);
    expect(first.length).toBe(3);
    first.forEach((a) => a.answer('load'));
    const second = asking(all);
    expect(second.length).toBe(3);
    second.forEach((a) => a.answer('load'));
    const last = asking(all);
    expect(last.length).toBe(1);
    last[0].answer('load');
    expect(all.every((a) => !a.el.textContent!.trim())).toBeTrue();
  }));

  it('asks for 500 failed pictures one test and three at a time, never for removed or hidden ones', fakeAsync(() => {
    const all = tiles(500);
    all.forEach((a) => a.fail());
    const removed = all.slice(0, 100);
    const hidden = all.slice(100, 200);
    removed.forEach((a) => a.f.destroy());
    hidden.forEach((a) => visible(a.el, false));
    const rest = all.slice(100);
    let requests = 0;
    let most = 0;
    const out = () => {
      const fresh = asking(rest);
      expect(fresh.filter((a) => hidden.includes(a)).length).toBe(0);
      requests += fresh.length;
      most = Math.max(most, fresh.length);
      return fresh;
    };
    tick(4999);
    expect(out().length).toBe(0);
    tick(1);
    let batch = out();
    expect(batch.length).toBe(1);
    while (batch.length) {
      batch.forEach((a) => a.answer('load'));
      batch = out();
    }
    expect(most).toBe(3);
    expect(requests).toBe(300);
    made.forEach((f) => f.destroy());
  }));

  it('waits longer after each failed test request, then asks every two minutes', fakeAsync(() => {
    const all = tiles(2);
    all.forEach((a) => a.fail());
    for (const ms of [5000, 15000, 45000, 120000, 120000, 120000, 120000]) {
      tick(ms - 1);
      expect(asking(all).length).toBe(0);
      tick(1);
      const out = asking(all);
      expect(out.length).toBe(1);
      out[0].answer('error');
    }
    made.forEach((f) => f.destroy());
  }));

  it('gets past missing pictures first in line to the good ones once the server is well', fakeAsync(() => {
    const all = tiles(6);
    all.forEach((a) => a.fail());
    const missing = all.slice(0, 4);
    for (let minute = 0; minute < 10; minute++) {
      tick(120000);
      for (let out = asking(all); out.length; out = asking(all))
        out.forEach((a) => a.answer(missing.includes(a) ? 'error' : 'load'));
    }
    expect(all.slice(4).map((a) => a.el.textContent!.trim())).toEqual(['', '']);
    made.forEach((f) => f.destroy());
  }));

  it('starts again with the short wait when the tab is shown', fakeAsync(() => {
    const a = picture();
    a.fail();
    for (const ms of [5000, 15000, 45000]) {
      tick(ms);
      a.asked();
      a.answer('error');
    }
    tab = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    tab = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    tick(5000);
    expect(a.asked()).toBeTrue();
    made.forEach((f) => f.destroy());
  }));

  it('sends nothing from a hidden tab, for a covered tile or for one that left the screen', fakeAsync(() => {
    const a = picture();
    a.fail();
    tab = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    tick(60000);
    expect(a.asked()).toBeFalse();
    tab = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    // Under Build the deck page is inert.
    const behind = document.createElement('div');
    behind.setAttribute('data-tile-test', '');
    behind.setAttribute('inert', '');
    document.body.append(behind);
    behind.append(a.el);
    tick(5000);
    expect(a.asked()).toBeFalse();
    behind.removeAttribute('inert');
    visible(a.el, false);
    tick(5000);
    expect(a.asked()).toBeFalse();
    visible(a.el, true);
    tick(5000);
    expect(a.asked()).toBeTrue();
    discardPeriodicTasks();
  }));

  it('takes one of several online events inside a wait', fakeAsync(() => {
    const all = tiles(3);
    all.forEach((a) => a.fail());
    window.dispatchEvent(new Event('online'));
    const out = asking(all);
    expect(out.length).toBe(1);
    out[0].answer('error');
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('online'));
    expect(asking(all).length).toBe(0);
    made.forEach((f) => f.destroy());
  }));

  it('gives back its one observer and its listeners when the last tile goes', fakeAsync(() => {
    const removed = spyOn(window, 'removeEventListener').and.callThrough();
    const unheard = spyOn(document, 'removeEventListener').and.callThrough();
    const all = tiles(3);
    all.forEach((a) => a.fail());
    expect(window.IntersectionObserver).toHaveBeenCalledTimes(1);
    all[0].f.destroy();
    all[1].set('/other');
    expect(observed.size).toBe(1);
    expect(disconnected).toBe(0);
    expect(all[1].el.textContent).not.toContain("Picture didn't load");
    all[2].f.destroy();
    expect(disconnected).toBe(1);
    expect(removed).toHaveBeenCalledWith('online', jasmine.any(Function));
    expect(unheard).toHaveBeenCalledWith('visibilitychange', jasmine.any(Function));
    all[1].f.destroy();
    // No tick: fakeAsync fails the test if a timer was left behind.
  }));

  it('tells the app about a picture only when it fails or comes back', fakeAsync(() => {
    const a = picture();
    const run = spyOn(TestBed.inject(NgZone), 'run').and.callThrough();
    // Dispatched by hand: the fixture's own detectChanges runs in the zone.
    const send = (event: 'load' | 'error') => a.img()!.dispatchEvent(new Event(event));
    send('load');
    expect(run).not.toHaveBeenCalled();
    a.set('/other');
    run.calls.reset();
    send('error');
    expect(run).toHaveBeenCalled();
    visible(a.el, true);
    tick(5000);
    run.calls.reset();
    send('error');
    expect(run).not.toHaveBeenCalled();
    a.f.destroy();
  }));
});
