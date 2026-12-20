import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TabKeysDirective } from './tab-keys.directive';

/** Two frames: the layout has run, and the resize observer has reported it. */
const laidOut = (): Promise<void> =>
  new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

@Component({
  standalone: true,
  imports: [TabKeysDirective],
  template: `
    <div role="tablist" appTabKeys>
      @for (tab of tabs; track tab) {
        <button
          role="tab"
          [disabled]="tab === 'Off'"
          [attr.aria-selected]="selected === tab"
          [attr.tabindex]="selected === tab ? 0 : -1"
          (click)="selected = tab"
        >
          {{ tab }}
        </button>
      }
      <button class="not-a-tab">Other</button>
    </div>
  `,
})
class TabsHostComponent {
  tabs = ['Lands', 'Creatures', 'Off', 'Spells'];
  selected = 'Lands';
}

describe('TabKeysDirective', () => {
  let fixture: ComponentFixture<TabsHostComponent>;
  let tabs: HTMLButtonElement[];

  const press = (key: string, target: Element | null = document.activeElement): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target!.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  const focused = (): string => (document.activeElement as HTMLElement).textContent!.trim();

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [TabsHostComponent] });
    fixture = TestBed.createComponent(TabsHostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    tabs = Array.from(fixture.nativeElement.querySelectorAll('[role="tab"]'));
    tabs[0].focus();
  });

  afterEach(() => {
    fixture.destroy();
    (fixture.nativeElement as HTMLElement).remove();
  });

  it('ArrowRight focuses and selects the next tab, skipping a disabled one', () => {
    expect(press('ArrowRight').defaultPrevented).toBeTrue();
    expect(focused()).toBe('Creatures');
    expect(fixture.componentInstance.selected).toBe('Creatures');
    press('ArrowRight');
    expect(focused()).toBe('Spells');
    expect(fixture.componentInstance.selected).toBe('Spells');
  });

  it('ArrowRight wraps from the last tab to the first, ArrowLeft from the first to the last', () => {
    press('ArrowLeft');
    expect(focused()).toBe('Spells');
    press('ArrowRight');
    expect(focused()).toBe('Lands');
    expect(fixture.componentInstance.selected).toBe('Lands');
  });

  it('Home and End jump to the ends', () => {
    press('End');
    expect(focused()).toBe('Spells');
    press('Home');
    expect(focused()).toBe('Lands');
  });

  // The directive's whole contract with its host: it moves focus itself (a scripted click
  // does not), and selects by clicking the new tab once, so the host's own (click) handler
  // stays the one place selection happens. The host owns aria-selected and tabindex.
  it('moves focus itself and clicks only the new tab, once', () => {
    const clicks = tabs.map(() => 0);
    tabs.forEach((tab, i) => tab.addEventListener('click', () => clicks[i]++));
    press('End');
    expect(document.activeElement).toBe(tabs[3]);
    expect(clicks).toEqual([0, 0, 0, 1]);
  });

  // A row that has reflowed to one tab a line (the seat sheet at large text, MtgEngine#606)
  // runs down the screen, so Down and Up move along it as Right and Left do.
  it('ArrowDown and ArrowUp move along a row whose tabs sit one a line', () => {
    tabs.forEach((tab) => (tab.style.display = 'block'));
    expect(press('ArrowDown').defaultPrevented).toBeTrue();
    expect(focused()).toBe('Creatures');
    expect(fixture.componentInstance.selected).toBe('Creatures');
    press('ArrowUp');
    press('ArrowUp');
    expect(focused()).toBe('Spells');
    expect(fixture.componentInstance.selected).toBe('Spells');
  });

  // A screen reader names the arrows that move a tablist from its aria-orientation, so the
  // attribute follows the layout both ways.
  it('says aria-orientation vertical while its tabs sit one a line, horizontal in a row', async () => {
    const list: HTMLElement = fixture.nativeElement.querySelector('[role="tablist"]');
    await laidOut();
    expect(list.getAttribute('aria-orientation')).toBe('horizontal');
    tabs.forEach((tab) => (tab.style.display = 'block'));
    await laidOut();
    expect(list.getAttribute('aria-orientation')).toBe('vertical');
    tabs.forEach((tab) => (tab.style.display = ''));
    await laidOut();
    expect(list.getAttribute('aria-orientation')).toBe('horizontal');
  });

  it('stops following the layout once destroyed', async () => {
    const list: HTMLElement = fixture.nativeElement.querySelector('[role="tablist"]');
    await laidOut();
    fixture.destroy();
    tabs.forEach((tab) => (tab.style.display = 'block'));
    await laidOut();
    expect(list.getAttribute('aria-orientation')).toBe('horizontal');
  });

  it('ignores other keys, and keys pressed on something that is not a tab', () => {
    // Tabs run in a line, so Up and Down are not theirs (a radio group answers them).
    expect(press('ArrowDown').defaultPrevented).toBeFalse();
    expect(press('ArrowUp').defaultPrevented).toBeFalse();
    expect(press('Enter').defaultPrevented).toBeFalse();
    expect(focused()).toBe('Lands');

    const other = fixture.nativeElement.querySelector('.not-a-tab') as HTMLButtonElement;
    other.focus();
    expect(press('ArrowRight').defaultPrevented).toBeFalse();
    expect(document.activeElement).toBe(other);
    expect(fixture.componentInstance.selected).toBe('Lands');
  });
});

@Component({
  standalone: true,
  imports: [TabKeysDirective],
  template: `
    <div role="radiogroup" aria-label="Players" appTabKeys>
      @for (n of counts; track n) {
        <button
          role="radio"
          [disabled]="n === 3"
          [attr.aria-checked]="chosen === n"
          [attr.tabindex]="chosen === n ? 0 : -1"
          (click)="chosen = n"
        >
          {{ n }}
        </button>
      }
    </div>
  `,
})
class RadiosHostComponent {
  counts = [2, 3, 4, 5];
  chosen = 2;
}

describe('TabKeysDirective on a radio group', () => {
  let fixture: ComponentFixture<RadiosHostComponent>;

  const press = (key: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [RadiosHostComponent] });
    fixture = TestBed.createComponent(RadiosHostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[role="radio"]').focus();
  });

  afterEach(() => {
    fixture.destroy();
    (fixture.nativeElement as HTMLElement).remove();
  });

  it('ArrowDown and ArrowRight choose the next radio, skipping a disabled one', () => {
    expect(press('ArrowDown').defaultPrevented).toBeTrue();
    expect(fixture.componentInstance.chosen).toBe(4);
    press('ArrowRight');
    expect(fixture.componentInstance.chosen).toBe(5);
  });

  it('ArrowUp and ArrowLeft choose the previous radio, wrapping from the first to the last', () => {
    expect(press('ArrowUp').defaultPrevented).toBeTrue();
    expect(fixture.componentInstance.chosen).toBe(5);
    press('ArrowLeft');
    expect(fixture.componentInstance.chosen).toBe(4);
  });

  it('leaves aria-orientation off a radio group, whose arrows run both ways', async () => {
    await laidOut();
    const group: HTMLElement = fixture.nativeElement.querySelector('[role="radiogroup"]');
    expect(group.hasAttribute('aria-orientation')).toBeFalse();
  });

  it('keeps one radio in the Tab order and checks the one it moved to', () => {
    press('ArrowRight');
    const radios: HTMLElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('[role="radio"]'),
    );
    expect(radios.filter((r) => r.tabIndex === 0).map((r) => r.textContent!.trim())).toEqual(['4']);
    expect(radios.filter((r) => r.getAttribute('aria-checked') === 'true').length).toBe(1);
    expect(document.activeElement).toBe(radios[2]);
  });
});
