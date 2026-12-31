import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LabelFitDirective } from './label-fit.directive';

@Component({
  standalone: true,
  imports: [LabelFitDirective],
  template: `<div [style.width.px]="room">
    <div appLabelFit style="display:flex;font:16px/20px monospace;width:max-content">
      <i #fitIcon></i>
      <span #fitSlot [style.display]="slot" style="max-width:100px;height:40px">
        <span #fitText style="display:block;min-width:min-content">{{ name }}</span>
      </span>
    </div>
  </div>`,
})
class LabelComponent {
  room = 300;
  slot = 'block';
  name = 'Name';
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

  it('gives two lines the width of the longer one', async () => {
    await show({ name: 'Abcdefgh Ijkl' });
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = Array.from(range.getClientRects());
    expect(text.offsetHeight).toBe(40);
    expect(text.offsetWidth).toBe(Math.ceil(Math.max(...lines.map((line) => line.width))));
    expect(text.offsetWidth).toBeLessThan(90);
    expect(button.classList).toContain('is-two');
    await show({ name: 'Name' });
    expect(button.classList).not.toContain('is-two');
  });

  it('gives the width in its own pixels while the button is scaled', async () => {
    button.style.transform = 'scale(2)';
    await show({ name: 'Abcdefgh' });
    expect(text.offsetWidth).toBeLessThan(90);
  });

  it('measures again when the room changes, not only the words', async () => {
    await show({ name: 'Abcdefgh', room: 300 });
    expect(text.style.width).not.toBe('');
    await show({ slot: 'contents', room: 299 });
    expect(text.style.width).toBe('');
    expect(button.classList.contains('is-spare')).toBeFalse();
  });
});
