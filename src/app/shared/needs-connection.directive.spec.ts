import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ToastService } from '../services/toast.service';
import {
  NEEDS_CONNECTION,
  NEEDS_CONNECTION_ID,
  NeedsConnectionDirective,
} from './needs-connection.directive';
import { OfflineNoticeService } from './offline-notice.service';

@Component({
  standalone: true,
  imports: [NeedsConnectionDirective],
  template: `
    <button id="plain" appNeedsConnection title="Rename deck">Rename</button>
    <button id="busy" [appNeedsConnection]="busy">Publish</button>
    <a id="link" role="link" appNeedsConnection>Build with AI</a>
    <button id="closer" appNeedsConnection [keepOnOffline]="open" title="Select cards">
      Select
    </button>
    <button id="waiting" appNeedsConnection [offButFocusable]="waiting">Move up</button>
    <button id="described" appNeedsConnection aria-describedby="about">Share</button>
  `,
})
class HostComponent {
  waiting = false;
  busy = false;
  open = true;
}

describe('NeedsConnectionDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
  let toasts: ToastService;
  const el = (id: string) => fixture.nativeElement.querySelector(`#${id}`) as HTMLElement;

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    toasts = TestBed.inject(ToastService);
    fixture.detectChanges();
  });

  /** The status line going up is what "offline" means to every control (OfflineNoticeService). */
  function goOffline(): void {
    toasts.setStatus('You’re offline. Changes won’t save until you reconnect.');
    fixture.detectChanges();
  }

  it('leaves a control alone while the server can be reached', () => {
    const button = el('plain') as HTMLButtonElement;

    expect(button.disabled).toBeFalse();
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(button.getAttribute('aria-describedby')).toBeNull();
    expect(button.title).toBe('Rename deck');
  });

  it('turns the control off offline and says why, in its tooltip and its description', () => {
    goOffline();
    const button = el('plain') as HTMLButtonElement;

    expect(button.disabled).toBeTrue();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.title).toBe(NEEDS_CONNECTION);
    expect(button.getAttribute('aria-describedby')).toBe(NEEDS_CONNECTION_ID);
  });

  it('gives the control back, with its own tooltip, when the status line comes down', () => {
    goOffline();
    toasts.setStatus(null);
    fixture.detectChanges();
    const button = el('plain') as HTMLButtonElement;

    expect(button.disabled).toBeFalse();
    expect(button.title).toBe('Rename deck');
    expect(button.getAttribute('aria-describedby')).toBeNull();
  });

  it('adds its reason to the control’s own description and takes only that back', () => {
    const said = () => el('described').getAttribute('aria-describedby');
    expect(said()).toBe('about');
    goOffline();
    expect(said()).toBe(`about ${NEEDS_CONNECTION_ID}`);
    toasts.setStatus(null);
    fixture.detectChanges();
    expect(said()).toBe('about');
  });

  it('keeps a reason of the control’s own: off online without blaming the connection', () => {
    fixture.componentInstance.busy = true;
    fixture.detectChanges();
    const button = el('busy') as HTMLButtonElement;

    expect(button.disabled).toBeTrue();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('title')).toBeNull();
    expect(button.getAttribute('aria-describedby')).toBeNull();
  });

  it('marks a waiting control without disabling it, so it keeps focus', () => {
    const button = el('waiting') as HTMLButtonElement;
    button.focus();

    fixture.componentInstance.waiting = true;
    fixture.detectChanges();

    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.disabled).toBeFalse();
    expect(document.activeElement).toBe(button);

    fixture.componentInstance.waiting = false;
    fixture.detectChanges();

    expect(button.getAttribute('aria-disabled')).toBeNull();
  });

  it('keeps a control that only closes what it opened on offline, without the reason', () => {
    goOffline();
    const button = el('closer') as HTMLButtonElement;

    expect(button.disabled).toBeFalse();
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(button.title).toBe('Select cards');
    expect(button.getAttribute('aria-describedby')).toBeNull();
  });

  it('turns that control off with the reason once it has nothing left to close', () => {
    goOffline();
    fixture.componentInstance.open = false;
    fixture.detectChanges();
    const button = el('closer') as HTMLButtonElement;

    expect(button.disabled).toBeTrue();
    expect(button.title).toBe(NEEDS_CONNECTION);
    expect(button.getAttribute('aria-describedby')).toBe(NEEDS_CONNECTION_ID);
  });

  // A held binder whose server has answered: the connection is not what it waits for (#1110).
  it('says the latest cards are what is missing once the server has answered', () => {
    const notice = TestBed.inject(OfflineNoticeService);
    notice.hold();
    fixture.detectChanges();

    expect(el('plain').title).toBe('Needs the latest cards');
    expect((el('plain') as HTMLButtonElement).disabled).toBeTrue();

    notice.serverUnreachable();
    fixture.detectChanges();
    expect(el('plain').title).toBe(NEEDS_CONNECTION);
  });

  it('marks a link, which has no disabled state, as disabled with the reason', () => {
    goOffline();
    const link = el('link');

    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(link.title).toBe(NEEDS_CONNECTION);
  });
});
