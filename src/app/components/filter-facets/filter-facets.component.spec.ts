import { TestBed } from '@angular/core/testing';
import { FilterFacetsComponent } from './filter-facets.component';
describe('FilterFacetsComponent disclosure', () => {
  it('names the colour, rarity and type toggles and reports their selections', () => {
    const fixture = TestBed.createComponent(FilterFacetsComponent);
    Object.assign(fixture.componentInstance, {
      colors: [{ code: 'G', symbol: 'g', title: 'Green' }],
      rarities: [{ code: 'rare', label: 'R', title: 'Rare', rarity: 'rare' }],
      types: [{ code: 'Creature' }],
      activeColors: new Set(['G']),
      activeTypes: new Set(['Creature']),
      collapsed: false,
    });
    fixture.detectChanges();
    const chips = fixture.nativeElement.querySelectorAll('app-filter-chips button');
    expect(
      Array.from(chips, (chip: Element) => [
        chip.getAttribute('aria-label'),
        chip.getAttribute('aria-pressed'),
      ]),
    ).toEqual([
      ['Green', 'true'],
      ['Rare', 'false'],
      ['Creature', 'true'],
    ]);
  });

  it('starts compact and lets users reveal filters without clearing selections', () => {
    const fixture = TestBed.createComponent(FilterFacetsComponent);
    const component = fixture.componentInstance;
    component.activeColors = new Set(['W']);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.fx-toggle') as HTMLButtonElement;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.classList.contains('has-active')).toBeTrue();
    button.click();
    fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(component.activeColors.has('W')).toBeTrue();
    button.click();
    fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });
});
