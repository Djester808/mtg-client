import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CardOpenDirective } from './card-open.directive';

@Component({
  standalone: true,
  imports: [CardOpenDirective],
  template: `
    <div class="tile" (click)="tileClicks = tileClicks + 1">
      <button [appCardOpen]="name" (keyOpen)="opens = opens + 1"></button>
    </div>
  `,
})
class HostComponent {
  name = 'Asmoranomardicadaistinaculdacar';
  opens = 0;
  tileClicks = 0;
}

describe('CardOpenDirective', () => {
  function render() {
    TestBed.configureTestingModule({ imports: [HostComponent] });
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    return { fixture, host: fixture.componentInstance, button };
  }

  const click = (el: HTMLElement, detail: number) =>
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));

  it('is a plain button named by the card, announcing the dialog it opens', () => {
    const { fixture, host, button } = render();
    expect(button.type).toBe('button');
    expect(button.classList).toContain('card-open');
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    expect(button.getAttribute('aria-label')).toBe('Asmoranomardicadaistinaculdacar');
    expect(button.children.length).withContext('nothing nested inside it').toBe(0);

    host.name = 'Lightning Bolt';
    fixture.detectChanges();
    expect(button.getAttribute('aria-label')).toBe('Lightning Bolt');
  });

  // Enter, Space and a screen reader's activate all fire a click that counts no clicks.
  it('opens the card on a key, and the tile underneath never hears it', () => {
    const { host, button } = render();
    click(button, 0);
    expect(host.opens).toBe(1);
    expect(host.tileClicks).withContext('no description overlay, no touch sheet').toBe(0);
  });

  it('leaves a pointer click to the tile underneath', () => {
    const { host, button } = render();
    click(button, 1);
    click(button, 2);
    expect(host.opens).withContext('a click is not a key').toBe(0);
    expect(host.tileClicks).withContext('single and double click reach the tile').toBe(2);
  });

  // The deck's reorder drags ignore presses on buttons, and the search tile's native drag
  // needs an uncancelled press on the tile: a pointer has to land on the tile itself.
  it('lets a press on the card land on the tile under it, uncancelled', () => {
    const { button } = render();
    const tile = button.parentElement!;
    tile.style.cssText = 'position: relative; width: 200px; height: 120px;';
    tile.scrollIntoView({ block: 'center' });
    const r = button.getBoundingClientRect();
    expect(r.width).withContext('stretched over the tile').toBe(200);

    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)!;
    expect(hit).withContext('not the open button').toBe(tile);
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    hit.dispatchEvent(press);
    expect(press.defaultPrevented).toBeFalse();
  });
});
