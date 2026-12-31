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

  async function shown(width: number): Promise<string[]> {
    const fixture = TestBed.createComponent(HostComponent);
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

@Component({
  standalone: true,
  imports: [HeaderFitDirective],
  template: `<div appHeaderFit="label">
    <span #fitPart style="display:block;width:80px;height:34px">
      <span #fitPart style="display:block" [style.width.px]="width" [style.height.px]="height"
        >Name</span
      >
    </span>
  </div>`,
})
class LabelComponent {
  width = 80;
  height = 34;
}

describe('Whole commander labels', () => {
  it('falls back for either overflow and restores an exact fit on the same button', async () => {
    const fixture = TestBed.createComponent(LabelComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    for (const [width, height, spare] of [
      [81, 34, true],
      [80, 34, false],
      [80, 35, true],
      [79, 33, false],
    ] as const) {
      Object.assign(fixture.componentInstance, { width, height });
      fixture.detectChanges();
      await new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      );
      expect(el.firstElementChild!.classList.contains('is-spare'))
        .withContext(width + ' x ' + height)
        .toBe(spare);
    }
    fixture.destroy();
    el.remove();
  });
});
