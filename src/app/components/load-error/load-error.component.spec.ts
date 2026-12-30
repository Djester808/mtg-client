import { NgIf } from '@angular/common';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick, flushMicrotasks } from '@angular/core/testing';
import { LoadErrorComponent } from './load-error.component';

@Component({
  standalone: true,
  imports: [LoadErrorComponent, NgIf],
  template: `<main>
    <h1>Collections</h1>
    <app-load-error
      *ngIf="failed"
      heading="Your collections didn't load"
      [message]="message"
      [actionLabel]="actionLabel"
      [busy]="busy"
      (action)="pressed = pressed + 1"
    />
  </main>`,
})
class HostComponent {
  failed = true;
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

  it('announces the heading and message in an existing alert on each failure', fakeAsync(() => {
    const view = TestBed.createComponent(HostComponent);
    view.detectChanges();
    const alert = view.nativeElement.querySelector('[role=alert]');
    for (let i = 0; i < 2; i++) {
      expect(alert.textContent).toBe('');
      tick(100);
      view.detectChanges();
      expect(alert.textContent.trim()).toBe(
        "Your collections didn't load Check your connection and try again.",
      );
      tick(1000);
      view.detectChanges();
      expect(alert.textContent).toBe('');
      const visible = view.nativeElement.querySelector('.le-text');
      expect(visible.closest('[aria-hidden="true"]')).toBeNull();
      expect(visible.textContent).toContain(view.componentInstance.message);
      view.componentInstance.busy = true;
      view.detectChanges();
      view.componentInstance.busy = false;
      view.detectChanges();
    }
    view.destroy();
  }));

  it('omits a detail that just repeats the heading and retry button', fakeAsync(() => {
    const view = TestBed.createComponent(HostComponent);
    view.componentInstance.message = "Your collections didn't load. Try again.";
    view.detectChanges();
    tick(100);
    view.detectChanges();
    const root = view.nativeElement;
    expect(root.querySelector('.empty-sub')).toBeNull();
    expect(root.querySelector('[role=alert]').textContent).toBe("Your collections didn't load");
    expect(root.querySelector('button').textContent.trim()).toBe('Try again');
    view.componentInstance.actionLabel = 'Reload';
    view.detectChanges();
    expect(root.querySelector('.empty-sub').textContent).toBe(view.componentInstance.message);
    view.destroy();
  }));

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

  it('is one height at rest and busy, at every width where only the busy label wraps', () => {
    el().style.display = 'block';
    el().style.setProperty('--text-scale', '2');
    for (let width = 170; width <= 320; width += 5) {
      el().style.width = width + 'px';
      host.busy = false;
      fixture.detectChanges();
      const rest = button().getBoundingClientRect().height;
      host.busy = true;
      fixture.detectChanges();
      expect(button().getBoundingClientRect().height)
        .withContext(width + 'px')
        .toBe(rest);
    }
  });

  it('focuses the loaded heading after a successful retry', fakeAsync(() => {
    button().focus();
    button().click();
    host.busy = true;
    fixture.detectChanges();
    host.failed = false;
    fixture.detectChanges();
    flushMicrotasks();
    expect(document.activeElement).toBe(el().querySelector('h1'));
  }));

  it('keeps focus on the button through a retry (aria-disabled, not disabled)', () => {
    button().focus();
    host.busy = true;
    fixture.detectChanges();
    expect(button().disabled).toBeFalse();
    expect(document.activeElement).toBe(button());
  });
});
