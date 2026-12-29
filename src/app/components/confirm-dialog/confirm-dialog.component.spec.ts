import { REMOVE_STYLES_ON_COMPONENT_DESTROY } from '@angular/platform-browser';
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { ConfirmDialogComponent } from './confirm-dialog.component';

@Component({
  standalone: true,
  imports: [CommonModule, ConfirmDialogComponent],
  template: `
    <button class="trigger" (click)="open = true">Open</button>
    <app-confirm-dialog
      *ngIf="open"
      heading="Delete collection?"
      subject="Binder A"
      message="This collection and its 3 cards will be deleted. This cannot be undone."
      confirmLabel="Delete"
      (confirmed)="confirmed = confirmed + 1; open = false"
      (cancelled)="cancelled = cancelled + 1; open = false"
    ></app-confirm-dialog>
  `,
})
class HostComponent {
  open = false;
  confirmed = 0;
  cancelled = 0;
}

describe('ConfirmDialogComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const panel = () => document.querySelector<HTMLElement>('app-confirm-dialog .confirm-modal');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [{ provide: REMOVE_STYLES_ON_COMPONENT_DESTROY, useValue: false }],
      imports: [HostComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const trigger = fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement;
    trigger.focus();
    trigger.click();
    fixture.detectChanges();
  });

  afterEach(() => {
    // A fresh click ends any double-click guard a Confirm left armed, so it cannot reach the
    // next test.
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    fixture.destroy();
    (fixture.nativeElement as HTMLElement).remove();
  });

  for (const action of ['.confirm-cancel', '.confirm-ok', '.confirm-overlay', 'Escape']) {
    it('leaves only an inert styled copy on ' + action, () => {
      const background = getComputedStyle(panel()!).backgroundColor;
      if (action === 'Escape')
        panel()!.dispatchEvent(new KeyboardEvent('keydown', { key: action, bubbles: true }));
      else document.querySelector<HTMLElement>('app-confirm-dialog ' + action)!.click();
      fixture.detectChanges();
      const exit = document.querySelector<HTMLElement>('[data-leaving="dialog"]')!;
      expect(exit).toBeTruthy();
      expect(exit.inert).toBeTrue();
      expect(exit.getAttribute('aria-hidden')).toBe('true');
      expect(exit.querySelector('[role],[id],[aria-modal]')).toBeNull();
      expect(document.activeElement).toBe(fixture.nativeElement.querySelector('.trigger'));
      const copy = exit.querySelector('.confirm-modal')!;
      expect(getComputedStyle(copy).backgroundColor).toBe(background);
      copy.dispatchEvent(
        new AnimationEvent('animationend', {
          bubbles: true,
          animationName: getComputedStyle(copy).animationName,
        }),
      );
      expect(exit.isConnected).toBeFalse();
    });
  }

  it('keeps the visible scroll position and canvas pixels while the host is destroyed', () => {
    const scroller = document.createElement('div');
    scroller.style.cssText = 'height:20px;overflow:auto';
    const canvas = document.createElement('canvas');
    canvas.getContext('2d')!.fillRect(0, 0, 1, 1);
    scroller.append(canvas);
    panel()!.append(scroller);
    scroller.scrollTop = 40;
    scroller.dispatchEvent(new Event('scroll'));
    fixture.destroy();
    const frame = document.querySelector<HTMLCanvasElement>('[data-leaving] canvas')!;
    expect(frame).toBeTruthy();
    expect(frame.parentElement!.scrollTop).toBe(40);
    expect(frame.getContext('2d')!.getImageData(0, 0, 1, 1).data[3]).toBe(255);
  });

  it('returns to the lower dialog before closing both and reopening', () => {
    const lower = panel()!;
    const top = TestBed.createComponent(ConfirmDialogComponent);
    top.detectChanges();
    top.destroy();
    expect(lower.contains(document.activeElement)).toBeTrue();
    expect(document.querySelectorAll('[data-leaving="dialog"]').length).toBe(1);
    host.open = false;
    fixture.detectChanges();
    expect(document.querySelectorAll('[data-leaving="dialog"]').length).toBe(2);
    host.open = true;
    fixture.detectChanges();
    expect(document.querySelector('[data-leaving="dialog"]')).toBeNull();
    expect(document.querySelectorAll('[role=alertdialog]').length).toBe(1);
    panel()!.querySelector<HTMLElement>('.confirm-cancel')!.click();
    fixture.detectChanges();
    expect(host.cancelled).toBe(1);
  });

  it('expires without animationend even after the route host goes away', fakeAsync(() => {
    document.documentElement.style.setProperty('--dur-dialog', '347ms');
    try {
      host.open = false;
      fixture.detectChanges();
      fixture.destroy();
      tick(446);
      expect(document.querySelector('[data-leaving="dialog"]')).toBeTruthy();
      tick(1);
      expect(document.querySelector('[data-leaving="dialog"]')).toBeNull();
    } finally {
      document.documentElement.style.removeProperty('--dur-dialog');
    }
  }));

  it('is an alertdialog labelled by its heading and described by its message', () => {
    const p = panel()!;
    expect(p.getAttribute('role')).toBe('alertdialog');
    expect(p.getAttribute('aria-modal')).toBe('true');
    const label = document.getElementById(p.getAttribute('aria-labelledby')!);
    const description = document.getElementById(p.getAttribute('aria-describedby')!);
    expect(label?.textContent?.trim()).toBe('Delete collection?');
    expect(description?.textContent).toContain('Binder A');
    expect(description?.textContent).toContain('cannot be undone');
  });

  it('stacks with the page dialogs unless raised, below the 1500 location sheet', () => {
    const overlay = document.querySelector<HTMLElement>('app-confirm-dialog .confirm-overlay')!;
    expect(Number(getComputedStyle(overlay).zIndex)).toBeLessThan(1500);
  });

  // The overlay covers the screen above the bar. A desktop browser has no notch: the --safe-*
  // tokens stand in for env(safe-area-inset-*) on a phone.
  it('keeps even a full panel inside the safe area, clear of the island and indicator', () => {
    const root = document.documentElement;
    root.style.setProperty('--safe-top', '59px');
    root.style.setProperty('--safe-bottom', '34px');
    try {
      const p = panel()!;
      // Content taller than any screen, so the height cap is what decides where it sits.
      p.style.height = '5000px';
      p.style.animation = 'none'; // measure where it rests, not mid-entry
      const box = p.getBoundingClientRect();
      expect(box.top).withContext('below the island').toBeGreaterThanOrEqual(59);
      expect(box.bottom)
        .withContext('above the indicator')
        .toBeLessThanOrEqual(window.innerHeight - 34);
    } finally {
      root.style.removeProperty('--safe-top');
      root.style.removeProperty('--safe-bottom');
    }
  });

  it('labels the confirm button with the action', () => {
    expect(panel()!.querySelector('.confirm-ok')!.textContent!.trim()).toBe('Delete');
  });

  it('focuses Cancel on open, so Enter on arrival does not confirm', () => {
    expect(document.activeElement).toBe(panel()!.querySelector('.confirm-cancel'));
  });

  it('Confirm emits confirmed only', () => {
    panel()!.querySelector<HTMLButtonElement>('.confirm-ok')!.click();
    fixture.detectChanges();
    expect(host.confirmed).toBe(1);
    expect(host.cancelled).toBe(0);
  });

  it('Cancel emits cancelled and returns focus to the trigger', () => {
    panel()!.querySelector<HTMLButtonElement>('.confirm-cancel')!.click();
    fixture.detectChanges();
    expect(host.cancelled).toBe(1);
    expect(host.confirmed).toBe(0);
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('.trigger'));
  });

  it('Escape emits cancelled', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(host.cancelled).toBe(1);
    expect(host.confirmed).toBe(0);
  });

  it('a click on the backdrop cancels; a click inside the panel does not', () => {
    panel()!.click();
    fixture.detectChanges();
    expect(host.cancelled).toBe(0);
    document.querySelector<HTMLElement>('app-confirm-dialog .confirm-overlay')!.click();
    fixture.detectChanges();
    expect(host.cancelled).toBe(1);
  });

  it('keeps Tab inside the dialog', () => {
    const ok = panel()!.querySelector<HTMLButtonElement>('.confirm-ok')!;
    ok.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    ok.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(panel()!.querySelector('.confirm-cancel'));
  });

  // The dialog closes on the first click of a double-click, so the second lands on whatever was
  // under it: on the collection list, the tile of the collection being deleted (MtgEngine#27).
  describe('after Confirm', () => {
    const click = (target: HTMLElement, detail: number): MouseEvent => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail });
      target.dispatchEvent(event);
      return event;
    };

    it('drops the second click of a double-click before anything under it sees it', fakeAsync(() => {
      const trigger = fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement;
      const seen = jasmine.createSpy('seen');
      trigger.addEventListener('click', seen);
      panel()!.querySelector<HTMLButtonElement>('.confirm-ok')!.click();
      fixture.detectChanges();

      tick(599);
      const second = click(trigger, 2);
      expect(second.defaultPrevented).toBeTrue();
      expect(seen).not.toHaveBeenCalled();
      tick(1);
      expect(click(trigger, 2).defaultPrevented).toBeFalse();
      expect(seen).toHaveBeenCalledTimes(1);
    }));

    it('ends the guard at the next fresh click, which goes through', fakeAsync(() => {
      const trigger = fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement;
      const seen = jasmine.createSpy('seen');
      trigger.addEventListener('click', seen);
      panel()!.querySelector<HTMLButtonElement>('.confirm-ok')!.click();
      fixture.detectChanges();

      expect(click(trigger, 2).defaultPrevented).toBeTrue();
      expect(click(trigger, 1).defaultPrevented).toBeFalse();
      expect(click(trigger, 2).defaultPrevented).toBeFalse();
      expect(seen).toHaveBeenCalledTimes(2);
      flush();
    }));

    it('leaves clicks alone when the dialog is cancelled', () => {
      const trigger = fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement;
      panel()!.querySelector<HTMLButtonElement>('.confirm-cancel')!.click();
      fixture.detectChanges();
      expect(click(trigger, 2).defaultPrevented).toBeFalse();
    });
  });
});

// The deck's Unsaved Layout asks Save, Discard or Cancel (MtgEngine#719): a third answer, and a
// primary confirm for a question that does not delete anything.
@Component({
  standalone: true,
  imports: [ConfirmDialogComponent],
  template: `
    <app-confirm-dialog
      heading="Unsaved Layout"
      message="Save before leaving?"
      confirmLabel="Save & Continue"
      confirmTone="primary"
      discardLabel="Discard"
      (confirmed)="log.push('confirmed')"
      (discarded)="log.push('discarded')"
      (cancelled)="log.push('cancelled')"
    ></app-confirm-dialog>
  `,
})
class ThreeAnswersHostComponent {
  log: string[] = [];
}

describe('ConfirmDialogComponent — a third answer and a primary confirm', () => {
  let fixture: ComponentFixture<ThreeAnswersHostComponent>;
  const button = (cls: string) =>
    document.querySelector<HTMLButtonElement>(`app-confirm-dialog .${cls}`);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ThreeAnswersHostComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(ThreeAnswersHostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => {
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    fixture.destroy();
    (fixture.nativeElement as HTMLElement).remove();
  });

  it('draws Cancel, Discard and the confirm button in that order, Cancel focused', () => {
    const names = Array.from(
      document.querySelectorAll('app-confirm-dialog .confirm-actions button'),
    ).map((b) => b.textContent!.trim());
    expect(names).toEqual(['Cancel', 'Discard', 'Save & Continue']);
    expect(document.activeElement).toBe(button('confirm-cancel'));
  });

  it('Discard emits discarded and nothing else', () => {
    button('confirm-discard')!.click();
    expect(fixture.componentInstance.log).toEqual(['discarded']);
  });

  it('the confirm button is the accent primary, not the red of a deletion', () => {
    const ok = button('confirm-ok')!;
    expect(ok.classList.contains('is-primary')).toBeTrue();
    const fill = (el: Element) => getComputedStyle(el).backgroundColor;
    expect(fill(ok)).not.toBe(fill(button('confirm-discard')!));
  });

  it('Discard draws the same 1 px edge as its neighbours, not the browser bevel', () => {
    const discard = getComputedStyle(button('confirm-discard')!);
    const cancel = getComputedStyle(button('confirm-cancel')!);
    expect(`${discard.borderTopWidth} ${discard.borderTopStyle}`).toBe('1px solid');
    expect(`${discard.borderTopWidth} ${discard.borderTopStyle}`).toBe(
      `${cancel.borderTopWidth} ${cancel.borderTopStyle}`,
    );
  });

  // The answers sit outside the scrolling words, so arrows pressed on them must still read on.
  it('arrow keys on an answer scroll the words', () => {
    const body = document.querySelector<HTMLElement>('app-confirm-dialog .confirm-body')!;
    body.style.cssText = 'height:20px;overflow:auto';
    const cancel = document.querySelector<HTMLElement>('app-confirm-dialog .confirm-cancel')!;
    const press = (key: string) =>
      cancel.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    press('ArrowDown');
    expect(body.scrollTop).toBeGreaterThan(0);
    press('ArrowUp');
    expect(body.scrollTop).toBe(0);
  });

  it('a plain yes/no has no Discard button', () => {
    const plain = TestBed.createComponent(ConfirmDialogComponent);
    plain.componentRef.setInput('heading', 'Delete?');
    plain.detectChanges();
    expect(plain.nativeElement.querySelector('.confirm-discard')).toBeNull();
    // And by default the confirm button is the destructive red, not the accent primary.
    expect(plain.nativeElement.querySelector('.confirm-ok').classList).not.toContain('is-primary');
    plain.destroy();
  });
});
