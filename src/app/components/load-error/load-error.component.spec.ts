import { HttpErrorResponse } from '@angular/common/http';
import { loadFailure } from '../../utils/http-error.utils';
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

describe('Read failures', () => {
  for (const search of [true, false]) {
    it('shows one recovery action for ' + (search ? 'searches' : 'lists'), () => {
      const fixture = TestBed.createComponent(LoadErrorComponent);
      const host = fixture.nativeElement as HTMLElement;
      const heading = search ? "Search didn't work" : "Sets didn't load";
      fixture.componentRef.setInput('heading', heading);
      for (const [status, title, message, buttons] of [
        [0, heading, 'Cannot reach the server. Check your connection.', ['Try again']],
        [400, search ? 'Check the query.' : heading, '', search ? [] : ['Try again']],
        [429, heading, 'Too many requests. Try again in a minute.', ['Try again']],
        [500, heading, 'The server had a fault. Try again in a moment.', ['Try again']],
        [401, search ? 'Sign in to search' : 'Sign in to see this', '', ['Sign in']],
        [403, heading, '', ['Try again']],
      ] as const) {
        const failure = loadFailure(
          new HttpErrorResponse({
            status,
            error: { detail: status === 400 ? 'Check the query.' : '' },
          }),
          search ? 'search' : false,
        );
        fixture.componentRef.setInput('failure', failure);
        fixture.componentRef.setInput('reasonOnly', failure.kind === 'refused');
        fixture.detectChanges();
        expect(host.querySelector('.empty-title')?.textContent?.trim())
          .withContext(String(status))
          .toBe(title);
        expect(host.querySelector('.empty-sub')?.textContent?.trim() ?? '')
          .withContext(String(status))
          .toBe(message);
        expect(Array.from(host.querySelectorAll('button'), (b) => b.textContent!.trim()))
          .withContext(String(status))
          .toEqual([...buttons]);
        // Signing in is not a fault: no warning sign beside it.
        expect(!!host.querySelector('.empty-icon'))
          .withContext(String(status))
          .toBe(status !== 401);
      }
    });
  }
});

describe('A search that needs sign-in', () => {
  it('brings itself into view after the page has put back its scroll place', async () => {
    const order: string[] = [];
    const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
    const fixture = TestBed.createComponent(LoadErrorComponent);
    spyOn(fixture.nativeElement as HTMLElement, 'scrollIntoView').and.callFake(() => {
      order.push('show');
    });
    document.body.appendChild(fixture.nativeElement);
    // Explore restores its place two frames after a search ends.
    requestAnimationFrame(() => requestAnimationFrame(() => order.push('restore')));
    fixture.componentRef.setInput('heading', "Search didn't work");
    fixture.componentRef.setInput('failure', {
      message: 'Sign in to search',
      kind: 'sign-in',
      search: true,
    });
    fixture.detectChanges();
    for (let i = 0; i < 4; i++) await frame();
    expect(order).toEqual(['restore', 'show']);
    fixture.destroy();
    (fixture.nativeElement as HTMLElement).remove();
  });
});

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
