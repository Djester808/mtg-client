import { TestBed, ComponentFixture } from '@angular/core/testing';
import { CollectionViewComponent } from './collection-view.component';

describe('Collection View controls', () => {
  let fixture: ComponentFixture<CollectionViewComponent>;
  const el = <T extends HTMLElement = HTMLElement>(s: string): T =>
    fixture.nativeElement.querySelector(s);
  const update = (changes: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(changes)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  const trigger = () => el('.view-trigger');
  const panel = () => el('.view-panel');
  const click = (s: string) => {
    el(s).click();
    fixture.detectChanges();
  };
  const summary = () => trigger().textContent!.trim();
  beforeEach(() => {
    fixture = TestBed.createComponent(CollectionViewComponent);
    update({
      layout: 'visual',
      group: 'none',
      sort: 'name',
      direction: 'asc',
      density: 'half',
      text: false,
      zoom: 1,
      merged: false,
    });
  });

  it('keeps every binder sort reachable and the last choice when grouping changes', () => {
    const sort = el<HTMLSelectElement>('select');
    const direction = el<HTMLButtonElement>('.direction');
    expect(Array.from(sort.options).map((o) => o.text)).toEqual([
      'Name',
      'CMC',
      'Set',
      'Rarity',
      'Price',
      'Quantity',
      'Added',
    ]);
    expect(summary()).toBe('Grid · Name ↑');
    update({ layout: 'list', sort: 'added', direction: 'desc' });
    expect(summary()).toBe('List · Added ↓');
    // A narrow bar hides this word and keeps the layout icon (MtgEngine#406).
    expect(el('.view-trigger .layout-word').textContent).toBe('List · ');
    expect(trigger().getAttribute('aria-label')).toBe('View: List · Added ↓');
    // A saved location grouping is still named while the picker does not offer it.
    update({ group: 'location' });
    expect(summary()).toBe('List · by Location');
    update({ group: 'none' });
    expect(sort.value).toBe('added');
    expect(el('.direction i').classList.contains('down')).toBeTrue();
    const labels = [
      'CMC',
      'Type',
      'Creature / Non-Creature',
      'Name',
      'Subtype',
      'Color',
      'Color Identity',
      'Rarity',
      'Artist',
      'Set',
      'Price',
      'Month added',
    ];
    click('.view-trigger');
    click('.asm-btn');
    const choices = Array.from(
      fixture.nativeElement.querySelectorAll('[role=option]') as NodeListOf<HTMLElement>,
    );
    expect(choices.map((c) => c.textContent!.trim())).toEqual(['No grouping', ...labels]);
    choices[7].click();
    update({ group: 'color-identity' });
    expect(summary()).toBe('List · by Color Identity');
    expect(sort.disabled).toBeTrue();
    expect(direction.disabled).toBeTrue();
    expect(direction.getAttribute('aria-disabled')).toBe('true');
    update({ group: 'none' });
    expect(sort.disabled).toBeFalse();
    expect(direction.disabled).toBeFalse();
    expect(summary()).toBe('List · Added ↓');
  });

  it('keeps all visual density choices distinct from list and text', () => {
    const show = () => el('[aria-label="Show"]');
    const index = () => show().style.getPropertyValue('--seg-index');
    expect(index()).toBe('1');
    update({ density: 'full' });
    expect(index()).toBe('0');
    update({ density: 'name' });
    expect(index()).toBe('2');
    update({ text: true });
    expect(index()).toBe('3');
    update({ layout: 'list' });
    expect(index()).toBe('1');
    expect(show().querySelectorAll('button').length).toBe(2);
    update({ text: false });
    expect(index()).toBe('0');
  });

  it('anchors to its trigger, toggles closed, and redirects focus only for dismissal', () => {
    const rect = trigger().getBoundingClientRect();
    const first = el<HTMLButtonElement>('[aria-label="Layout"] button');
    const focusFirst = spyOn(first, 'focus').and.callThrough();
    const focusTrigger = spyOn(trigger(), 'focus').and.callThrough();
    click('.view-trigger');
    expect(focusFirst).toHaveBeenCalledWith({ preventScroll: true });
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(panel().matches(':popover-open')).toBeTrue();
    expect(panel().style.getPropertyValue('--anchor')).toBe(window.innerWidth - rect.right + 'px');
    expect(panel().style.getPropertyValue('--start')).toBe(rect.bottom + 8 + 'px');
    expect(document.activeElement!.textContent?.trim()).toBe('List');
    click('.view-trigger');
    expect(panel().matches(':popover-open')).toBeFalse();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(focusTrigger).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(trigger());
    const next = document.createElement('button');
    document.body.append(next);
    try {
      click('.view-trigger');
      focusTrigger.calls.reset();
      next.focus();
      expect(document.activeElement).toBe(next);
      expect(panel().matches(':popover-open')).toBeFalse();
      expect(focusTrigger).not.toHaveBeenCalled();
      click('.view-trigger');
      next.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      expect(document.activeElement).toBe(trigger());
      expect(panel().matches(':popover-open')).toBeFalse();
      focusTrigger.calls.reset();
      next.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      expect(focusTrigger).not.toHaveBeenCalled();
    } finally {
      next.remove();
    }
  });

  it('lets the group menu take Escape before View, and ignores consumed events', () => {
    const escape = (consumed = false) => {
      const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      if (consumed) e.preventDefault();
      document.dispatchEvent(e);
      fixture.detectChanges();
      return e;
    };
    expect(escape().defaultPrevented).toBeFalse();
    click('.view-trigger');
    click('.asm-btn');
    escape();
    expect(el('[role=listbox]')).toBeNull();
    expect(panel().matches(':popover-open')).toBeTrue();
    escape(true);
    expect(panel().matches(':popover-open')).toBeTrue();
    expect(escape().defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(trigger());
  });
});
