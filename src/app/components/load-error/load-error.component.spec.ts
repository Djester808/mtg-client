import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LoadErrorComponent } from './load-error.component';

@Component({
  standalone: true,
  imports: [LoadErrorComponent],
  template: `<app-load-error
    heading="Your collections didn't load"
    [message]="message"
    [actionLabel]="actionLabel"
    [busy]="busy"
    (action)="pressed = pressed + 1"
  />`,
})
class HostComponent {
  message = 'Check your connection and try again.';
  actionLabel = 'Try again';
  busy = false;
  pressed = 0;
}

@Component({
  standalone: true,
  imports: [LoadErrorComponent],
  template: `<app-load-error heading="Profile unavailable" />`,
})
class BareHostComponent {}

describe('LoadErrorComponent with only a heading', () => {
  it('offers "Try again" and draws no message line', () => {
    TestBed.configureTestingModule({ imports: [BareHostComponent] });
    const fixture = TestBed.createComponent(BareHostComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('button')?.textContent?.trim()).toBe('Try again');
    expect(el.querySelector('.empty-sub')).toBeNull();
  });
});

describe('LoadErrorComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const el = () => fixture.nativeElement as HTMLElement;
  const button = () => el().querySelector('button') as HTMLButtonElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('announces the heading and message together in one alert', () => {
    const alert = el().querySelector('[role="alert"]')!;
    expect(alert.querySelector('.empty-title')?.textContent?.trim()).toBe(
      "Your collections didn't load",
    );
    expect(alert.querySelector('.empty-sub')?.textContent?.trim()).toBe(
      'Check your connection and try again.',
    );
  });

  it('omits the message line when there is no message', () => {
    host.message = '';
    fixture.detectChanges();
    expect(el().querySelector('.empty-sub')).toBeNull();
  });

  it('hides the warning icon from assistive tech', () => {
    const icon = el().querySelector('.bi-exclamation-triangle')!;
    expect(icon.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('emits action on press when idle', () => {
    expect(button().textContent?.trim()).toBe('Try again');
    expect(button().hasAttribute('aria-disabled')).toBeFalse();
    expect(button().hasAttribute('aria-busy')).toBeFalse();
    button().click();
    expect(host.pressed).toBe(1);
  });

  it('uses the caller action label', () => {
    host.actionLabel = 'Back to collections';
    fixture.detectChanges();
    expect(button().textContent?.trim()).toBe('Back to collections');
  });

  it('while busy: says so, is aria-busy and aria-disabled, and ignores presses', () => {
    host.busy = true;
    fixture.detectChanges();
    expect(button().textContent?.trim()).toBe('Trying again…');
    expect(button().getAttribute('aria-busy')).toBe('true');
    expect(button().getAttribute('aria-disabled')).toBe('true');
    button().click();
    expect(host.pressed).toBe(0);
  });

  it('keeps focus on the button through a retry (aria-disabled, not disabled)', () => {
    button().focus();
    host.busy = true;
    fixture.detectChanges();
    expect(button().disabled).toBeFalse();
    expect(document.activeElement).toBe(button());
  });
});
