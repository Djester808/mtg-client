import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ToastService } from '../../services/toast.service';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { ToastContainerComponent } from './toast-container.component';
import { raiseLine } from './toast-layer';
import { covered, toastObstacles } from './toast-placement';

/** MtgEngine#1078: a toast over every sheet, seen and pressable, and clear of its head. */
describe('ToastContainerComponent over sheets', () => {
  const insets = ['--nav-top', '--safe-top', '--safe-right', '--safe-bottom', '--safe-left'];
  const root = document.documentElement.style;
  const added: Element[] = [];

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ToastContainerComponent, NoopAnimationsModule] });
    insets.forEach((k) => root.setProperty(k, k === '--nav-top' ? '52px' : '0px'));
  });
  afterEach(() => {
    insets.forEach((k) => root.removeProperty(k));
    added.splice(0).forEach((e) => e.remove());
  });

  const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    css: string,
    parent: Element = document.body,
  ): HTMLElementTagNameMap[K] => {
    const el = document.createElement(tag);
    el.style.cssText = css;
    parent.appendChild(el);
    added.push(el);
    return el;
  };
  const mount = (phone = true) => {
    TestBed.overrideProvider(BreakpointsService, { useValue: { isPhone: signal(phone) } });
    const fixture = TestBed.createComponent(ToastContainerComponent);
    document.body.appendChild(fixture.nativeElement);
    added.push(fixture.nativeElement);
    fixture.detectChanges();
    return fixture;
  };
  type Fixture = ReturnType<typeof mount>;
  const show = (fixture: Fixture, message = 'Could not save the deck.'): HTMLElement => {
    TestBed.inject(ToastService).show(message, 'error', 0);
    fixture.detectChanges();
    const drawn = document.querySelectorAll<HTMLElement>('.toast:not(.is-queued)');
    return drawn[drawn.length - 1];
  };
  const count = (): number => {
    let total = 0;
    TestBed.inject(ToastService)
      .toasts$.subscribe((list) => (total = list.length))
      .unsubscribe();
    return total;
  };
  /** Events that the browser queues (toggle) and mutation records. */
  const settled = () => new Promise((resolve) => setTimeout(resolve, 60));
  const atCentre = (el: Element) => {
    const box = el.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  };
  const FULL = 'position:fixed;inset:0;width:100%;height:100%;margin:0;border:0;padding:0';
  /** A phone sheet as the View panel is one: a popover with a head and a Done button. */
  const sheet = (css = FULL) => {
    const panel = make('section', css);
    panel.setAttribute('popover', 'manual');
    panel.setAttribute('role', 'dialog');
    const head = make('header', 'display:block;height:72px', panel);
    make('button', 'height:44px', head).textContent = 'Done';
    panel.showPopover();
    return { panel, head };
  };

  it('draws a toast over a popover sheet, where its Close can be pressed', () => {
    sheet();
    const fixture = mount();
    const close = show(fixture).querySelector('.toast-close')!;
    expect(close.contains(atCentre(close))).toBeTrue();
  });

  it('goes over a sheet that opens while the toast is already up', async () => {
    const fixture = mount();
    const toast = show(fixture);
    sheet();
    await settled();
    expect(toast.contains(atCentre(toast))).toBeTrue();
  });

  // Placing a toast measures with a probe it adds to the page. A layer raised again on every
  // change of the page raised itself over its own probe without end, and the page froze.
  it('leaves a toast in a modal dialog alone when the page changes behind it', async () => {
    const dialog = make('dialog', '');
    dialog.showModal();
    const fixture = mount();
    show(fixture);
    await settled();
    const raised = spyOn(HTMLElement.prototype, 'showPopover').and.callThrough();
    make('div', '').remove();
    await settled();
    expect(raised).not.toHaveBeenCalled();
  });

  it('raises a hidden popover again while its modal dialog is still open', async () => {
    const dialog = make('dialog', FULL);
    dialog.showModal();
    const toast = show(mount());
    const layer = toast.closest<HTMLElement>('.toast-layer')!;
    await settled();
    layer.hidePopover();
    make('div', '').remove();
    await settled();
    expect(layer.matches(':popover-open')).toBeTrue();
    layer.hidePopover();
    await settled(); // No page mutation this time.
    expect(layer.matches(':popover-open')).toBeTrue();
    expect(toast.contains(atCentre(toast))).toBeTrue();
  });

  it('does not count the toast’s own Dismiss button inside a native modal', () => {
    const dialog = make('dialog', FULL);
    dialog.setAttribute('aria-modal', 'true');
    dialog.showModal();
    const toast = show(mount());
    const close = toast.querySelector('.toast-close')!;
    expect(dialog.contains(close)).toBeTrue();
    expect(covered(close.getBoundingClientRect(), toastObstacles(document, null))).toBe(0);
  });

  it('protects a deck list’s first lines more than its foot, and less than a field', () => {
    const dialog = make('div', FULL);
    dialog.setAttribute('aria-modal', 'true');
    make(
      'textarea',
      'position:fixed;top:100px;left:0;width:200px;height:180px;box-sizing:border-box',
      dialog,
    );
    make(
      'input',
      'position:fixed;top:300px;left:0;width:200px;height:40px;box-sizing:border-box',
      dialog,
    );
    const obstacles = toastObstacles(document, null);
    const cost = (top: number) => covered(new DOMRect(0, top, 200, 1), obstacles);
    expect([100, 195, 196, 279, 300].map(cost)).toEqual(
      [3, 3, 2, 2, 6].map((weight) => 200 * weight),
    );
  });

  it('scores every message in the stack, not only the first', () => {
    const dialog = make('div', FULL);
    dialog.setAttribute('aria-modal', 'true');
    const fixture = mount(false);
    const first = show(fixture);
    const second = show(fixture, 'Could not load the binder.');
    const [a, b] = [first, second].map((toast) => toast.getBoundingClientRect());
    const wide = 'position:fixed;left:0;width:100%;box-sizing:border-box';
    // Under the head (60 px) only the second message would lie on this one.
    const under = make(
      'button',
      `${wide};top:${60 + b.top - a.top}px;height:${b.height}px`,
      dialog,
    );
    // And this one takes the usual edge, so a place between the edges is looked for.
    const foot = make('button', `${wide};bottom:130px;height:${b.bottom - a.top}px`, dialog);
    fixture.componentInstance.keepClear();
    const obstacles = [under, foot].map((el): [DOMRect, number] => [el.getBoundingClientRect(), 1]);
    const hits = [first, second].map((t) => covered(t.getBoundingClientRect(), obstacles));
    expect(hits).toEqual([0, 0]);
  });

  it('counts only visible pixels of text areas and the active and last fields', () => {
    const scroller = make(
      'div',
      'position:fixed;top:200px;left:0;width:300px;height:60px;overflow:auto',
    );
    const css = 'display:block;width:300px;height:60px;margin:0;box-sizing:border-box';
    const last = make('input', css, scroller);
    const active = make('textarea', css, scroller);
    make('div', 'height:100px', scroller);
    active.focus();
    scroller.scrollTop = 30;
    const obstacles = toastObstacles(document, last);
    const cost = (top: number) => covered(new DOMRect(0, top, 300, 30), obstacles);
    expect([170, 200, 230, 260].map(cost)).toEqual([0, 9000 * 3, 9000 * (3 + 4), 0]);
  });

  it('finds the first free 2px step without measuring the toast at each step', () => {
    const dialog = make('div', FULL);
    dialog.setAttribute('aria-modal', 'true');
    const wide = 'position:fixed;left:0;width:100%;height:100px;box-sizing:border-box';
    make('button', wide + ';top:61px', dialog);
    make('button', wide + ';bottom:0', dialog);
    const fixture = mount();
    const toast = show(fixture);
    const reads = spyOn(toast, 'getBoundingClientRect').and.callThrough();
    fixture.componentInstance.keepClear();
    expect(toast.getBoundingClientRect().top).toBe(162);
    expect(reads.calls.count()).toBeLessThanOrEqual(6);
  });

  it('does not keep off the part of a button that its window has scrolled out of sight', () => {
    const dialog = make('div', 'position:fixed;inset:0');
    dialog.setAttribute('aria-modal', 'true');
    const scroller = make(
      'div',
      'position:fixed;top:200px;left:0;width:300px;height:100px;overflow-y:auto',
      dialog,
    );
    const button = make('button', 'display:block;width:300px;height:60px', scroller);
    make('div', 'height:400px', scroller);
    scroller.scrollTop = 40;
    const obstacles = toastObstacles(document, null);
    const box = button.getBoundingClientRect();
    expect(covered(new DOMRect(0, box.top, 300, 40), obstacles)).toBe(0);
    expect(covered(new DOMRect(0, box.top + 40, 300, 20), obstacles)).toBeGreaterThan(0);
  });

  it('keeps off the head of a popover sheet', () => {
    const { head } = sheet();
    const toast = show(mount());
    expect(toast.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      head.getBoundingClientRect().bottom,
    );
  });

  it('sits directly under the head when the field in use takes the other edge', () => {
    const { panel, head } = sheet();
    make('input', 'position:fixed;left:0;right:0;bottom:0;height:160px;width:100%', panel).focus();
    const toast = show(mount());
    expect(toast.getBoundingClientRect().top).toBe(head.getBoundingClientRect().bottom + 8);
  });

  it('keeps off the title and Close of a window marked aria-modal', () => {
    const dialog = make('div', 'position:fixed;inset:0');
    dialog.setAttribute('aria-modal', 'true');
    const title = make('h2', 'position:fixed;top:56px;left:0;right:0;height:48px;margin:0', dialog);
    const toast = show(mount());
    expect(toast.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      title.getBoundingClientRect().bottom,
    );
  });

  it('is inside a native modal dialog while one is open, and stays after it is removed', async () => {
    const fixture = mount();
    const dialog = make('dialog', FULL);
    dialog.addEventListener('click', () => fail('the tap reached the dialog, which closes on it'));
    dialog.showModal();
    await settled();
    const toast = show(fixture);
    const close = toast.querySelector<HTMLElement>('.toast-close')!;
    // Outside the dialog it would be inert: not pressable, not read.
    expect(dialog.contains(toast)).toBeTrue();
    expect(close.contains(atCentre(close))).toBeTrue();
    dialog.close();
    dialog.remove();
    await settled();
    expect(fixture.nativeElement.contains(toast)).toBeTrue();
    expect(toast.getClientRects().length).toBeGreaterThan(0);
  });

  it('leaves no popover behind once the sheet has closed', async () => {
    const { panel } = sheet();
    const fixture = mount();
    const layer = show(fixture).closest('.toast-layer')!;
    await settled();
    expect(layer.matches(':popover-open')).toBeTrue();
    panel.hidePopover();
    await settled();
    expect(document.querySelector(':popover-open')).toBeNull();
  });

  it('keeps off a window’s buttons, fields and action row, on its plain text if need be', () => {
    const dialog = make('div', 'position:fixed;inset:0');
    dialog.setAttribute('aria-modal', 'true');
    const at = (top: number, height: number) =>
      `position:fixed;left:0;width:100%;top:${top}px;height:${height}px`;
    make('h2', `${at(52, 48)};margin:0`, dialog);
    const field = make('select', at(100, 60), dialog);
    const row = make('footer', `position:fixed;left:0;width:100%;bottom:0;height:140px`, dialog);
    make('button', 'width:100%;height:120px', row);
    const toast = show(mount()).getBoundingClientRect();
    expect(toast.top).toBeGreaterThanOrEqual(field.getBoundingClientRect().bottom);
    expect(toast.bottom).toBeLessThanOrEqual(row.getBoundingClientRect().top);
  });

  it('keeps a tap from the page’s outside-tap listeners and still closes on it', () => {
    const fixture = mount();
    const toast = show(fixture);
    const heard: string[] = [];
    const types = ['pointerdown', 'mousedown', 'click', 'focusin'];
    const listen = (e: Event) => heard.push(e.type);
    types.forEach((t) => document.addEventListener(t, listen, true));
    const close = toast.querySelector<HTMLElement>('.toast-close')!;
    close.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    close.dispatchEvent(press);
    close.focus();
    close.click();
    fixture.detectChanges();
    types.forEach((t) => document.removeEventListener(t, listen, true));
    expect(heard).toEqual([]);
    // The field being typed in keeps focus, and a phone its keyboard.
    expect(press.defaultPrevented).toBeTrue();
    expect(count()).toBe(0);
  });

  it('does not take Escape while a sheet is open: the sheet closes first', () => {
    const { panel } = sheet();
    const fixture = mount();
    const close = show(fixture).querySelector<HTMLElement>('.toast-close')!;
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    close.dispatchEvent(escape);
    fixture.detectChanges();
    expect(count()).toBe(1);
    panel.hidePopover();
    close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(count()).toBe(0);
  });

  describe('when the Undo banner leaves', () => {
    const atBottom = 'position:fixed;bottom:100px;right:0;width:400px;height:120px';
    /** A toast parked above the banner: a comment box holds the other edge. */
    const parked = () => {
      const box = make('textarea', 'position:fixed;top:56px;right:0;width:400px;height:120px');
      box.focus();
      const banner = make('div', atBottom);
      banner.className = 'collection-undo-banner';
      const fixture = mount(false);
      const toast = show(fixture);
      expect(toast.getBoundingClientRect().bottom).toBe(banner.getBoundingClientRect().top - 8);
      return { toast, banner };
    };
    const fromFoot = (toast: Element) => window.innerHeight - toast.getBoundingClientRect().bottom;
    /** The glide to the new place has ended. */
    const landed = async (toast: Element) => {
      await settled();
      await Promise.all(
        toast
          .closest('.toast-layer')!
          .getAnimations()
          .map((a) => a.finished),
      );
    };

    it('goes back to its own place', async () => {
      const { toast, banner } = parked();
      banner.remove();
      await landed(toast);
      expect(fromFoot(toast)).toBe(130);
    });

    const motion = (reduced: boolean) =>
      spyOnProperty(ToastContainerComponent.prototype, 'reducedMotion', 'get').and.returnValue(
        reduced,
      );

    it('moves at once for a reader who asks for less motion', async () => {
      motion(true);
      const { toast, banner } = parked();
      banner.remove();
      await settled();
      expect(toast.closest('.toast-layer')!.getAnimations().length).toBe(0);
      expect(fromFoot(toast)).toBe(130);
    });

    it('glides there and does not jump', async () => {
      motion(false);
      const { toast, banner } = parked();
      const from = toast.getBoundingClientRect().top;
      banner.remove();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const moving = toast.closest('.toast-layer')!.getAnimations();
      expect(moving.length).toBe(1);
      moving[0].pause();
      moving[0].currentTime = 0;
      expect(Math.abs(toast.getBoundingClientRect().top - from)).toBeLessThanOrEqual(1);
    });

    it('waits while the toast is pressed, and moves once it is let go', async () => {
      const { toast, banner } = parked();
      const at = toast.getBoundingClientRect().top;
      toast.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      banner.remove();
      await settled();
      expect(toast.getBoundingClientRect().top).toBe(at);
      window.dispatchEvent(new PointerEvent('pointerup'));
      await landed(toast);
      expect(fromFoot(toast)).toBe(130);
    });
  });

  // MtgEngine#1098: the standing status line goes into a modal dialog, or it is under its backdrop.
  describe('the status line and a modal dialog', () => {
    const modal = () => {
      const dialog = make('dialog', '');
      dialog.showModal();
      return dialog;
    };

    it('raiseLine moves it into the last open modal, and home again when there is none', () => {
      const home = make('div', '');
      const line = make('div', '', home);
      const first = modal();
      const last = modal();
      raiseLine(line, home);
      expect(line.parentElement).toBe(last);
      last.close();
      raiseLine(line, home);
      expect(line.parentElement).toBe(first);
      first.close();
      raiseLine(line, home);
      expect(line.parentElement).toBe(home);
    });

    it('raiseLine leaves it where it is for a dialog that is not modal', () => {
      const home = make('div', '');
      const line = make('div', '', home);
      make('dialog', '').show();
      raiseLine(line, home);
      expect(line.parentElement).toBe(home);
    });

    it('takes the line out of the dialog when it is destroyed', async () => {
      const fixture = mount();
      const line = fixture.nativeElement.querySelector('.status-line') as HTMLElement;
      const dialog = modal();
      await settled();
      expect(line.parentElement).toBe(dialog);
      fixture.destroy();
      expect(dialog.querySelector('.status-line')).toBeNull();
      expect(line.isConnected).toBeFalse();
    });
  });
});
