// A spec file, so the app build does not compile its `expect` calls (MtgEngine#794).
import { checkedAt, pressKey, radioGroup, radios, radioStates } from './radio-group';

/** Walk the whole group, including the wrap, checking the painted and spoken choice together. */
export function expectRadioCycle(
  fixture: { nativeElement: HTMLElement; detectChanges(): void },
  name: string,
  count: number,
  initial = 0,
): void {
  const group = radioGroup(fixture.nativeElement, name);
  const options = radios(group);
  expect(radioStates(group)).withContext(name).toEqual(checkedAt(initial, count));
  options[initial].focus();
  for (let step = 1; step <= count; step++) {
    pressKey(step % 2 ? 'ArrowRight' : 'ArrowDown');
    fixture.detectChanges();
    const index = (initial + step) % count;
    expect(document.activeElement).withContext(name).toBe(options[index]);
    expect(radioStates(group)).withContext(name).toEqual(checkedAt(index, count));
    expect(options.filter((option) => option.classList.contains('is-active')))
      .withContext(name)
      .toEqual([options[index]]);
  }
}
