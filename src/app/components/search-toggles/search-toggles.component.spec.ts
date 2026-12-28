import { TestBed, ComponentFixture } from '@angular/core/testing';
import { SearchTogglesComponent } from './search-toggles.component';

describe('SearchTogglesComponent', () => {
  let fixture: ComponentFixture<SearchTogglesComponent>;
  const buttons = (): HTMLButtonElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('button'));
  const pressed = () => buttons().map((b) => b.getAttribute('aria-pressed'));

  beforeEach(() => {
    fixture = TestBed.createComponent(SearchTogglesComponent);
    fixture.detectChanges();
  });

  it('names each toggle for what it does, since Aa, \\b and .* are not names', () => {
    expect(buttons().map((b) => [b.textContent!.trim(), b.getAttribute('aria-label')])).toEqual([
      ['Aa', 'Match case'],
      ['\\b', 'Match whole word'],
      ['.*', 'Use regular expression'],
    ]);
    expect(buttons().every((b) => b.type === 'button')).toBeTrue();
  });

  it('announces each state it is given, independently of the others', () => {
    expect(pressed()).toEqual(['false', 'false', 'false']);

    fixture.componentRef.setInput('matchWord', true);
    fixture.detectChanges();
    expect(pressed()).toEqual(['false', 'true', 'false']);

    fixture.componentRef.setInput('matchCase', true);
    fixture.componentRef.setInput('matchWord', false);
    fixture.componentRef.setInput('useRegex', true);
    fixture.detectChanges();
    expect(pressed()).toEqual(['true', 'false', 'true']);
  });

  it('reports a press on one toggle as that toggle only', () => {
    const c = fixture.componentInstance;
    const seen: string[] = [];
    c.matchCaseToggled.subscribe(() => seen.push('case'));
    c.matchWordToggled.subscribe(() => seen.push('word'));
    c.useRegexToggled.subscribe(() => seen.push('regex'));

    const [matchCase, matchWord, useRegex] = buttons();
    useRegex.click();
    matchCase.click();
    matchWord.click();

    expect(seen).toEqual(['regex', 'case', 'word']);
  });

  it("draws and names Build's toggles as the collection search does", () => {
    fixture.componentRef.setInput('collection', true);
    fixture.detectChanges();

    expect(buttons().map((b) => [b.textContent!.trim(), b.getAttribute('aria-label')])).toEqual([
      ['Aa', 'Match case'],
      ['ab', 'Whole word'],
      ['.*', 'Regular expression'],
    ]);
    const word = buttons()[1].querySelector('span')!;
    expect(getComputedStyle(word).textDecorationLine).toBe('underline');
  });
});
