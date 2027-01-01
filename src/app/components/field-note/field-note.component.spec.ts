import { TestBed } from '@angular/core/testing';
import { FieldNoteComponent } from './field-note.component';

describe('FieldNoteComponent', () => {
  const render = (inputs: { error?: string | null; hint?: string; live?: boolean }) => {
    const fixture = TestBed.createComponent(FieldNoteComponent);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('shows the hint outside the alert box while nothing is wrong', () => {
    const note = render({ hint: '8 to 128 characters' });
    expect(note.querySelector('.field-hint')!.textContent!.trim()).toBe('8 to 128 characters');
    expect(note.querySelector('[role="alert"]')!.textContent!.trim()).toBe('');
  });

  it('puts the error in the alert box in place of the hint', () => {
    const note = render({ hint: '8 to 128 characters', error: 'Use 8 to 128 characters.' });
    expect(note.querySelector('[role="alert"]')!.textContent!.trim()).toBe(
      'Use 8 to 128 characters.',
    );
    expect(note.querySelector('.field-hint')).toBeNull();
  });

  it('keeps a line free under a field with neither', () => {
    const note = render({});
    document.body.append(note);
    expect(note.getBoundingClientRect().height).toBe(20);
    note.remove();
  });

  it('reads out only a hint that is marked live', () => {
    expect(render({ hint: 'a' }).querySelector('[aria-live]')).toBeNull();
    expect(render({ hint: 'a', live: true }).querySelector('[aria-live="polite"]')).not.toBeNull();
  });
});
