import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SignInReturn } from '../services/sign-in-return.service';
import { SignInLinkDirective } from './sign-in-link.directive';

@Component({
  standalone: true,
  imports: [SignInLinkDirective],
  template: '<a appSignInLink>Sign in</a>',
})
class HostComponent {}

describe('SignInLinkDirective', () => {
  let signIn: jasmine.Spy;

  /** Presses the link and says whether the directive took the press from the browser. */
  function press(init: MouseEventInit): boolean {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('a');
    let taken = false;
    // After the directive's listener; Karma's page must not follow the link.
    const stop = (event: Event) => {
      taken = event.defaultPrevented;
      event.preventDefault();
    };
    document.addEventListener('click', stop);
    document.body.append(fixture.nativeElement);
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
    document.removeEventListener('click', stop);
    fixture.nativeElement.remove();
    return taken;
  }

  beforeEach(() => {
    signIn = jasmine.createSpy('signIn');
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: SignInReturn, useValue: { signIn } }],
    });
  });

  it('takes a plain press', () => {
    expect(press({})).toBeTrue();
    expect(signIn).toHaveBeenCalledTimes(1);
  });

  for (const [name, init] of [
    ['a middle press', { button: 1 }],
    ['Control', { ctrlKey: true }],
    ['Command', { metaKey: true }],
    ['Shift', { shiftKey: true }],
    ['Alt', { altKey: true }],
  ] as const) {
    it('leaves ' + name + ' to the browser', () => {
      expect(press(init)).toBeFalse();
      expect(signIn).not.toHaveBeenCalled();
    });
  }
});
