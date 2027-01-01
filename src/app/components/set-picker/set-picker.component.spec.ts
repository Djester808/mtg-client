import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { SetPickerComponent } from './set-picker.component';

describe('SetPickerComponent', () => {
  let fixture: ComponentFixture<SetPickerComponent>;
  let picker: SetPickerComponent;
  let host: HTMLElement;

  beforeEach(() => {
    fixture = TestBed.createComponent(SetPickerComponent);
    picker = fixture.componentInstance;
    host = fixture.nativeElement;
    document.body.appendChild(host);
  });

  afterEach(() => {
    fixture.destroy();
    host.remove();
  });

  const button = () => host.querySelector<HTMLButtonElement>('.asm-btn')!;
  const menu = () => document.querySelector<HTMLElement>('.asm-menu')!;
  function set(inputs: Record<string, unknown>) {
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  }

  it('keeps a chosen set the list does not hold, by its code', () => {
    set({
      sets: [{ code: 'blb', name: 'Bloomburrow', cardCount: 2, releasedAt: null }],
      value: 'zzz',
    });

    expect(button().textContent!.trim()).toBe('ZZZ');
    expect(button().getAttribute('aria-label')).toBe('Set: ZZZ');
  });

  it('shows the name on the button and the code in its accessible name', () => {
    set({
      sets: [{ code: 'blb', name: 'Bloomburrow', cardCount: 2, releasedAt: null }],
      value: 'BLB',
    });

    expect(button().textContent!.trim()).toBe('Bloomburrow');
    expect(button().getAttribute('aria-label')).toBe('Set: BLB · Bloomburrow');
  });

  it('says why a failed load has no sets and asks again from there', () => {
    let retries = 0;
    picker.retry.subscribe(() => retries++);
    set({ failed: { message: 'Too many requests.' } });

    button().click();
    fixture.detectChanges();

    expect(menu().textContent).toContain("Sets didn't load");
    expect(menu().textContent).toContain('Too many requests.');
    expect(menu().querySelectorAll('[role=option]').length).toBe(0);
    expect(menu().textContent).not.toContain('No sets to show');
    menu().querySelector<HTMLButtonElement>('app-load-error button')!.click();
    expect(retries).toBe(1);
    picker.dismiss();
  });

  const LONG = 'The Lord of the Rings Tales of Middle earth Commander '.repeat(4).trim();
  const list = (name: string) => [{ code: 'ltc', name, cardCount: 2, releasedAt: null }];
  const label = () => host.querySelector<HTMLElement>('.asm-label')!;
  async function frames() {
    for (let i = 0; i < 6; i++) await new Promise((done) => requestAnimationFrame(done));
  }
  /** The field in a row this wide; the label wraps as it does in the app. */
  async function inRoom(width: number, name: string) {
    host.style.width = width + 'px';
    set({ sets: list(name), value: 'ltc' });
    label().style.overflowWrap = 'anywhere';
    label().style.lineHeight = '20px';
    await frames();
  }

  it('shows the code for a name that would take more than three lines', async () => {
    fixture.autoDetectChanges();

    await inRoom(120, LONG);

    // Drawn with no further input: the verdict comes from outside Angular's zone.
    expect(label().textContent!.trim()).toBe('LTC');
    expect(button().getAttribute('aria-label')).toBe('Set: LTC · ' + LONG);
    // A new list with the same set does not put the name back.
    set({ sets: list(LONG) });
    expect(label().textContent!.trim()).toBe('LTC');
    // Another name is judged again.
    set({ sets: list('Bloom') });
    expect(label().textContent!.trim()).toBe('Bloom');
  });

  it('shows the code rather than splitting a word', async () => {
    fixture.autoDetectChanges();

    await inRoom(70, 'Bloomburrow');

    expect(label().textContent!.trim()).toBe('LTC');
  });

  it('keeps a name that fits, hyphen and all', async () => {
    fixture.autoDetectChanges();

    await inRoom(220, 'Middle-earth Commander');

    expect(label().textContent!.trim()).toBe('Middle-earth Commander');
  });

  describe('with large text', () => {
    beforeEach(() => document.documentElement.setAttribute('data-large-text', ''));
    afterEach(() => document.documentElement.removeAttribute('data-large-text'));

    function onViewport(phone: boolean, short: boolean) {
      fixture.destroy();
      host.remove();
      TestBed.resetTestingModule();
      TestBed.overrideProvider(BreakpointsService, {
        useValue: {
          isPhone: signal(phone),
          isShortViewport: signal(short),
          isTouch: signal(false),
        },
      });
      fixture = TestBed.createComponent(SetPickerComponent);
      picker = fixture.componentInstance;
      host = fixture.nativeElement;
      document.body.appendChild(host);
      set({ sets: list('Bloomburrow'), value: 'ltc' });
    }

    it('shows the code on a phone, and the name beside it in the accessible name', () => {
      onViewport(true, false);

      expect(label().textContent!.trim()).toBe('LTC');
      expect(button().getAttribute('aria-label')).toBe('Set: LTC · Bloomburrow');
    });

    it('opens as a sheet in a short window', () => {
      spyOn(history, 'pushState');
      spyOn(history, 'back');
      onViewport(false, true);

      button().click();
      fixture.detectChanges();

      expect(menu().classList).toContain('sheet');
      picker.dismiss();
    });

    it('drops a list from the button in a tall one', () => {
      onViewport(false, false);

      button().click();
      fixture.detectChanges();

      expect(menu().classList).not.toContain('sheet');
      picker.dismiss();
    });
  });

  it('clears the chosen set from its own button and leaves focus on the field', () => {
    const chosen: (string | null)[] = [];
    picker.valueChange.subscribe((value) => chosen.push(value));
    set({ clearable: true, value: 'blb' });

    host.querySelector<HTMLButtonElement>('.set-clear')!.click();

    expect(chosen).toEqual([null]);
    expect(document.activeElement).toBe(button());
    set({ value: null });
    expect(host.querySelector('.set-clear')).toBeNull();
  });
});
