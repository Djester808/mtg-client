import { Component, ElementRef, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NgIf } from '@angular/common';
import { safeAreaBox } from '../../shared/shell-metrics';
import { TileMenuComponent, TileMenuItem } from './tile-menu.component';

const ITEMS: TileMenuItem[] = [
  { id: 'rename', label: 'Rename', icon: 'bi-pencil' },
  { id: 'cover', label: 'Set Cover Image', icon: 'bi-image' },
  { id: 'delete', label: 'Delete', icon: 'bi-trash', danger: true },
];

/**
 * A tile's ⋮ trigger, parked in the viewport where a test puts it, and the menu rendered
 * inside a hovered tile: a transform, which captures position: fixed, and overflow: hidden.
 */
@Component({
  standalone: true,
  imports: [NgIf, TileMenuComponent],
  template: `<button
      #trigger
      type="button"
      class="trigger"
      [style.position]="'fixed'"
      [style.left.px]="x"
      [style.top.px]="y"
      style="width: 44px; height: 44px"
    >
      ⋮
    </button>
    <div class="tile" style="transform: translateY(-3px); overflow: hidden; height: 0">
      <app-tile-menu
        *ngIf="open"
        [anchor]="trigger"
        menuId="m-1"
        label="Options for Elves"
        [items]="items"
        (pick)="picked.push($event); focusAtPick.push(active())"
        (closed)="closed = closed + 1; open = false"
      ></app-tile-menu>
    </div>`,
})
class HostComponent {
  @ViewChild('trigger', { static: true }) trigger!: ElementRef<HTMLButtonElement>;
  open = false;
  x = 100;
  y = 100;
  items = ITEMS;
  picked: string[] = [];
  focusAtPick: (Element | null)[] = [];
  closed = 0;
  active = (): Element | null => document.activeElement;
}

describe('TileMenuComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
  });

  afterEach(() => fixture.destroy());

  function openAt(x: number, y: number): HTMLElement {
    host.x = x;
    host.y = y;
    host.open = true;
    fixture.detectChanges();
    const menu = document.querySelector<HTMLElement>('.tile-menu')!;
    // Measure the settled menu, not the first frame of its scale-in.
    menu.getAnimations().forEach((a) => a.finish());
    return menu;
  }

  const rows = (menu: HTMLElement) =>
    Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));

  it('gives every row a full 44 px touch target', () => {
    const menu = openAt(100, 100);
    expect(rows(menu).map((r) => r.offsetHeight)).toEqual([44, 44, 44]);
  });

  it('lives on <body>, so the tile it came from cannot clip or move it', () => {
    const menu = openAt(100, 100);
    expect(menu.parentElement).toBe(document.body);
    expect(getComputedStyle(menu).position).toBe('fixed');
  });

  it('opens below its trigger with its right edge on the trigger’s when there is room', () => {
    const menu = openAt(300, 40);
    const r = menu.getBoundingClientRect();
    const t = host.trigger.nativeElement.getBoundingClientRect();
    expect(r.top).toBe(t.bottom + 4);
    expect(r.right).toBe(t.right);
    expect(menu.style.transformOrigin).toBe('right top');
  });

  it('opens above its trigger, foot on the trigger, when the trigger is near the bottom', () => {
    const menu = openAt(300, innerHeight - 60);
    const r = menu.getBoundingClientRect();
    const t = host.trigger.nativeElement.getBoundingClientRect();
    expect(r.bottom).toBe(t.top - 4);
    expect(menu.style.transformOrigin).toBe('right bottom');
  });

  it('keeps its left edge inside the safe area when the trigger is at the left edge', () => {
    const menu = openAt(0, 40);
    expect(menu.getBoundingClientRect().left).toBe(safeAreaBox(document).left + 8);
  });

  it('names itself and its rows, and puts a divider only above the danger row', () => {
    const menu = openAt(100, 100);
    expect(menu.getAttribute('role')).toBe('menu');
    expect(menu.id).toBe('m-1');
    expect(menu.getAttribute('aria-label')).toBe('Options for Elves');
    expect(rows(menu).map((r) => r.textContent!.trim())).toEqual([
      'Rename',
      'Set Cover Image',
      'Delete',
    ]);
    expect(rows(menu).map((r) => r.classList.contains('menu-item-danger'))).toEqual([
      false,
      false,
      true,
    ]);
    const divider = menu.querySelectorAll('[role="separator"]');
    expect(divider.length).toBe(1);
    expect(divider[0].nextElementSibling).toBe(rows(menu)[2]);
  });

  it('draws no divider when the first row is the danger row', () => {
    host.items = [ITEMS[2], ITEMS[0]];
    const menu = openAt(100, 100);
    expect(menu.querySelectorAll('[role="separator"]').length).toBe(0);
  });

  it('hands focus back to the trigger before it reports the pick', () => {
    const menu = openAt(100, 100);
    rows(menu)[1].click();
    expect(host.picked).toEqual(['cover']);
    expect(host.focusAtPick).toEqual([host.trigger.nativeElement]);
    expect(host.closed).toBe(0);
  });

  it('Escape closes it onto the trigger', () => {
    const menu = openAt(100, 100);
    rows(menu)[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(host.closed).toBe(1);
    expect(document.activeElement).toBe(host.trigger.nativeElement);
  });

  it('closes on a press outside it, but not on its own rows or its trigger', () => {
    const menu = openAt(100, 100);
    const press = (target: Element) =>
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    press(rows(menu)[0]);
    press(host.trigger.nativeElement);
    expect(host.closed).toBe(0);
    press(document.body);
    expect(host.closed).toBe(1);
  });

  it('closes when the list scrolls under it, but not when it scrolls itself', () => {
    const menu = openAt(100, 100);
    menu.dispatchEvent(new Event('scroll'));
    expect(host.closed).toBe(0);
    const list = document.createElement('div');
    document.body.appendChild(list);
    list.dispatchEvent(new Event('scroll'));
    list.remove();
    expect(host.closed).toBe(1);
  });

  it('stops listening for scrolls once it is gone', () => {
    openAt(100, 100);
    host.open = false;
    fixture.detectChanges();
    document.dispatchEvent(new Event('scroll'));
    expect(host.closed).toBe(0);
  });

  it('follows its trigger when the window resizes', () => {
    const menu = openAt(300, 40);
    host.y = 140;
    fixture.detectChanges();
    window.dispatchEvent(new Event('resize'));
    const t = host.trigger.nativeElement.getBoundingClientRect();
    expect(t.top).toBeGreaterThan(130);
    expect(menu.getBoundingClientRect().top).toBe(t.bottom + 4);
  });
});
