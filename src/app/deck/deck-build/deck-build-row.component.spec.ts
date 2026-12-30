import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { CardPricesDto } from '../../models/collection.models';
import { makeCard } from '../../testing/test-factories';
import { DeckBuildRowComponent } from './deck-build-row.component';

describe('DeckBuildRowComponent', () => {
  const card = makeCard({
    cardId: 'oracle-1',
    name: 'Island',
    imageUriSmall: 'small',
    prices: { usd: 1.25, usdFoil: 3 } as CardPricesDto,
  });

  function render(inputs: Record<string, unknown>) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideMockStore()],
    });
    const fixture = TestBed.createComponent(DeckBuildRowComponent);
    for (const [key, value] of Object.entries({ card, warnings: [], ...inputs }))
      fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const button = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!;
    return { fixture, host, button };
  }

  it('says a reached limit neutrally, with no warning triangle', () => {
    const { host } = render({ warnings: ['Limit reached'] });
    const mark = host.querySelector('.warning')!;
    expect(mark.classList).toContain('neutral');
    expect(mark.querySelector('.bi-exclamation-triangle')).toBeNull();
    expect(mark.getAttribute('aria-label')).toBe('Limit reached');
    expect(mark.textContent?.trim()).toBe('Limit reached');
  });

  it('keeps the red mark when a fault stands beside a reached limit', () => {
    const { host } = render({ warnings: ['Off color', 'Limit reached'] });
    const mark = host.querySelector('.warning')!;
    expect(mark.classList).not.toContain('neutral');
    expect(mark.querySelector('.bi-exclamation-triangle')).not.toBeNull();
    expect(mark.querySelector('.is-limit')?.textContent?.trim()).toBe('Limit reached');
  });

  it('names the card, ownership and warning, and sends relative steps or preview', () => {
    const { host, fixture, button } = render({
      unowned: true,
      warnings: ['Banned'],
      row: { quantity: 0, quantityFoil: 1, quantityEtched: 2, cardDetails: card },
    });
    expect(host.querySelector('.unowned')?.textContent).toBe('Not owned');
    expect(button('.details').getAttribute('aria-label')).toBe('View Island');
    expect(button('.details').getAttribute('aria-description')).toBe('Banned Not owned');
    expect(host.querySelector('img')?.getAttribute('src')).toBe('small');
    expect(host.querySelector('.meta .price')?.textContent).toBe('$3.00');
    expect(host.querySelector('.steps b')?.textContent).toBe('3');
    const events: (string | number)[] = [];
    fixture.componentInstance.step.subscribe((delta) => events.push(delta));
    fixture.componentInstance.preview.subscribe(() => events.push('preview'));
    button('[aria-label="Remove one Island"]').click();
    button('[aria-label="Add one Island to Main"]').click();
    button('.details').click();
    expect(events).toEqual([-1, 1, 'preview']);
  });

  it('prices a foil-only row at the selected printing foil price in Search', () => {
    const { host } = render({
      search: true,
      row: { quantity: 0, quantityFoil: 1, cardDetails: card, scryfallId: 'a' },
      printing: { scryfallId: 'a', prices: { usd: 1.25, usdFoil: 3 } },
    });
    expect(host.querySelector('.price')?.textContent).toBe('$3.00');
  });

  it('keeps the price and both steps below a tile warning in words', () => {
    const { host } = render({
      tile: true,
      search: true,
      copies: 5,
      card: { ...card, imageUriNormal: 'normal' },
      warnings: ['Off color', 'Too many'],
    });
    expect(host.classList.contains('tile')).toBeTrue();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('normal');
    expect(host.querySelector(':scope > .warning')?.textContent?.trim()).toBe(
      'Off color · Too many',
    );
    // The tile's button already describes itself with the reasons: the label is for eyes.
    expect(host.querySelector('.warning')?.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelector('.warning + .steps .price')?.textContent).toBe('$1.25');
    expect(host.querySelectorAll('.steps button').length).toBe(2);
    expect(host.querySelector('.steps b')?.textContent).toBe('5');
  });

  it('puts compact counts first and names the warning icon without repeating its words', () => {
    const { host } = render({ compact: true, copies: 2, warnings: ['Too many'] });
    expect(host.classList.contains('compact')).toBeTrue();
    expect(host.firstElementChild?.textContent).toBe('2');
    expect(host.querySelector('.warning')?.getAttribute('aria-label')).toBe('Too many');
    // The tip is on the hidden icon, so the named image carries no description.
    expect(host.querySelector('.warning')?.hasAttribute('title')).toBeFalse();
    expect(host.querySelector('.warning i')?.getAttribute('title')).toBe('Too many');
    expect(host.querySelector('.warning i')?.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelector('.warning')?.textContent?.trim()).toBe('');
    expect(host.querySelector('img,.steps b,.price')).toBeNull();
  });

  it('adds no line to a list row when its picture fails, and still says so', () => {
    const { host, fixture, button } = render({ search: true });
    const words = () => host.querySelector('.text')!.textContent!.replace(/\s+/g, ' ').trim();
    const before = words();
    host.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(words()).toBe(before);
    expect(button('.details').getAttribute('aria-description')).toContain("Picture didn't load");
    expect(host.querySelector('app-tile-art b')).toBeNull();
  });

  it('says in a Find Commander tile that its picture did not load', () => {
    const { host, fixture } = render({ search: true, choosing: true, tile: true });
    host.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(host.querySelector('app-tile-art b')?.textContent).toBe('Island');
    expect(host.querySelector('app-tile-art .message')?.textContent).toContain(
      "Picture didn't load",
    );
  });

  it('disables an unknown preview and offers only plus at zero', () => {
    const { host, button } = render({ card: null });
    expect(button('.details').disabled).toBeTrue();
    expect(host.querySelector('.row-name')?.textContent).toBe('Unknown card');
    expect(host.querySelector('.price')?.textContent).toBe('—');
    expect(host.querySelector('.badges,img,.steps b')).toBeNull();
    expect(
      Array.from(host.querySelectorAll('.steps button'), (b) => b.getAttribute('aria-label')),
    ).toEqual(['Add one Unknown card to Main']);
  });
});
