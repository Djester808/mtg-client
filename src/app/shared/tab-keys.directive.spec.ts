import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TabKeysDirective } from './tab-keys.directive';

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

  it('ignores other keys, and keys pressed on something that is not a tab', () => {
    expect(press('ArrowDown').defaultPrevented).toBeFalse();
    expect(press('Enter').defaultPrevented).toBeFalse();
    expect(focused()).toBe('Lands');

    const other = fixture.nativeElement.querySelector('.not-a-tab') as HTMLButtonElement;
    other.focus();
    expect(press('ArrowRight').defaultPrevented).toBeFalse();
    expect(document.activeElement).toBe(other);
    expect(fixture.componentInstance.selected).toBe('Lands');
  });
});
