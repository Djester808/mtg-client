import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { LabelFitDirective } from './label-fit.directive';

@Component({
  standalone: true,
  imports: [LabelFitDirective],
  styles: ['[appLabelFit] span span:not([hidden]) { display: block; }'],
  template: `<header [style.display]="'block'" [style.width.px]="room">
    <div appLabelFit style="display:flex;font:16px/20px monospace;width:max-content">
      <i #fitIcon></i>
      <span #fitSlot [style.display]="slot" style="max-width:100px;height:40px">
        <span #fitText style="min-width:min-content">{{ name }}</span>
        <span #fitFront hidden style="min-width:min-content">{{ front }}</span>
      </span>
    </div>
  </header>`,
})
class LabelComponent {
  room = 300;
  slot = 'block';
  name = 'Name';
  front = '';
}

describe('Whole labels', () => {
  let fixture: ComponentFixture<LabelComponent>;
  let button: HTMLElement;
  let text: HTMLElement;

  const frames = () =>
    new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

  async function show(state: Partial<LabelComponent>): Promise<void> {
    Object.assign(fixture.componentInstance, state);
    fixture.detectChanges();
    await frames();
  }

  beforeEach(() => {
    fixture = TestBed.createComponent(LabelComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    button = el.querySelector('[appLabelFit]')!;
    text = button.querySelector('span span')!;
  });

  afterEach(() => {
    fixture.destroy();
    (fixture.nativeElement as HTMLElement).remove();
  });

  it('falls back when the words are too wide or too tall, and comes back', async () => {
    for (const [name, spare] of [
      ['Name', false],
      ['Averyveryveryverylongword', true],
      ['Name', false],
      ['one two one two one two one two one two one two', true],
    ] as const) {
      await show({ name });
      expect(button.classList.contains('is-spare')).withContext(name).toBe(spare);
    }
  });

  it('keeps the full label first, then both fronts, then only the icon', async () => {
    const front = button.querySelectorAll<HTMLElement>('span span')[1];
    for (const [name, alternative, choice] of [
      ['One // A', 'One', 'full'],
      ['One // Reverse + Two // Other', 'One + Two', 'front'],
      ['One // Reverse + Two // Other', 'One + Veryveryverylongword', 'icon'],
      ['One // Reverse + Two // Other', 'One + Two', 'front'],
      ['One', '', 'full'],
    ] as const) {
      await show({ name, front: alternative });
      expect(button.classList.contains('is-spare'))
        .withContext(choice)
        .toBe(choice === 'icon');
      expect(front.hidden)
        .withContext(choice)
        .toBe(choice !== 'front');
      expect(text.hidden)
        .withContext(choice)
        .toBe(choice === 'front');
    }
  });

  it('gives two lines the width of the longer one', async () => {
    await show({ name: 'Abcdefgh Ijkl' });
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = Array.from(range.getClientRects());
    expect(text.offsetHeight).toBe(40);
    expect(text.offsetWidth).toBe(Math.ceil(Math.max(...lines.map((line) => line.width))));
    expect(text.offsetWidth).toBeLessThan(90);
    expect(lines.length).toBe(2);
    await show({ name: 'Name' });
    expect(text.offsetHeight).toBe(20);
  });

  it('does not round a short label down to a second line', async () => {
    // Force a fractional width which offsetWidth would round down.
    await show({ name: 'Ab cd' });
    text.style.width = 'max-content';
    const width = text.getBoundingClientRect().width;
    text.style.wordSpacing = Math.ceil(width) + 0.4 - width + 'px';
    await show({ room: 301 });
    expect(text.offsetHeight).toBe(20);
  });

  it('gives the width in its own pixels while the button is scaled', async () => {
    button.style.transform = 'scale(2)';
    await show({ name: 'Abcdefgh' });
    expect(text.offsetWidth).toBeLessThan(90);
  });

  it('does not leave the header in its measuring layout when a measure fails', async () => {
    await show({ name: 'Name' });
    const header = button.closest('header')!;
    const fit = fixture.debugElement
      .query(By.directive(LabelFitDirective))
      .injector.get(LabelFitDirective) as unknown as { measure(): void };
    spyOn(document, 'createRange').and.throwError('no range');
    expect(() => fit.measure()).toThrowError('no range');
    expect(header.classList).not.toContain('is-fitting');
  });

  it('measures again when the room changes, not only the words', async () => {
    await show({ name: 'Abcdefgh', room: 300 });
    expect(text.style.width).not.toBe('');
    await show({ slot: 'contents', room: 299 });
    expect(text.style.width).toBe('');
    expect(button.classList.contains('is-spare')).toBeFalse();
  });
});
