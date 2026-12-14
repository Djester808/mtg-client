import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NotFoundComponent } from './not-found.component';

describe('NotFoundComponent', () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '**', component: NotFoundComponent }])],
    });
    harness = await RouterTestingHarness.create();
  });

  it('names the page as not found in its one heading', async () => {
    await harness.navigateByUrl('/decks/old-link');

    const headings = harness.routeNativeElement!.querySelectorAll('h1');
    expect(headings.length).toBe(1);
    expect(headings[0].textContent!.trim()).toBe('Page not found');
  });

  it('shows the address that missed, without its query or fragment', async () => {
    await harness.navigateByUrl('/deckz/42?tab=stats#top');

    const path = harness.routeNativeElement!.querySelector('.nf-path')!;
    expect(path.textContent!.trim()).toBe('/deckz/42');
  });

  it('follows the address when one missing page leads to another', async () => {
    await harness.navigateByUrl('/first-typo');
    await harness.navigateByUrl('/second-typo');

    const path = harness.routeNativeElement!.querySelector('.nf-path')!;
    expect(path.textContent!.trim()).toBe('/second-typo');
  });

  it('offers a link home that the router follows', async () => {
    await harness.navigateByUrl('/nowhere');

    const home = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('a.nf-home')!;
    expect(home.textContent!.trim()).toBe('Go home');
    expect(home.getAttribute('href')).toBe('/');

    home.click();
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/');
  });
});
