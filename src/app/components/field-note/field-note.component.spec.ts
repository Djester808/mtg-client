import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FieldNoteComponent } from './field-note.component';

/** Two notes of one column: a second `createComponent` would take the first out of the page. */
@Component({
  standalone: true,
  imports: [FieldNoteComponent],
  template: `<div style="display: flex; flex-direction: column; gap: 8px">
    <app-field-note [hint]="first()" />
    <app-field-note hint="a" />
  </div>`,
})
class TwoNotesComponent {
  readonly first = signal('');
}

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

  it('takes no room and no gap in a column while it has neither, and room once it does', () => {
    const fixture = TestBed.createComponent(TwoNotesComponent);
    fixture.detectChanges();
    const column = (fixture.nativeElement as HTMLElement).querySelector('div')!;
    const height = (n: Element) => n.getBoundingClientRect().height;
    expect(height(column.lastElementChild!)).toBeGreaterThan(0);
    expect(height(column))
      .withContext('one hint, no gap for the empty note')
      .toBe(height(column.lastElementChild!));
    fixture.componentInstance.first.set('b');
    fixture.detectChanges();
    expect(height(column)).toBe(
      height(column.firstElementChild!) + 8 + height(column.lastElementChild!),
    );
  });

  it('reads out only a hint that is marked live', () => {
    expect(render({ hint: 'a' }).querySelector('[aria-live]')).toBeNull();
    expect(render({ hint: 'a', live: true }).querySelector('[aria-live="polite"]')).not.toBeNull();
  });
});
