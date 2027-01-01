import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { CollectionPickerDialogComponent } from './collection-picker-dialog.component';
import { CollectionDto } from '../../models/card.models';
import { checkedAt, pressKey, radioGroup, radios, radioStates } from '../../testing/radio-group';

function col(id: string, name = id, cardCount = 0): CollectionDto {
  return {
    id,
    name,
    description: null,
    coverUri: null,
    cardCount,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

describe('CollectionPickerDialogComponent', () => {
  let component: CollectionPickerDialogComponent;
  let fixture: ComponentFixture<CollectionPickerDialogComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CollectionPickerDialogComponent],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(CollectionPickerDialogComponent);
    component = fixture.componentInstance;
    component.targets = [col('a', 'Alpha'), col('b', 'Beta')];
  });

  it('lists every bulk destination, names the choice and forgets hidden or removed targets', () => {
    const render = (n: number) => {
      fixture.componentRef.setInput('bulk', true);
      fixture.componentRef.setInput('confirmLabel', 'Move');
      fixture.componentRef.setInput(
        'targets',
        Array.from({ length: n }, (_, i) => col(String(i), 'Binder ' + i, i)),
      );
      fixture.detectChanges();
    };
    render(8);
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.picker-search')).toBeNull();
    const submit = el.querySelector<HTMLButtonElement>('.picker-confirm')!;
    expect(submit.disabled).toBeTrue();
    render(9);
    expect(el.querySelector('.picker-search')).toBeTruthy();
    const radios = el.querySelectorAll<HTMLInputElement>('input[type=radio]');
    expect(radios.length).toBe(9);
    radios[8]?.click();
    fixture.detectChanges();
    expect(submit.disabled).toBeFalse();
    expect(submit.textContent?.trim()).toBe('Move to Binder 8');
    component.onSearch('Binder');
    expect(component.selectedId).toBe('8');
    component.onSearch('8');
    expect(component.selectedId).toBe('8');
    component.onSearch('7');
    fixture.detectChanges();
    expect(component.selectedId).toBeNull();
    expect(submit.disabled).toBeTrue();
    expect(submit.textContent?.trim()).toBe('Move');
    component.select('7');
    render(7);
    expect(component.selectedId).toBeNull();
    expect(component.search).toBe('');
    expect(el.querySelectorAll('input[type=radio]').length).toBe(7);
    const emit = spyOn(component.confirmed, 'emit');
    component.select('6');
    component.confirm();
    expect(emit).toHaveBeenCalledOnceWith({ targetId: '6', checked: false });
  });

  it('rejects invalid partial quantities and emits a valid partial move', () => {
    component.quantities = { quantity: 3, quantityFoil: 2 };
    component.normal = 4;
    component.foil = 0;
    component.select('b');
    const emit = spyOn(component.confirmed, 'emit');
    component.confirm();
    expect(emit).not.toHaveBeenCalled();
    component.normal = 1;
    component.foil = 1;
    component.confirm();
    expect(emit).toHaveBeenCalledWith({
      targetId: 'b',
      checked: false,
      quantity: 1,
      quantityFoil: 1,
      quantityEtched: 0,
    });
  });
  it('moves etched independently and rejects an oversized etched transfer', () => {
    component.quantities = { quantity: 0, quantityFoil: 0, quantityEtched: 3 };
    component.etched = 4;
    component.select('b');
    const emit = spyOn(component.confirmed, 'emit');
    component.confirm();
    expect(emit).not.toHaveBeenCalled();
    component.etched = 2;
    component.confirm();
    expect(emit).toHaveBeenCalledWith({
      targetId: 'b',
      checked: false,
      quantity: 0,
      quantityFoil: 0,
      quantityEtched: 2,
    });
  });
  /** Types into a count and presses Move, as a person does. */
  function moveWith(typed: string[]): HTMLInputElement[] {
    const el: HTMLElement = fixture.nativeElement;
    const inputs = Array.from(el.querySelectorAll<HTMLInputElement>('input[type=number]'));
    typed.forEach((value, i) => {
      inputs[i].value = value;
      inputs[i].dispatchEvent(new Event('input'));
    });
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.picker-confirm')!.click();
    fixture.detectChanges();
    tick();
    return inputs;
  }

  /** Inside fakeAsync: ngModel writes a field's value in a microtask. */
  function openCounts(quantity: number, quantityFoil: number, quantityEtched?: number): void {
    fixture.componentRef.setInput('quantities', { quantity, quantityFoil, quantityEtched });
    component.select('b');
    fixture.detectChanges();
    tick();
  }

  const refusals = () =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.picker-count-error'),
      (line) => line.textContent!.trim(),
    );

  it('asks for each held finish in order, with its own name, id and message', fakeAsync(() => {
    const el: HTMLElement = fixture.nativeElement;
    openCounts(3, 2, 1);
    const inputs = moveWith(['9', '9', '9']);
    const names = inputs.map((i) => i.getAttribute('aria-label'));
    expect(names).toEqual(['Regular, 3 available', 'Foil, 2 available', 'Etched, 1 available']);
    expect(inputs.map((i) => i.getAttribute('aria-describedby'))).toEqual(
      ['normal', 'foil', 'etched'].map((key) => component.titleId + '-' + key),
    );
    expect(refusals()).toEqual(['Enter 0 to 3.', 'Enter 0 to 2.', 'Enter 0 to 1.']);
    expect(document.activeElement).toBe(inputs[0]);
    expect(el.querySelectorAll('.picker-count').length).toBe(3);
  }));

  it('says just the one number where only one will do', fakeAsync(() => {
    openCounts(1, 0);
    moveWith(['5']);
    expect(refusals()).toEqual(['Enter 1.']);
  }));

  it('says what a wrong count needs, focuses it and sends nothing', fakeAsync(() => {
    const emit = spyOn(component.confirmed, 'emit');
    openCounts(5, 0);
    for (const typed of ['6', '0', '', '1.5', '-1']) {
      const [input] = moveWith([typed]);
      const line = (fixture.nativeElement as HTMLElement).querySelector('.picker-count-error')!;
      expect(input.getAttribute('aria-invalid')).withContext(typed).toBe('true');
      expect(refusals()).withContext(typed).toEqual(['Enter 1 to 5.']);
      expect(input.getAttribute('aria-describedby')).withContext(typed).toBe(line.id);
      expect(document.activeElement).withContext(typed).toBe(input);
    }
    expect(emit).not.toHaveBeenCalled();
    const [input] = moveWith(['2']);
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(refusals()).toEqual([]);
    expect(emit).toHaveBeenCalledTimes(1);
  }));

  it('marks only the wrong count of two, and asks for one copy when both are nought', fakeAsync(() => {
    const emit = spyOn(component.confirmed, 'emit');
    openCounts(5, 3);
    let [regular, foil] = moveWith(['1', '4']);
    expect([regular.getAttribute('aria-invalid'), foil.getAttribute('aria-invalid')]).toEqual([
      null,
      'true',
    ]);
    expect(refusals()).toEqual(['Enter 0 to 3.']);
    expect(document.activeElement).toBe(foil);
    [regular, foil] = moveWith(['0', '0']);
    expect(refusals()).toEqual(['Enter 1 to 5.']);
    expect(document.activeElement).toBe(regular);
    expect(emit).not.toHaveBeenCalled();
  }));

  it('sends every copy of one finish, and none of the other', fakeAsync(() => {
    const emit = spyOn(component.confirmed, 'emit');
    openCounts(5, 3);
    moveWith(['0', '3']);
    expect(refusals()).toEqual([]);
    expect(emit).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ quantity: 0, quantityFoil: 3 }),
    );
  }));

  it('sends no move for a card with no copies in any finish', fakeAsync(() => {
    const emit = spyOn(component.confirmed, 'emit');
    openCounts(0, 0);
    component.confirm();
    expect(emit).not.toHaveBeenCalled();
  }));

  it('asks for nothing before there are quantities', () => {
    expect(component.countRows).toEqual([]);
  });

  it('keeps its rows until the counts change, and each field with its finish', fakeAsync(() => {
    openCounts(5, 3);
    const rows = component.countRows;
    const foil = () => fixture.nativeElement.querySelector('[data-count=foil]') as HTMLInputElement;
    const field = foil();
    fixture.detectChanges();
    expect(component.countRows).toBe(rows);
    fixture.componentRef.setInput('quantities', { quantity: 0, quantityFoil: 2 });
    fixture.detectChanges();
    tick();
    expect(component.countRows).not.toBe(rows);
    expect(foil()).toBe(field);
    expect(field.value).toBe('2');
  }));

  it('shows a refusal asked for without a press, and drops it when a count changes', fakeAsync(() => {
    openCounts(5, 0);
    component.setAmount('normal', 6);
    component.confirm();
    fixture.detectChanges();
    expect(refusals()).toEqual(['Enter 1 to 5.']);
    moveWith([]);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-count=normal]');
    input.value = '2';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(refusals()).toEqual([]);
  }));

  it('can choose a new destination without an existing collection', () => {
    component.allowCreate = true;
    component.newName = 'New binder';
    component.selectedId = '__new__';
    const emit = spyOn(component.confirmed, 'emit');
    component.confirm();
    expect(emit).toHaveBeenCalledWith({
      targetId: '__new__',
      checked: false,
      newName: 'New binder',
    });
  });
  it('starts with nothing selected so confirm cannot fire by accident', () => {
    expect(component.selectedId).toBeNull();
    spyOn(component.confirmed, 'emit');
    component.confirm();
    expect(component.confirmed.emit).not.toHaveBeenCalled();
  });

  it('emits the chosen target and the checkbox state', () => {
    spyOn(component.confirmed, 'emit');
    component.select('b');
    component.checked = true;
    component.confirm();
    expect(component.confirmed.emit).toHaveBeenCalledWith({ targetId: 'b', checked: true });
  });

  it('defaults the checkbox to off — the destructive option is opt-in', () => {
    spyOn(component.confirmed, 'emit');
    component.select('a');
    component.confirm();
    expect(component.confirmed.emit).toHaveBeenCalledWith({ targetId: 'a', checked: false });
  });

  it('closes on Escape', () => {
    spyOn(component.closed, 'emit');
    component.onEscape();
    expect(component.closed.emit).toHaveBeenCalled();
  });

  it('renders one row per target and marks the selected one', () => {
    fixture.detectChanges();
    const rows = fixture.nativeElement.querySelectorAll('.picker-target');
    expect(rows.length).toBe(2);

    component.select('a');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.picker-target.is-selected').length).toBe(1);
  });

  it('offers the destinations as one radio group, the arrows choosing', () => {
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    document.body.appendChild(host);
    const group = radioGroup(host, component.heading);
    expect(radioStates(group)).toEqual([
      { checked: 'false', tabStop: true },
      { checked: 'false', tabStop: false },
    ]);

    radios(group)[0].focus();
    pressKey('ArrowDown');
    fixture.detectChanges();

    expect(radioStates(group)).toEqual(checkedAt(1, 2));
    expect(component.selectedId).toBe(component.targets[1].id);
    host.remove();
  });

  it('shows the empty text instead of an unusable list when there is nowhere to go', () => {
    component.targets = [];
    component.emptyText = 'Nowhere to move it.';
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.picker-empty').textContent).toContain(
      'Nowhere to move it.',
    );
    expect(fixture.nativeElement.querySelector('.picker-target')).toBeNull();
  });

  // ---- search & cap ------------------------------------------

  const many = (n: number): CollectionDto[] =>
    Array.from({ length: n }, (_, i) => col(`id-${i}`, `Binder ${i}`));

  it('keeps a merge selection and its action label when narrowing the regular picker', () => {
    component.confirmLabel = 'Merge';
    component.targets = many(7);
    expect(component.showSearch).toBeTrue();
    component.select('id-0');
    component.onSearch('Binder 3');
    expect(component.selectedId).toBe('id-0');
    expect(component.actionLabel).toBe('Merge');
    component.targets = many(6);
    expect(component.showSearch).toBeFalse();
  });
  it('preserves the search and refreshes the chosen bulk destination when a long list changes', () => {
    fixture.componentRef.setInput('bulk', true);
    fixture.componentRef.setInput('targets', many(9));
    fixture.detectChanges();
    component.select('id-3');
    component.onSearch('Binder 3');
    const rows = many(10);
    rows[3].name = 'Binder 3 (new)';
    fixture.componentRef.setInput('targets', rows);
    fixture.detectChanges();
    expect(component.actionLabel).toBe('Move to Binder 3 (new)');
    expect(component.search).toBe('Binder 3');
    expect(component.visibleTargets).toEqual([rows[3]]);
  });
  it('hides the search box for a short list and shows it for a long one', () => {
    component.targets = many(4);
    expect(component.showSearch).toBeFalse();
    component.targets = many(12);
    expect(component.showSearch).toBeTrue();
  });

  it('caps the rendered rows and reports how many are hidden', () => {
    component.targets = many(20);
    expect(component.visibleTargets.length).toBe(8);
    expect(component.hiddenCount).toBe(12);
  });

  it('filters by name, case-insensitively', () => {
    component.targets = [col('a', 'Modern Staples'), col('b', 'Commander Cube'), col('c', 'Bulk')];
    component.onSearch('comm');
    expect(component.visibleTargets.map((t) => t.id)).toEqual(['b']);
    expect(component.hiddenCount).toBe(0);
  });

  it('reports no matches rather than an empty list with no explanation', () => {
    component.targets = many(10);
    component.onSearch('nothing matches this');
    expect(component.visibleTargets).toEqual([]);
    expect(component.noMatches).toBeTrue();
  });

  it('does not claim "no matches" when there were never any targets', () => {
    component.targets = [];
    expect(component.noMatches).toBeFalse();
  });

  it('memoizes the filtered list on targets identity and search text', () => {
    component.targets = many(10);
    const first = component.visibleTargets;
    expect(component.visibleTargets).toEqual(first);
    component.onSearch('Binder 1');
    expect(component.visibleTargets.length).toBeLessThan(10);
  });

  // MtgEngine#82: a modal dialog named by its visible title, with focus taken in and handed back.
  it('is a modal dialog named by its title', () => {
    fixture.componentRef.setInput('heading', 'Move 3 cards');
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('[role=dialog]') as HTMLElement;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.hasAttribute('aria-label')).toBeFalse();
    const title = document.getElementById(dialog.getAttribute('aria-labelledby')!);
    expect(title?.tagName).toBe('H2');
    expect(title?.id).toMatch(/^picker-title-\d+$/);
    expect(title?.textContent?.trim()).toBe('Move 3 cards');
    expect(dialog.contains(title)).toBeTrue();
  });

  it('takes focus to the first destination, not Close, and returns it to the opener', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    fixture.detectChanges();
    const first = fixture.nativeElement.querySelector('.picker-target') as HTMLElement;
    expect(document.activeElement).toBe(first);
    fixture.destroy();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('starts in the search box when the list is long enough to search', () => {
    fixture.componentRef.setInput('targets', many(9));
    fixture.detectChanges();
    expect(document.activeElement).toBe(
      fixture.nativeElement.querySelector('.picker-search input'),
    );
  });

  it('wraps a long destination name instead of cutting it off, in every mode', () => {
    const name = 'Long destination binder named so that it runs past every reasonable width';
    for (const bulk of [false, true]) {
      fixture.componentRef.setInput('bulk', bulk);
      fixture.componentRef.setInput('targets', [col('a', name)]);
      fixture.detectChanges();
      const label = fixture.nativeElement.querySelector('.picker-target-name') as HTMLElement;
      expect(label.textContent?.trim()).toBe(name);
      expect(getComputedStyle(label).whiteSpace)
        .withContext('bulk ' + bulk)
        .toBe('normal');
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    }
    (fixture.nativeElement.querySelector('input[type=radio]') as HTMLInputElement).click();
    fixture.detectChanges();
    const confirm = fixture.nativeElement.querySelector('.picker-confirm') as HTMLElement;
    expect(confirm.title).toBe('Move to ' + name);
  });

  it('hides the checkbox unless a label is supplied', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.picker-check')).toBeNull();

    // setInput, not a field write: the component is OnPush, so a bare assignment after
    // the first render leaves the view clean and nothing re-renders.
    fixture.componentRef.setInput('checkboxLabel', 'Delete afterwards');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.picker-check')).not.toBeNull();
  });
});
