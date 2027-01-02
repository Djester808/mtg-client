import { Component } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideMockStore } from '@ngrx/store/testing';
import { AppComponent } from './app.component';
import { ToastService } from './services/toast.service';
import { RouteFocusService } from './shared/route-focus.service';

describe('AppComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AppComponent, HttpClientTestingModule, RouterTestingModule, NoopAnimationsModule],
      providers: [provideMockStore({ initialState: { auth: { user: null, token: null } } })],
    });
  });

  it('mounts the keyword sheet once, in the shell', () => {
    // It has to live above the router outlet: it listens at the document for clicks on
    // the keyword links written into card text, and card text is rendered by seven
    // different hosts. Mounted inside any one of them, tapping a keyword anywhere else
    // would go back to navigating away and losing the card.
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    const sheets = fixture.nativeElement.querySelectorAll('app-keyword-sheet');
    expect(sheets.length).withContext('exactly one keyword sheet in the shell').toBe(1);
  });

  it('keeps the app inert until the Compleat intro completes', fakeAsync(() => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.app-shell').hasAttribute('inert')).toBeTrue();
    fixture.nativeElement.querySelector('.intro-skip').click();
    tick(320);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-brand-intro')).toBeNull();
    expect(fixture.nativeElement.querySelector('.app-shell').hasAttribute('inert')).toBeFalse();
    fixture.destroy();
  }));

  // Said once the intro is gone: a toast under it would have run out unread (MtgEngine#1208).
  it('says who took over only when the intro completes', fakeAsync(() => {
    sessionStorage.setItem('auth_switched', 'Nissa');
    const show = spyOn(TestBed.inject(ToastService), 'show');
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    expect(show).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector('.intro-skip').click();
    tick(320);
    expect(show).toHaveBeenCalledOnceWith('Signed in as Nissa in another tab.', 'info', 5000);
    fixture.destroy();
  }));

  it('starts the Tab order at a skip link that lands in the one main landmark', () => {
    const fixture = TestBed.createComponent(AppComponent);
    document.body.appendChild(fixture.nativeElement);
    // The shell is inert under the intro, and nothing inert can take focus.
    fixture.componentInstance.introVisible.set(false);
    fixture.detectChanges();
    const shell: HTMLElement = fixture.nativeElement.querySelector('.app-shell');

    const first = shell.querySelector<HTMLElement>('a[href], button, [tabindex="0"]');
    expect(first?.classList).withContext('first focusable in the shell').toContain('skip-link');
    expect(first?.textContent?.trim()).toBe('Skip to content');

    const mains = fixture.nativeElement.querySelectorAll('main');
    expect(mains.length).withContext('exactly one main landmark').toBe(1);
    expect(first?.getAttribute('href')).toBe('#' + mains[0].id);
    expect(mains[0].querySelector('router-outlet'))
      .withContext('pages render inside it')
      .not.toBeNull();

    const click = new MouseEvent('click', { cancelable: true, bubbles: true });
    first!.dispatchEvent(click);

    expect(click.defaultPrevented).withContext('no fragment navigation for the router').toBeTrue();
    expect(document.activeElement).toBe(mains[0]);
    fixture.destroy();
  });

  it('makes the page inert while the navigation drawer is open', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const main: HTMLElement = fixture.nativeElement.querySelector('main');
    expect(main.hasAttribute('inert')).toBeFalse();

    fixture.nativeElement.querySelector('.nav-toggle').click();
    fixture.detectChanges();

    expect(main.hasAttribute('inert')).toBeTrue();
    fixture.destroy();
  });

  it('keeps the shell chrome it already had', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-navbar')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-toast-container')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('router-outlet')).not.toBeNull();
  });

  it('puts up the offline notice when the connection drops', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    window.dispatchEvent(new Event('offline'));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-toast-container').textContent).toContain(
      'You’re offline',
    );
    window.dispatchEvent(new Event('online'));
    fixture.destroy();
  });

  it('announces through a polite live region that is in the page before it speaks', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const region: HTMLElement = fixture.nativeElement.querySelector(
      '.app-shell [aria-live="polite"]',
    );
    expect(region).withContext('live region present while silent').not.toBeNull();
    expect(region.textContent!.trim()).toBe('');

    TestBed.inject(RouteFocusService).announcement.set('Life counter - Compleat');
    fixture.detectChanges();

    expect(region.textContent!.trim()).toBe('Life counter - Compleat');
    fixture.destroy();
  });

  // A desktop browser has no notch: the --safe-* tokens stand in for env(safe-area-inset-*),
  // which is all they read from on a phone with viewport-fit=cover.
  it('starts the page at the bar bottom and keeps it off a landscape notch', () => {
    const root = document.documentElement;
    root.style.setProperty('--safe-top', '47px');
    root.style.setProperty('--safe-left', '59px');
    root.style.setProperty('--safe-right', '31px');
    const fixture = TestBed.createComponent(AppComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.componentInstance.introVisible.set(false);
    fixture.detectChanges();
    try {
      const main = getComputedStyle(fixture.nativeElement.querySelector('main'));
      const bar = fixture.nativeElement.querySelector('.top-bar').getBoundingClientRect();
      expect(bar.height).withContext('bar box, notch included').toBe(99);
      expect(main.marginTop).withContext('page starts where the bar ends').toBe('99px');
      expect(main.height)
        .withContext('and fills the rest')
        .toBe(`${window.innerHeight - 99}px`);
      expect(main.paddingLeft).toBe('59px');
      expect(main.paddingRight).toBe('31px');
      const skip = fixture.nativeElement.querySelector('.skip-link').getBoundingClientRect();
      expect(skip.bottom)
        .withContext('the unfocused skip link stays off screen')
        .toBeLessThanOrEqual(0);
    } finally {
      fixture.destroy();
      ['--safe-top', '--safe-left', '--safe-right'].forEach((p) => root.style.removeProperty(p));
    }
  });
});

@Component({ standalone: true, template: '<h1>First page</h1>' })
class FirstPageComponent {}

@Component({ standalone: true, template: '<h1>Second page</h1>' })
class SecondPageComponent {}

describe('AppComponent route changes', () => {
  it('lands keyboard focus on the new page heading inside main after a navigation', async () => {
    TestBed.configureTestingModule({
      imports: [AppComponent, HttpClientTestingModule],
      providers: [
        provideRouter([
          { path: 'first', component: FirstPageComponent },
          { path: 'second', component: SecondPageComponent },
        ]),
        provideMockStore({ initialState: { auth: { user: null, token: null } } }),
      ],
    });
    const fixture = TestBed.createComponent(AppComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.componentInstance.introVisible.set(false);
    fixture.detectChanges();
    fixture.autoDetectChanges();
    const router = TestBed.inject(Router);

    await router.navigateByUrl('/first');
    await router.navigateByUrl('/second');
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));

    const active = document.activeElement as HTMLElement;
    expect(active.tagName).toBe('H1');
    expect(active.textContent!.trim()).toBe('Second page');
    expect(active.closest('main')).toBe(fixture.nativeElement.querySelector('main'));
    fixture.destroy();
  });
});
