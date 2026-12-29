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

  /** Lets `act` put the reader somewhere, grows the head past half, and reports the class. */
  async function afterGrowing(
    act: (board: HTMLElement, bar: HTMLElement) => void,
    undo?: (board: HTMLElement, bar: HTMLElement) => void,
  ): Promise<boolean> {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    const board: HTMLElement = fixture.nativeElement.firstChild;
    const bar = board.querySelector<HTMLElement>('.filter-bar')!;
    board.insertAdjacentHTML('beforeend', '<div style="height:600px"></div>');
    await frames();
    act(board, bar);
    bar.style.height = '80px';
    await frames();
    if (undo) {
      undo(board, bar);
      await frames();
    }
    const result = board.classList.contains('is-unpinned');
    fixture.destroy();
    fixture.nativeElement.remove();
    return result;
  }

  it('keeps the pin while the reader is scrolled, and reads again at the top', async () => {
    const scroll = (board: HTMLElement) => (board.scrollTop = 50);
    expect(await afterGrowing(scroll)).toBeFalse();
    expect(await afterGrowing(scroll, (board) => (board.scrollTop = 0))).toBeTrue();
  });

  it('keeps the pin while a panel of the bar is open, and reads again once it closes', async () => {
    const open = (_: HTMLElement, bar: HTMLElement) =>
      (bar.innerHTML = '<button aria-expanded="true"></button>');
    expect(await afterGrowing(open)).toBeFalse();
    const close = (_: HTMLElement, bar: HTMLElement) =>
      bar.firstElementChild!.setAttribute('aria-expanded', 'false');
    expect(await afterGrowing(open, close)).toBeTrue();
  });
});
