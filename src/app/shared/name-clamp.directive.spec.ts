import { Component, ViewChild } from '@angular/core';
import { NgIf } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NameClampToggleComponent } from '../components/name-clamp-toggle/name-clamp-toggle.component';
import { settleLayout } from '../testing/layout-settle';
import { NameClampDirective } from './name-clamp.directive';

// The clamp the name-clamp mixin sets, written out so a line is exactly 20 px and a line
// break is a line (pre-line), which makes "three lines" and "four lines" exact.
@Component({
  standalone: true,
  imports: [NgIf, NameClampDirective, NameClampToggleComponent],
  template: `
    <div
      class="tile"
      appNameClamp=".name"
      #nc="appNameClamp"
      [style.width.px]="width"
      [style.height.px]="height"
      [style.--name-lines]="lines"
    >
      <h2 class="name" *ngIf="showName">
        {{ name }}<span class="box" *ngIf="boxHeight" [style.height.px]="boxHeight"></span>
      </h2>
      <app-name-clamp-toggle *ngIf="nc.clamped()" [clamp]="nc" />
    </div>
  `,
  styles: [
    `
      .name {
        font: 14px/20px sans-serif;
        margin: 0;
        white-space: pre-line;
        overflow-wrap: anywhere;
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: var(--name-lines);
        overflow: hidden;
      }
      .box {
        display: inline-block;
        vertical-align: top;
      }
      .is-name-expanded .name {
        -webkit-line-clamp: unset;
      }
    `,
  ],
})
class HostComponent {
  name = 'Short';
  width = 300;
  lines: number | null = 3;
  height: number | null = null;
  showName = true;
  boxHeight: number | null = null;
  @ViewChild(NameClampDirective) clamp!: NameClampDirective;
}

// document.fonts is the browser's boundary, so the spec replaces it with a set the test
// controls: it reports `loadingdone` when told to and resolves `ready` when told to.
class StubFontFaceSet extends EventTarget {
  // The `loadingdone` listeners still attached: a removal only counts when it names the
  // same type and callback the add did, as the real EventTarget requires.
  private attached: unknown[] = [];
  get listeners() {
    return this.attached.length;
  }
  private resolveReady!: () => void;
  readonly ready = new Promise<void>((resolve) => (this.resolveReady = resolve));

  override addEventListener(...args: Parameters<EventTarget['addEventListener']>) {
    if (args[0] === 'loadingdone') this.attached.push(args[1]);
    super.addEventListener(...args);
  }

  override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>) {
    if (args[0] === 'loadingdone') this.attached = this.attached.filter((cb) => cb !== args[1]);
    super.removeEventListener(...args);
  }

  finishLoading() {
    this.dispatchEvent(new Event('loadingdone'));
  }

  finishReady() {
    this.resolveReady();
    return this.ready;
  }
}

describe('NameClampDirective with its toggle', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let el: HTMLElement;
  let fonts: StubFontFaceSet;

  const nameEl = () => el.querySelector<HTMLElement>('.name')!;
  const toggle = () => el.querySelector<HTMLButtonElement>('.name-toggle');
  async function render(patch: Partial<HostComponent> = {}) {
    Object.assign(host, patch);
    fixture.detectChanges();
    await settleLayout();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    fonts = new StubFontFaceSet();
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    el = fixture.nativeElement;
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    // Drops the stub, so document.fonts is the browser's own again.
    delete (document as { fonts?: unknown }).fonts;
  });

  // Nine ten-letter words fit in the three lines of a 300 px tile at 14 px; spread the glyphs
  // by half an em and they need five. The tile has a fixed height and the name's text does
  // not change, so neither observer sees it: this is a web font arriving late.
  const threeLineName = Array.from({ length: 9 }, () => 'sixletters').join(' ');
  async function widenGlyphs() {
    nameEl().style.letterSpacing = '0.5em';
    await settleLayout();
    fixture.detectChanges();
  }

  it('offers nothing for a name that fits', async () => {
    await render({ name: 'Mono Red' });
    expect(toggle()).toBeNull();
  });

  it('offers nothing for a name of exactly the allowed lines', async () => {
    await render({ name: 'a\nb\nc' });
    expect(nameEl().scrollHeight).toBe(60);
    expect(toggle()).toBeNull();
  });

  // The +1 px slack in the measure absorbs a line box a pixel taller than its line-height
  // (an inline box, a fallback font): three lines of 20 px then measure 61 px, which is
  // still three lines. Only a name that is taller than the slack is cut.
  it('offers nothing when three lines measure exactly the threshold, one pixel over their line height', async () => {
    await render({ name: 'a\nb\nc', boxHeight: 21 });
    expect(nameEl().scrollHeight).toBe(61);
    expect(toggle()).toBeNull();
  });

  it('offers the full name once the name needs one line more than allowed', async () => {
    await render({ name: 'a\nb\nc\nd' });
    expect(toggle()!.textContent).toContain('Show full name');
    expect(toggle()!.getAttribute('aria-expanded')).toBe('false');
    expect(nameEl().clientHeight).toBe(60);
  });

  it('reads the allowed lines from the --name-lines property, not a fixed number', async () => {
    await render({ name: 'a\nb\nc', lines: 2 });
    expect(toggle()).not.toBeNull();
  });

  it('opens the whole name, then closes it again', async () => {
    await render({ name: 'a\nb\nc\nd\ne' });
    toggle()!.click();
    fixture.detectChanges();
    expect(nameEl().clientHeight).toBe(100);
    expect(el.querySelector('.tile')!.classList).toContain('is-name-expanded');
    expect(toggle()!.textContent).toContain('Show less');
    expect(toggle()!.getAttribute('aria-expanded')).toBe('true');
    // Open, the name fits its box; the button must stay so it can be closed.
    await settleLayout();
    fixture.detectChanges();
    expect(toggle()).not.toBeNull();

    toggle()!.click();
    fixture.detectChanges();
    expect(nameEl().clientHeight).toBe(60);
    expect(el.querySelector('.tile')!.classList).not.toContain('is-name-expanded');
    expect(toggle()!.getAttribute('aria-expanded')).toBe('false');
  });

  it('is a real button a keyboard user can reach and press', async () => {
    await render({ name: 'a\nb\nc\nd' });
    const button = toggle()!;
    expect(button.tagName).toBe('BUTTON');
    expect(button.type).toBe('button');
    expect(button.tabIndex).toBe(0);
    // The control height: 36 px with a mouse, 44 px on a phone or touch (MtgEngine#369, #429).
    const ctlH = parseFloat(getComputedStyle(button).getPropertyValue('--ctl-h'));
    expect([36, 44]).toContain(ctlH);
    expect(button.getBoundingClientRect().height).toBe(ctlH);
  });

  it('takes the button away, and closes, when a rename makes the name fit', async () => {
    await render({ name: 'a\nb\nc\nd' });
    toggle()!.click();
    fixture.detectChanges();
    await render({ name: 'Short' });
    expect(toggle()).toBeNull();
    expect(el.querySelector('.tile')!.classList).not.toContain('is-name-expanded');
  });

  it('offers the button when a rename makes the name too long', async () => {
    await render({ name: 'Short' });
    await render({ name: 'a\nb\nc\nd' });
    expect(toggle()).not.toBeNull();
  });

  it('follows the tile width: a name that wraps past three lines only when narrow', async () => {
    const words = Array.from({ length: 24 }, () => 'sixletters').join(' ');
    await render({ name: words, width: 900 });
    expect(toggle()).toBeNull();
    await render({ width: 120 });
    expect(toggle()).not.toBeNull();
    await render({ width: 900 });
    expect(toggle()).toBeNull();
  });

  it('offers nothing while the name element is absent (the tile is being renamed)', async () => {
    await render({ name: 'a\nb\nc\nd' });
    await render({ showName: false });
    expect(toggle()).toBeNull();
  });

  it('offers nothing before the name has been measured', async () => {
    host.name = 'a\nb\nc\nd';
    fixture.detectChanges();
    expect(toggle()).toBeNull();
  });

  it('never offers a toggle to a name the clamp mixin does not govern', async () => {
    await render({ name: 'a\nb\nc\nd', lines: null });
    expect(toggle()).toBeNull();
  });

  // A tile of fixed height does not change size when its name does, so only the text
  // change itself can tell the directive.
  it('notices a rename inside a tile whose size does not change', async () => {
    await render({ name: 'Short', height: 200 });
    expect(toggle()).toBeNull();
    await render({ name: 'a\nb\nc\nd' });
    expect(toggle()).not.toBeNull();
    await render({ name: 'Short' });
    expect(toggle()).toBeNull();
  });

  it('notices the name element appearing in a tile whose size does not change', async () => {
    await render({ name: 'a\nb\nc\nd', height: 200, showName: false });
    expect(toggle()).toBeNull();
    await render({ showName: true });
    expect(toggle()).not.toBeNull();
  });

  // Added with the plain DOM API, so no Angular anchor comment is rewritten and only the
  // childList record can report it. The clone keeps the component's style attribute.
  it('notices a name element inserted into the tile by the DOM API', async () => {
    await render({ name: 'a\nb\nc\nd', height: 200 });
    const name = nameEl().cloneNode(true);
    await render({ showName: false });
    expect(toggle()).toBeNull();
    // Let the observer deliver the records of that change, so the insert is the only news.
    await settleLayout();
    el.querySelector('.tile')!.prepend(name);
    await settleLayout();
    fixture.detectChanges();
    expect(toggle()).not.toBeNull();
  });

  describe('when glyph widths change but the tile does not', () => {
    beforeEach(async () => {
      await render({ name: threeLineName, height: 200 });
      expect(nameEl().scrollHeight).toBeLessThanOrEqual(60);
      expect(toggle()).toBeNull();
      await widenGlyphs();
      // Nothing told the directive: the glyphs changed under it.
      expect(nameEl().scrollHeight).toBeGreaterThan(60);
      expect(toggle()).toBeNull();
    });

    it('offers the full name once the fonts report loadingdone', async () => {
      fonts.finishLoading();
      await settleLayout();
      fixture.detectChanges();
      expect(toggle()!.textContent).toContain('Show full name');
    });

    it('offers the full name once the fonts report ready', async () => {
      await fonts.finishReady();
      await settleLayout();
      fixture.detectChanges();
      expect(toggle()).not.toBeNull();
    });

    it('takes the button away when a later load makes the glyphs narrow again', async () => {
      fonts.finishLoading();
      await settleLayout();
      fixture.detectChanges();
      expect(toggle()).not.toBeNull();

      nameEl().style.letterSpacing = '0';
      fonts.finishLoading();
      await settleLayout();
      fixture.detectChanges();
      expect(toggle()).toBeNull();
    });

    it('does nothing for fonts that load after the tile has gone away', async () => {
      fonts.finishLoading();
      await settleLayout();
      expect(host.clamp.clamped()).toBeTrue();

      const name = nameEl();
      fixture.destroy();
      // Narrow the glyphs again: a measure after the tile has gone would see a name that
      // fits and clear the flag, so the flag staying set proves nothing measured.
      name.style.letterSpacing = '0';
      fonts.finishLoading();
      await fonts.finishReady();
      expect(host.clamp.clamped()).toBeTrue();
      expect(fonts.listeners).toBe(0);
    });
  });

  describe('in an environment without document.fonts', () => {
    beforeEach(() => {
      Object.defineProperty(document, 'fonts', { configurable: true, value: undefined });
    });

    it('starts, still measures the name, and tears down without throwing', async () => {
      expect(() => fixture.detectChanges()).not.toThrow();
      await render({ name: 'a\nb\nc\nd' });
      expect(host.clamp.clamped()).toBeTrue();
      expect(toggle()).not.toBeNull();
      expect(() => fixture.destroy()).not.toThrow();
    });
  });

  it('stops observing when the tile goes away', async () => {
    await render({ name: 'a\nb\nc\nd' });
    const resize = spyOn(ResizeObserver.prototype, 'disconnect').and.callThrough();
    const mutate = spyOn(MutationObserver.prototype, 'disconnect').and.callThrough();
    fixture.destroy();
    expect(resize).toHaveBeenCalled();
    expect(mutate).toHaveBeenCalled();
  });
});
