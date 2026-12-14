import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { EmailVerificationBannerComponent } from './email-verification-banner.component';
import { FILLS_VIEWPORT } from '../../shared/fills-viewport';

@Component({ standalone: true, template: '<p>page</p>' })
class PageComponent {}

const ACCOUNT = {
  id: 'user',
  username: 'Nissa',
  email: 'nissa@example.test',
  emailVerified: false,
  createdAt: '2026-01-01T00:00:00Z',
};

describe('EmailVerificationBannerComponent', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;

  async function setup(account: object | null, url = '/collection') {
    TestBed.configureTestingModule({
      imports: [EmailVerificationBannerComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { token: account ? 'jwt' : null } } }),
        provideRouter([
          { path: 'collection', component: PageComponent },
          { path: 'account/security', component: PageComponent },
          { path: 'table', component: PageComponent, data: { [FILLS_VIEWPORT]: true } },
          {
            path: 'hub',
            children: [
              { path: 'board', component: PageComponent, data: { [FILLS_VIEWPORT]: true } },
            ],
          },
        ]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(url);
    const fixture = TestBed.createComponent(EmailVerificationBannerComponent);
    fixture.detectChanges();
    // The service reads the account a turn after the session appears.
    await new Promise((resolve) => setTimeout(resolve));
    if (account) http.expectOne('/api/account').flush(account);
    fixture.detectChanges();
    return fixture;
  }
  const banner = (el: HTMLElement) => el.querySelector('.verify-banner');
  afterEach(() => http.verify());

  it('asks an unverified account to enter its code and links to the form', async () => {
    const fixture = await setup(ACCOUNT);
    const el = fixture.nativeElement as HTMLElement;

    expect(banner(el)?.textContent).toContain('We sent a six-digit code to nissa@example.test');
    const link = el.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/account/security#email-verification');
  });

  it('stays away for a verified account', async () => {
    const fixture = await setup({ ...ACCOUNT, emailVerified: true });
    expect(banner(fixture.nativeElement)).toBeNull();
  });

  it('stays away while signed out', async () => {
    const fixture = await setup(null);
    expect(banner(fixture.nativeElement)).toBeNull();
  });

  it('is not shown on the page that holds the form', async () => {
    const fixture = await setup(ACCOUNT, '/account/security');
    expect(banner(fixture.nativeElement)).toBeNull();

    await harness.navigateByUrl('/collection');
    fixture.detectChanges();
    expect(banner(fixture.nativeElement)).not.toBeNull();
  });

  it('stays off a page that fills the viewport, which it would push off screen', async () => {
    const fixture = await setup(ACCOUNT, '/table');
    expect(banner(fixture.nativeElement)).toBeNull();

    await harness.navigateByUrl('/hub/board');
    fixture.detectChanges();
    expect(banner(fixture.nativeElement)).withContext('marked child route').toBeNull();

    await harness.navigateByUrl('/collection');
    fixture.detectChanges();
    expect(banner(fixture.nativeElement)).not.toBeNull();

    await harness.navigateByUrl('/table?seat=2');
    fixture.detectChanges();
    expect(banner(fixture.nativeElement)).toBeNull();
  });

  it('goes away for the session with Later', async () => {
    const fixture = await setup(ACCOUNT);
    const later = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((b) => b.textContent!.trim() === 'Later')!;

    later.click();
    fixture.detectChanges();

    expect(banner(fixture.nativeElement)).toBeNull();
  });
});
