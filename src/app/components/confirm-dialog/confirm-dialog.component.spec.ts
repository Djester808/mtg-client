import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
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
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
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
    fixture.destroy();
    (fixture.nativeElement as HTMLElement).remove();
  });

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
});
