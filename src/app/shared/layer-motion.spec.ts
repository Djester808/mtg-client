import { fakeAsync, tick } from '@angular/core/testing';
import { enterLayer, freezeFrame, Layer } from './layer-motion';

describe('layer motion', () => {
  let host: HTMLElement;
  let root: HTMLElement;
  let panel: HTMLElement;
  const leaving = (kind: Layer = 'dialog') =>
    document.querySelector<HTMLElement>(`[data-leaving="${kind}"]`)!;

  beforeEach(() => {
    host = document.createElement('section');
    root = document.createElement('div');
    panel = document.createElement('div');
    host.append(root);
    root.append(panel);
    document.body.append(host);
  });

  afterEach(() => {
    host.remove();
  });

  const updates = {
    animationend: () => panel.dispatchEvent(new Event('animationend')),
    resize: () => window.dispatchEvent(new Event('resize')),
    scroll: () => root.dispatchEvent(new Event('scroll')),
  };

  for (const phase of ['entry', ...Object.keys(updates), 'close']) {
    it(`pins the exit to the absolute menu rect measured at ${phase}`, fakeAsync(() => {
      panel.style.cssText =
        'position:absolute;inset:12px 17px 21px 24px;width:80px;height:40px;animation:none;transform:none';
      const writes = new MutationObserver(() => {});
      writes.observe(panel, { attributes: true, attributeFilter: ['style'] });
      const close = enterLayer(panel, 'menu');
      expect(writes.takeRecords().length).toBe(0);
      writes.disconnect();
      if (phase !== 'entry') panel.style.left = '56px';
      const rect = panel.getBoundingClientRect();
      updates[phase as keyof typeof updates]?.();
      if (phase !== 'close') panel.remove();
      close();
      const style = leaving('menu').style;
      expect(style.position).toBe('fixed');
      expect(style.left).toBe(rect.left + 'px');
      expect(style.top).toBe(rect.top + 'px');
      expect(style.width).toBe(rect.width + 'px');
      expect(style.height).toBe(rect.height + 'px');
      expect(style.right).toBe('auto');
      expect(style.bottom).toBe('auto');
      tick(1000);
    }));
  }

  it('ignores entrance scale and restores the live important transform', fakeAsync(() => {
    panel.style.cssText =
      'position:absolute;width:80px;height:40px;transform:scale(0.5) !important';
    const read = panel.getBoundingClientRect.bind(panel);
    spyOn(panel, 'getBoundingClientRect').and.callFake(() => {
      expect(panel.style.getPropertyPriority('transform')).toBe('important');
      return read();
    });
    const close = enterLayer(panel, 'menu');
    expect(panel.style.transform).toBe('scale(0.5)');
    expect(panel.style.getPropertyPriority('transform')).toBe('important');
    panel.remove();
    close();
    expect(leaving('menu').style.width).toBe('80px');
    expect(leaving('menu').style.height).toBe('40px');
    tick(1000);
  }));

  it('stops measuring a still connected menu after close', fakeAsync(() => {
    panel.style.cssText = 'position:absolute;width:80px;height:40px';
    const read = spyOn(panel, 'getBoundingClientRect').and.callThrough();
    enterLayer(panel, 'menu')();
    read.calls.reset();
    Object.values(updates).forEach((update) => update());
    expect(read).not.toHaveBeenCalled();
    tick(1000);
  }));

  for (const kind of ['menu', 'dialog'] as const) {
    it(`leaves the ${kind} geometry alone and mounts only menus in the popover`, fakeAsync(() => {
      host.setAttribute('popover', 'manual');
      host.showPopover();
      const layer = kind === 'menu' ? panel : root;
      layer.style.position = kind === 'menu' ? 'fixed' : 'absolute';
      const read = spyOn(layer, 'getBoundingClientRect').and.callThrough();
      const close = enterLayer(panel, kind);
      Object.values(updates).forEach((update) => update());
      layer.remove();
      close();
      expect(read).not.toHaveBeenCalled();
      expect(leaving(kind).parentElement).toBe(kind === 'menu' ? host : document.body);
      expect(leaving(kind).style.position).toBe(layer.style.position);
      tick(1000);
    }));
  }

  it('keeps a lifted menu visible and inert in its modal during exit', fakeAsync(() => {
    host.setAttribute('popover', 'manual');
    host.showPopover();
    root.setAttribute('aria-modal', 'true');
    panel.setAttribute('popover', 'manual');
    panel.textContent = 'Table';
    panel.showPopover();
    const close = enterLayer(panel, 'menu');
    panel.remove();
    close();
    const copy = leaving('menu');
    expect(copy.parentElement).toBe(root);
    expect(copy.matches(':popover-open')).toBeTrue();
    expect(copy.checkVisibility()).toBeTrue();
    expect(copy.inert).toBeTrue();
    tick(1000);
  }));

  it('can enter and close a menu with no parent', () => {
    panel.remove();
    expect(() => enterLayer(panel, 'menu')()).not.toThrow();
  });

  for (const size of ['width', 'height'] as const) {
    it(`skips an absolute menu with zero ${size} after resize`, fakeAsync(() => {
      panel.style.cssText = 'position:absolute;width:80px;height:40px';
      const close = enterLayer(panel, 'menu');
      panel.style[size] = '0';
      window.dispatchEvent(new Event('resize'));
      panel.remove();
      close();
      expect(leaving('menu')).toBeNull();
      tick(1000);
    }));
  }
  for (const kind of ['dialog', 'sheet', 'responsive', 'drawer', 'menu'] as const) {
    it(`copies the ${kind} layer and only finishes on its own panel animation`, fakeAsync(() => {
      panel.innerHTML = '<span>child</span>';
      const layer = kind === 'menu' ? panel : root;
      const close = enterLayer(panel, kind);
      expect(layer.dataset['layer']).toBe(kind);
      expect(panel.dataset['panel']).toBe(kind);
      expect(root.hasAttribute('data-layer')).toBe(kind !== 'menu');
      close();
      const copy = leaving(kind);
      expect(copy.parentElement).toBe(document.body);
      expect(copy.inert).toBeTrue();
      expect(copy.getAttribute('aria-hidden')).toBe('true');
      const moving = kind === 'menu' ? copy : copy.firstElementChild!;
      const name = getComputedStyle(moving).animationName;
      const end = (target: Element, animationName: string) =>
        target.dispatchEvent(new AnimationEvent('animationend', { bubbles: true, animationName }));
      end(copy.querySelector('span')!, name);
      expect(copy.isConnected).toBeTrue();
      end(moving, 'unrelated');
      expect(copy.isConnected).toBeTrue();
      end(moving, name);
      expect(copy.isConnected).toBeFalse();
    }));
  }

  it('removes only a pending exit of the reopened kind', fakeAsync(() => {
    enterLayer(panel, 'dialog')();
    const first = leaving();
    enterLayer(panel, 'sheet')();
    const second = leaving('sheet');
    expect(first.isConnected).toBeTrue();
    enterLayer(panel, 'dialog');
    expect(first.isConnected).toBeFalse();
    expect(second.isConnected).toBeTrue();
    tick(1000);
    expect(second.isConnected).toBeFalse();
  }));

  for (const mode of ['class', 'media']) {
    it(`skips the copy when motion is reduced by ${mode} at close`, fakeAsync(() => {
      const close = enterLayer(panel, 'dialog');
      const media = spyOn(window, 'matchMedia').and.returnValue({
        matches: mode === 'media',
      } as MediaQueryList);
      document.documentElement.classList.toggle('reduce-motion', mode === 'class');
      try {
        close();
        expect(leaving()).toBeNull();
        if (mode === 'media')
          expect(media).toHaveBeenCalledOnceWith('(prefers-reduced-motion: reduce)');
        else expect(media).not.toHaveBeenCalled();
      } finally {
        document.documentElement.classList.remove('reduce-motion');
      }
    }));
  }

  it('keeps inherited overrides without duplicating scoped rules or live attributes', fakeAsync(() => {
    const style = document.createElement('style');
    style.textContent = '[_ngcontent-test] { display: block }';
    document.head.append(style);
    try {
      panel.setAttribute('_ngcontent-test', '');
      host.style.setProperty('--local', '17px');
      document.body.style.setProperty('--unchanged', '3px');
      const stripped = ['id', 'role', 'aria-modal', 'autofocus', 'name'];
      for (const attr of stripped) {
        root.setAttribute(attr, 'root');
        panel.setAttribute(attr, 'panel');
      }
      const close = enterLayer(panel, 'dialog');
      host.remove();
      close();
      const copy = leaving();
      expect(copy.style.getPropertyValue('--local')).toBe('17px');
      expect(copy.style.getPropertyValue('--unchanged')).toBe('');
      expect(copy.style.getPropertyValue('display')).toBe('');
      expect(copy.firstElementChild!.hasAttribute('_ngcontent-test')).toBeTrue();
      for (const attr of stripped) {
        expect(copy.hasAttribute(attr)).toBeFalse();
        expect(copy.firstElementChild!.hasAttribute(attr)).toBeFalse();
      }
      expect(copy.querySelector('style')).toBeNull();
      tick(1000);
    } finally {
      style.remove();
      document.body.style.removeProperty('--unchanged');
    }
  }));

  it('restores both scroll offsets and the current selection', fakeAsync(() => {
    panel.style.cssText = 'overflow:auto;width:50px;height:50px';
    panel.innerHTML =
      '<div style="width:300px;height:300px"><select><option>A</option><option>B</option></select></div>';
    panel.querySelector('select')!.selectedIndex = 1;
    const close = enterLayer(panel, 'dialog');
    panel.scrollTo(13, 21);
    panel.dispatchEvent(new Event('scroll'));
    close();
    const copy = leaving().firstElementChild!;
    expect([copy.scrollLeft, copy.scrollTop]).toEqual([13, 21]);
    expect(copy.querySelector('select')!.value).toBe('B');
    tick(1000);
  }));

  it('copies canvas pixels and skips either zero dimension', fakeAsync(() => {
    panel.innerHTML = '<canvas></canvas><canvas width="0"></canvas><canvas height="0"></canvas>';
    const source = panel.querySelector('canvas')!;
    source.getContext('2d')!.fillRect(1, 2, 1, 1);
    const draw = spyOn(CanvasRenderingContext2D.prototype, 'drawImage').and.callThrough();
    enterLayer(panel, 'dialog')();
    expect<unknown>(draw.calls.allArgs()).toEqual([[source, 0, 0]]);
    const ctx = leaving().querySelector('canvas')!.getContext('2d')!;
    expect(ctx.getImageData(1, 2, 1, 1).data[3]).toBe(255);
    tick(1000);
  }));

  for (const [state, width, ready] of [
    [1, 8, false],
    [2, 0, false],
    [2, 8, true],
    [4, 8, true],
  ] as const) {
    it(`freezes a video at readyState ${state}, width ${width}: ${ready}`, fakeAsync(() => {
      const video = document.createElement('video');
      video.className = 'preview';
      video.id = 'live';
      panel.append(video);
      Object.defineProperties(video, {
        readyState: { value: state },
        videoWidth: { value: width },
        videoHeight: { value: 5 },
      });
      const draw = spyOn(CanvasRenderingContext2D.prototype, 'drawImage');
      if (state !== 4) freezeFrame(video); // Navigation destroys a playing preview without close().
      enterLayer(panel, 'dialog')();
      const preview = leaving().querySelector('.preview')!;
      expect(preview.id).toBe('');
      expect(preview.tagName).toBe(ready ? 'CANVAS' : 'VIDEO');
      if (ready) {
        expect<unknown>(draw.calls.allArgs()).toEqual([[video, 0, 0]]);
        const frame = preview as HTMLCanvasElement;
        expect([frame.width, frame.height]).toEqual([8, 5]);
      } else expect(draw).not.toHaveBeenCalled();
      tick(1000);
    }));
  }

  it('skips the exit when computed styles omit custom property names', fakeAsync(() => {
    host.style.setProperty('--local', '8px');
    const real = window.getComputedStyle.bind(window);
    spyOn(window, 'getComputedStyle').and.callFake((el) =>
      el === root
        ? ({
            0: 'color',
            length: 1,
            getPropertyValue: (name: string) => real(el).getPropertyValue(name),
          } as unknown as CSSStyleDeclaration)
        : real(el),
    );
    enterLayer(panel, 'dialog')();
    expect(leaving()).toBeNull();
    tick(1000);
  }));

  for (const duration of ['125ms', '0.125s']) {
    it(`removes the deck wrapper 100 ms after ${duration} without animationend`, fakeAsync(() => {
      const deck = document.createElement('app-deck-detail');
      host.append(deck);
      deck.append(root);
      const close = enterLayer(panel, 'dialog');
      const real = window.getComputedStyle.bind(window);
      spyOn(window, 'getComputedStyle').and.callFake((el) =>
        el.matches('[data-leaving] > [data-panel]')
          ? ({ animationDuration: duration } as CSSStyleDeclaration)
          : real(el),
      );
      close();
      const wrapper = leaving().parentElement!;
      expect(wrapper.tagName).toBe('APP-DECK-DETAIL');
      expect(wrapper.style.display).toBe('contents');
      expect(wrapper.inert).toBeTrue();
      tick(224);
      expect(wrapper.isConnected).toBeTrue();
      tick(1);
      expect(wrapper.isConnected).toBeFalse();
    }));
  }
});
