import { Directive, HostBinding, HostListener, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { SignInReturn } from '../services/sign-in-return.service';

/** A "Sign in" link that brings the reader back to the page it was pressed on. */
@Directive({ selector: 'a[appSignInLink]', standalone: true })
export class SignInLinkDirective {
  private readonly router = inject(Router);
  private readonly signInReturn = inject(SignInReturn);
  private readonly current = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.onSignIn()),
    ),
    { initialValue: this.onSignIn() },
  );

  @HostBinding('attr.href') readonly href = '/login';

  @HostBinding('attr.aria-current')
  get ariaCurrent(): 'page' | null {
    return this.current() ? 'page' : null;
  }

  @HostListener('click', ['$event'])
  open(event: MouseEvent): void {
    // A new tab or window is the browser's to open.
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    this.signInReturn.signIn();
  }

  private onSignIn(): boolean {
    return /^\/login(?:[?#;]|$)/.test(this.router.url);
  }
}
