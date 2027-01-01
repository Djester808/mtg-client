import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SetPickerComponent } from './set-picker.component';

describe('SetPickerComponent', () => {
  let fixture: ComponentFixture<SetPickerComponent>;
  let picker: SetPickerComponent;
  let host: HTMLElement;

  beforeEach(() => {
    fixture = TestBed.createComponent(SetPickerComponent);
    picker = fixture.componentInstance;
    host = fixture.nativeElement;
    document.body.appendChild(host);
  });

  afterEach(() => {
    fixture.destroy();
    host.remove();
  });

  const button = () => host.querySelector<HTMLButtonElement>('.asm-btn')!;
  const menu = () => document.querySelector<HTMLElement>('.asm-menu')!;
  function set(inputs: Record<string, unknown>) {
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  }

  it('keeps a chosen set the list does not hold, by its code', () => {
    set({
      sets: [{ code: 'blb', name: 'Bloomburrow', cardCount: 2, releasedAt: null }],
      value: 'zzz',
    });

    expect(button().textContent!.trim()).toBe('ZZZ');
    expect(button().getAttribute('aria-label')).toBe('Set: ZZZ');
  });

  it('shows the name on the button and the code in its accessible name', () => {
    set({
      sets: [{ code: 'blb', name: 'Bloomburrow', cardCount: 2, releasedAt: null }],
      value: 'BLB',
    });

    expect(button().textContent!.trim()).toBe('Bloomburrow');
    expect(button().getAttribute('aria-label')).toBe('Set: BLB · Bloomburrow');
  });

  it('says why a failed load has no sets and asks again from there', () => {
    let retries = 0;
    picker.retry.subscribe(() => retries++);
    set({ failed: { message: 'Too many requests.' } });

    button().click();
    fixture.detectChanges();

    expect(menu().textContent).toContain("Sets didn't load");
    expect(menu().textContent).toContain('Too many requests.');
    expect(menu().querySelectorAll('[role=option]').length).toBe(0);
    expect(menu().textContent).not.toContain('No sets to show');
    menu().querySelector<HTMLButtonElement>('app-load-error button')!.click();
    expect(retries).toBe(1);
    picker.dismiss();
  });

  it('clears the chosen set from its own button and leaves focus on the field', () => {
    const chosen: (string | null)[] = [];
    picker.valueChange.subscribe((value) => chosen.push(value));
    set({ clearable: true, value: 'blb' });

    host.querySelector<HTMLButtonElement>('.set-clear')!.click();

    expect(chosen).toEqual([null]);
    expect(document.activeElement).toBe(button());
    set({ value: null });
    expect(host.querySelector('.set-clear')).toBeNull();
  });
});
