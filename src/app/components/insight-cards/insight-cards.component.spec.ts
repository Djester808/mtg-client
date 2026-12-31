import { Component } from '@angular/core';
import { InsightCardsComponent, InsightCard } from './insight-cards.component';
import { TestBed } from '@angular/core/testing';

@Component({
  standalone: true,
  imports: [InsightCardsComponent],
  template: `
    <app-insight-cards
      [cards]="cards"
      [saved]="saved"
      [chosen]="chosen"
      (markChosen)="pick($event)"
      (viewChanged)="save($event)"
      (cardOpened)="open($event)"
    />
  `,
})
class HostComponent {
  readonly cards: InsightCard[] = [
    {
      key: 'roles',
      title: 'Roles',
      heading: 'Plan',
      views: ['icons', 'bars'],
      sections: [
        {
          title: 'Roles',
          points: [
            { label: 'Creature', value: 3 },
            { label: 'Other', value: 1 },
          ],
        },
      ],
    },
    {
      key: 'leaders',
      title: 'Leaders',
      heading: 'Plan',
      views: ['table'],
      sections: [
        {
          title: 'Leaders',
          money: true,
          points: [{ label: 'Alpha', value: 1, oracleId: 'alpha' }],
        },
      ],
    },
  ];
  saved: Record<string, string> = { roles: 'table' };
  chosen = (_section: unknown, point: { label: string }) =>
    point.label === 'Creature' ? false : undefined;
  pick = jasmine.createSpy();
  open = jasmine.createSpy();
  save = jasmine.createSpy();
}

describe('Insight cards in a custom host', () => {
  it('uses the first offered view for a stale choice and emits only offered changes', () => {
    const f = TestBed.createComponent(HostComponent);
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('h2')?.textContent).toBe('Plan');
    expect(el.querySelectorAll('app-view-menu').length).toBe(1);
    const trigger = el.querySelector<HTMLButtonElement>('[data-section=roles] button');
    expect(trigger?.ariaLabel).toBe('Roles view, Icons');
    expect(el.querySelectorAll('.type-tile').length).toBe(2);
    expect(el.querySelector('[data-section=leaders] table tbody')?.textContent).toContain('Alpha');
    if (!trigger) return;
    trigger.click();
    f.detectChanges();
    const items = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]'));
    expect(items.map((item) => item.textContent?.trim())).toEqual(['Icons', 'Bars']);
    items[1].click();
    f.detectChanges();
    expect(f.componentInstance.save).toHaveBeenCalledOnceWith({
      key: 'roles',
      view: 'bars',
      article: trigger.closest('article'),
    });
    expect(document.activeElement).toBe(trigger);
    f.componentInstance.saved = { roles: 'bars' };
    f.detectChanges();
    expect(el.querySelectorAll('.sc-bar-row').length).toBe(2);
    expect(trigger.ariaLabel).toBe('Roles view, Bars');
  });
  it('chooses a mark, leaves a plain mark alone and opens an identified card', () => {
    const f = TestBed.createComponent(HostComponent);
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    const [mark, other] = Array.from(el.querySelectorAll<HTMLElement>('.type-tile'));
    expect(mark?.getAttribute('aria-pressed')).toBe('false');
    expect(other?.getAttribute('role')).toBe('img');
    other?.click();
    expect(f.componentInstance.pick).not.toHaveBeenCalled();
    mark?.click();
    expect(document.activeElement).toBe(mark);
    expect(f.componentInstance.pick).toHaveBeenCalledOnceWith({
      section: jasmine.objectContaining({ title: 'Roles' }),
      point: jasmine.objectContaining({ label: 'Creature', value: 3 }),
    });
    const card = el.querySelector<HTMLElement>('tbody [tabindex]');
    card?.click();
    expect(document.activeElement).toBe(card);
    expect(f.componentInstance.open).toHaveBeenCalledOnceWith({
      point: jasmine.objectContaining({ oracleId: 'alpha' }),
      button: card,
      title: 'Leaders',
    });
  });
});
