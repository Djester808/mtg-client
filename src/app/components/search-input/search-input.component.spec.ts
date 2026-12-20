import { TestBed, ComponentFixture } from '@angular/core/testing';
import { SearchInputComponent } from './search-input.component';

describe('SearchInputComponent: the clear button (MtgEngine#616)', () => {
  let fixture: ComponentFixture<SearchInputComponent>;
  const el = (): HTMLElement => fixture.nativeElement;
  const input = () => el().querySelector<HTMLInputElement>('.si-input')!;
  const clear = () => el().querySelector<HTMLButtonElement>('button.search-clear');
  const ctlH = () =>
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctl-h'));

  beforeEach(async () => {
    fixture = TestBed.createComponent(SearchInputComponent);
    fixture.componentRef.setInput('debounceMs', 0);
    fixture.componentRef.setInput('value', 'bolt');
    document.body.appendChild(el());
    fixture.detectChanges();
    // ngModel writes the value into the input a tick later.
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => el().remove());

  it('empties the value at once, tells both outputs, and leaves the caret in the field', () => {
    const changes: string[] = [];
    const debounced: string[] = [];
    fixture.componentInstance.valueChange.subscribe((v) => changes.push(v));
    fixture.componentInstance.debouncedChange.subscribe((v) => debounced.push(v));

    clear()!.click();
    fixture.detectChanges();

    expect(changes).toEqual(['']);
    expect(debounced).toEqual(['']);
    expect(document.activeElement).toBe(input());
    expect(clear()).withContext('nothing left to clear').toBeNull();
  });

  it('is a --ctl-h square inside a field at least as tall, with the text stopping short of it', () => {
    const box = input().getBoundingClientRect();
    const btn = clear()!.getBoundingClientRect();
    expect([btn.width, btn.height]).toEqual([ctlH(), ctlH()]);
    expect(box.height).toBeGreaterThanOrEqual(ctlH());
    expect(btn.top).toBeGreaterThanOrEqual(box.top);
    expect(btn.bottom).toBeLessThanOrEqual(box.bottom);
    expect(btn.right).toBeLessThanOrEqual(box.right);
    const textRight = box.right - parseFloat(getComputedStyle(input()).paddingRight);
    expect(textRight).toBeLessThanOrEqual(btn.left);
  });
});
