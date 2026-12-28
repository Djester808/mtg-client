import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PinRoomDirective } from './pin-room.directive';

@Component({
  standalone: true,
  imports: [PinRoomDirective],
  template: `<div appPinRoom style="overflow-y:auto" [style.height.px]="height">
    <div class="board-row" style="position:sticky;height:60px"></div>
    <div class="filter-bar" [style.position]="bar" style="height:40px"></div>
  </div>`,
})
class HostComponent {
  height = 200;
  bar = 'sticky';
}

describe('Pinning only where the cards keep half the board', () => {
  const frames = () =>
    new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

  async function unpinned(height: number, bar = 'sticky'): Promise<boolean> {
    const fixture = TestBed.createComponent(HostComponent);
    Object.assign(fixture.componentInstance, { height, bar });
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    await frames();
    const result = fixture.nativeElement.firstChild.classList.contains('is-unpinned');
    fixture.destroy();
    fixture.nativeElement.remove();
    return result;
  }

  it('pins rows of exactly half the board and drops them a pixel under', async () => {
    expect(await unpinned(200)).toBeFalse();
    expect(await unpinned(199)).toBeTrue();
  });

  it('counts only the rows the stylesheet pins', async () => {
    expect(await unpinned(199, 'static')).toBeFalse();
  });
});
