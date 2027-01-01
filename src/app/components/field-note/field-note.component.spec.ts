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

  it('takes no room in the column while it has neither, and room once it does', () => {
    const column = document.createElement('div');
    column.style.cssText = 'display:flex;flex-direction:column;gap:8px';
    document.body.append(column);
    const note = render({});
    column.append(note);
    expect(column.getBoundingClientRect().height).toBe(0);
    column.append(render({ hint: 'a' }));
    expect(column.getBoundingClientRect().height)
      .withContext('one hint, no gap for the empty note')
      .toBe(column.lastElementChild!.getBoundingClientRect().height);
    column.remove();
  });

  it('reads out only a hint that is marked live', () => {
    expect(render({ hint: 'a' }).querySelector('[aria-live]')).toBeNull();
    expect(render({ hint: 'a', live: true }).querySelector('[aria-live="polite"]')).not.toBeNull();
  });
});
