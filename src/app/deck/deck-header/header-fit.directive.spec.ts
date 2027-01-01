import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HeaderFitDirective } from './header-fit.directive';

/** Three 40 px tags, 30 px labels and a 6 px gap: n tags and their label need 46n + 30 px. */
@Component({
  standalone: true,
  imports: [HeaderFitDirective],
  template: `<div appHeaderFit [style.width.px]="width" style="display:flex;column-gap:6px">
    <span #fitPart style="flex:none;width:30px">+3 tags</span>
    <span #fitPart style="flex:none;width:40px">one</span>
    <span #fitPart style="flex:none;width:30px">+2 tags</span>
    <span #fitPart style="flex:none;width:40px">two</span>
    <span #fitPart style="flex:none;width:30px">+1 tag</span>
    <span #fitPart style="flex:none;width:40px">three</span>
    <span #fitPart style="flex:none;width:30px">+ tag</span>
  </div>`,
})
class HostComponent {
  width = 0;
}

describe('Whole tags in the header', () => {
  const frames = () =>
    new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

  async function shown(width: number, optional = false): Promise<string[]> {
    const fixture = TestBed.createComponent(HostComponent);
    if (optional) fixture.nativeElement.querySelector('div').setAttribute('fitOptionalEnd', '');
    fixture.componentInstance.width = width;
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await frames();
    const parts = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('span'));
    const texts = parts.filter((p) => !p.classList.contains('is-spare')).map((p) => p.textContent!);
    fixture.destroy();
    fixture.nativeElement.remove();
    return texts;
  }

  it('fits whole filters before spending any remaining space on the optional action', async () => {
    expect(await shown(29, true)).toEqual([]);
    // No item fits: no lone count, only the action.
    expect(await shown(30, true)).toEqual(['+ tag']);
    expect(await shown(75, true)).toEqual(['+ tag']);
    expect(await shown(76, true)).toEqual(['one', '+2 tags']);
    expect(await shown(112, true)).toEqual(['one', '+2 tags', '+ tag']);
    expect(await shown(131, true)).toEqual(['one', 'two', '+1 tag']);
    expect(await shown(132, true)).toEqual(['one', 'two', 'three']);
    expect(await shown(168, true)).toEqual(['one', 'two', 'three', '+ tag']);
  });

  it('shows the tags that fit and counts the hidden ones', async () => {
    expect(await shown(121)).toEqual(['one', '+2 tags']);
  });

  it('keeps a tag that fits exactly', async () => {
    expect(await shown(122)).toEqual(['one', 'two', '+1 tag']);
  });

  it('offers to add a tag when all of them fit', async () => {
    expect(await shown(168)).toEqual(['one', 'two', 'three', '+ tag']);
  });
});
