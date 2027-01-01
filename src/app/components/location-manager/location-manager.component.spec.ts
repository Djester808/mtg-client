import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Store, provideStore } from '@ngrx/store';
import { AuthActions } from '../../store/auth/auth.actions';
import { authReducer } from '../../store/auth/auth.reducer';
import { StorageLocation, StorageLocationsService } from '../../services/storage-locations.service';
import { LocationManagerComponent, deleteMessage } from './location-manager.component';

// The real StorageLocationsService and store; only HTTP is faked (MtgEngine#440).
describe('LocationManagerComponent', () => {
  let fixture: ComponentFixture<LocationManagerComponent>;
  let http: HttpTestingController;
  let closed: number;
  let removed: string[];
  const endpoint = '/api/storage-locations';
  const q = <T extends Element = HTMLElement>(selector: string) =>
    document.querySelector<T & Element>(selector) as T | null;
  const names = () =>
    Array.from(document.querySelectorAll('.lm-name')).map((n) => n.textContent?.trim());
  const press = (label: string) => {
    q<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
    fixture.detectChanges();
  };
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  function open(list: StorageLocation[]) {
    fixture = TestBed.createComponent(LocationManagerComponent);
    closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    fixture.detectChanges();
    http.expectOne(endpoint).flush(list);
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [LocationManagerComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideStore({ auth: authReducer }),
      ],
    });
    TestBed.inject(Store).dispatch(AuthActions.loginSuccess({ token: 'jwt', username: 'Nissa' }));
    http = TestBed.inject(HttpTestingController);
    removed = [];
    TestBed.inject(StorageLocationsService).removed.subscribe((id) => removed.push(id));
  });
  afterEach(() => {
    fixture.destroy();
    http.verify();
  });

  it('renames a location inline and keeps the list in name order', async () => {
    open([
      { id: 'a', name: 'Binder' },
      { id: 'b', name: 'Bxo 3' },
    ]);
    press('Rename Bxo 3');
    const field = q<HTMLInputElement>('.lm-rename input')!;
    field.value = 'Attic box';
    q<HTMLFormElement>('.lm-rename')!.dispatchEvent(new Event('submit'));
    const put = http.expectOne({ method: 'PUT', url: `${endpoint}/b` });
    expect(put.request.body).toEqual({ name: 'Attic box' });
    put.flush({ id: 'b', name: 'Attic box' });
    await settle();

    expect(names()).toEqual(['Attic box', 'Binder']);
    expect(q('.lm-status')?.textContent?.trim()).toBe('Renamed to Attic box.');
    expect(q('.lm-rename')).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Rename Attic box');
  });

  it('shows the server’s reason under the field when the new name is taken', () => {
    open([
      { id: 'a', name: 'Binder' },
      { id: 'b', name: 'Box 3' },
    ]);
    press('Rename Box 3');
    q<HTMLInputElement>('.lm-rename input')!.value = 'binder';
    q<HTMLFormElement>('.lm-rename')!.dispatchEvent(new Event('submit'));
    http
      .expectOne({ method: 'PUT', url: `${endpoint}/b` })
      .flush(
        { detail: 'Another location already has that name.' },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();

    const field = q<HTMLInputElement>('.lm-rename input')!;
    expect(q('#lm-problem')?.textContent?.trim()).toBe('Another location already has that name.');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBe('lm-problem');
    expect(names()).toEqual(['Binder']);
  });

  it('sends nothing for a blank or unchanged name', () => {
    open([{ id: 'b', name: 'Box 3' }]);
    press('Rename Box 3');
    q<HTMLInputElement>('.lm-rename input')!.value = '   ';
    q<HTMLFormElement>('.lm-rename')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(q('#lm-problem')?.textContent?.trim()).toBe('Enter a location name.');

    q<HTMLInputElement>('.lm-rename input')!.value = ' Box 3 ';
    q<HTMLFormElement>('.lm-rename')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(q('.lm-rename')).toBeNull();
    http.expectNone({ method: 'PUT' });
  });

  it('drops what was wrong with a new name when the name changes', () => {
    open([{ id: 'b', name: 'Box 3' }]);
    press('Rename Box 3');
    const field = () => q<HTMLInputElement>('.lm-rename input')!;
    field().value = '   ';
    q<HTMLFormElement>('.lm-rename')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(q('#lm-problem i.bi-exclamation-circle')).not.toBeNull();

    field().value = 'Box 4';
    field().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(q('#lm-problem')).toBeNull();
    expect(field().getAttribute('aria-invalid')).toBeNull();
    expect(field().value).toBe('Box 4');
  });

  it('says how many cards lose the location, then deletes it and tells the page', async () => {
    open([
      { id: 'a', name: 'Binder' },
      { id: 'b', name: 'Box 3' },
    ]);
    press('Delete Box 3');
    http.expectOne(`${endpoint}/b/usage`).flush({ cards: 12 });
    fixture.detectChanges();

    expect(q('.confirm-subject')?.textContent?.trim()).toBe('Box 3');
    expect(q('.confirm-lead')?.textContent?.trim()).toBe(
      '12 cards will have no location. This can’t be undone.',
    );
    http.expectNone({ method: 'DELETE' });

    q<HTMLButtonElement>('.confirm-ok')!.click();
    http
      .expectOne({ method: 'DELETE', url: `${endpoint}/b` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    expect(names()).toEqual(['Binder']);
    expect(removed).toEqual(['b']);
    expect(q('.confirm-lead')).toBeNull();
    expect(q('.lm-status')?.textContent?.trim()).toBe('Deleted Box 3.');
    expect(document.activeElement).toBe(q('.lm-find input'));
  });

  it('keeps the location when the delete is cancelled', () => {
    open([{ id: 'b', name: 'Box 3' }]);
    press('Delete Box 3');
    http.expectOne(`${endpoint}/b/usage`).flush({ cards: 0 });
    fixture.detectChanges();
    q<HTMLButtonElement>('.confirm-cancel')!.click();
    fixture.detectChanges();

    expect(q('[role=alertdialog]')).toBeNull();
    expect(names()).toEqual(['Box 3']);
    expect(removed).toEqual([]);
    http.expectNone({ method: 'DELETE' });
  });

  it('announces a failed count and asks nothing', () => {
    open([{ id: 'b', name: 'Box 3' }]);
    press('Delete Box 3');
    http
      .expectOne(`${endpoint}/b/usage`)
      .flush({ detail: 'Location not found' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(q('.lm-overlay [role=alert]')?.textContent?.trim()).toBe('Location not found');
    expect(q('.confirm-lead')).toBeNull();
    expect(q<HTMLButtonElement>('button[aria-label="Delete Box 3"]')!.disabled).toBeFalse();
  });

  it('counts the list against the cap and says how to make room at it', () => {
    open(Array.from({ length: 200 }, (_, i) => ({ id: 'l' + i, name: 'Box ' + i })));
    expect(q('.lm-lead')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '200 of 200 locations. Delete one to make room for a new location.',
    );

    press('Delete Box 0');
    http.expectOne(`${endpoint}/l0/usage`).flush({ cards: 1 });
    fixture.detectChanges();
    q<HTMLButtonElement>('.confirm-ok')!.click();
    http.expectOne({ method: 'DELETE', url: `${endpoint}/l0` }).flush(null);
    fixture.detectChanges();
    expect(q('.lm-lead')?.textContent?.trim()).toBe('199 of 200 locations.');
  });

  it('finds a location by part of its name, in any case', () => {
    open([
      { id: 'a', name: 'Binder' },
      { id: 'b', name: 'Red box' },
      { id: 'c', name: 'Blue BOX' },
    ]);
    const find = q<HTMLInputElement>('.lm-find input')!;
    find.value = 'box';
    find.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(names()).toEqual(['Red box', 'Blue BOX']);

    find.value = 'shelf';
    find.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(names()).toEqual([]);
    expect(document.body.textContent).toContain('No location matches “shelf”.');
  });

  it('leaves a rename on Escape before it closes the sheet', () => {
    open([{ id: 'b', name: 'Box 3' }]);
    press('Rename Box 3');
    const escape = () =>
      q('.lm-overlay section')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    escape();
    fixture.detectChanges();
    expect(q('.lm-rename')).toBeNull();
    expect(closed).toBe(0);

    escape();
    expect(closed).toBe(1);
  });
});

// The paths a person reaches by clicking twice, losing the connection or signing out mid-task.
describe('LocationManagerComponent — busy, failure and session', () => {
  let fixture: ComponentFixture<LocationManagerComponent>;
  let http: HttpTestingController;
  let closed: number;
  const endpoint = '/api/storage-locations';
  const q = <T extends Element = HTMLElement>(selector: string) =>
    document.querySelector<T & Element>(selector) as T | null;
  const button = (label: string) => q<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const press = (label: string) => {
    button(label).click();
    fixture.detectChanges();
  };
  const submit = (name: string) => {
    q<HTMLInputElement>('.lm-rename input')!.value = name;
    q<HTMLFormElement>('.lm-rename')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  };
  const serverError = { status: 500, statusText: 'Server Error' };
  const box = { id: 'b', name: 'Box 3' };

  function create() {
    fixture = TestBed.createComponent(LocationManagerComponent);
    closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    fixture.detectChanges();
  }
  function open(list: StorageLocation[] = [box]) {
    create();
    http.expectOne(endpoint).flush(list);
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [LocationManagerComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideStore({ auth: authReducer }),
      ],
    });
    TestBed.inject(Store).dispatch(AuthActions.loginSuccess({ token: 'jwt', username: 'Nissa' }));
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    fixture.destroy();
    http.verify();
  });

  it('draws no rows, status or alert while the list loads', () => {
    create();
    expect(document.querySelectorAll('.lm-rows li').length).toBe(0);
    expect(q('.lm-status')?.textContent?.trim()).toBe('');
    expect(q('.lm-overlay p[role=alert]')).toBeNull();
    http.expectOne(endpoint).flush([box]);
  });

  it('opens a rename with its field focused and no message under it', async () => {
    open();
    press('Rename Box 3');
    await fixture.whenStable();
    expect(document.activeElement).toBe(q('.lm-rename input'));
    expect(q('#lm-problem')).toBeNull();
  });

  it('sends one rename however often Save is pressed, and clears the old message on retry', () => {
    open([{ id: 'a', name: 'Binder' }, box]);
    press('Rename Box 3');
    submit('binder');
    http
      .expectOne({ method: 'PUT', url: `${endpoint}/b` })
      .flush(
        { detail: 'Another location already has that name.' },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();
    expect(q<HTMLButtonElement>('.lm-save')!.disabled).toBeFalse();

    submit('Attic');
    expect(q('#lm-problem')).toBeNull();
    submit('Attic');
    http.expectOne({ method: 'PUT', url: `${endpoint}/b` }).flush(null, serverError);
    fixture.detectChanges();
    expect(q('#lm-problem')?.textContent?.trim()).toBe('The location could not be renamed.');
  });

  it('counts once for a double press, and clears the last status and failure', () => {
    open();
    press('Rename Box 3');
    submit('Box 4');
    http.expectOne({ method: 'PUT', url: `${endpoint}/b` }).flush({ id: 'b', name: 'Box 4' });
    fixture.detectChanges();
    expect(q('.lm-status')?.textContent?.trim()).toBe('Renamed to Box 4.');

    press('Delete Box 4');
    expect(q('.lm-status')?.textContent?.trim()).toBe('');
    press('Delete Box 4');
    http.expectOne(`${endpoint}/b/usage`).flush(null, serverError);
    fixture.detectChanges();
    expect(q('.lm-overlay [role=alert]')?.textContent?.trim()).toBe(
      'The location could not be checked.',
    );

    press('Delete Box 4');
    expect(q('.lm-overlay p[role=alert]')).toBeNull();
    http.expectOne(`${endpoint}/b/usage`).flush({ cards: 2 });
    fixture.detectChanges();
    q<HTMLButtonElement>('.confirm-cancel')!.click();
    fixture.detectChanges();
    expect(button('Delete Box 4').disabled).toBeFalse();
  });

  it('asks for one count when a second delete arrives before the first count', () => {
    open([{ id: 'a', name: 'Binder' }, box]);
    fixture.componentInstance.askDelete(box);
    fixture.componentInstance.askDelete({ id: 'a', name: 'Binder' });
    http.expectOne(`${endpoint}/b/usage`).flush({ cards: 1 });
    fixture.detectChanges();
    expect(q('.confirm-modal')?.textContent).toContain('Box 3');
  });

  it('holds every row while a delete is on its way, and says when it fails', () => {
    open([{ id: 'a', name: 'Binder' }, box]);
    press('Delete Box 3');
    http.expectOne(`${endpoint}/b/usage`).flush({ cards: 1 });
    fixture.detectChanges();
    q<HTMLButtonElement>('.confirm-ok')!.click();
    fixture.detectChanges();
    expect(button('Delete Binder').disabled).toBeTrue();

    http.expectOne({ method: 'DELETE', url: `${endpoint}/b` }).flush(null, serverError);
    fixture.detectChanges();
    expect(q('.lm-overlay [role=alert]')?.textContent?.trim()).toBe(
      'The location could not be deleted.',
    );
    expect(button('Delete Binder').disabled).toBeFalse();
  });

  it('frees the rows once a delete lands', () => {
    open([{ id: 'a', name: 'Binder' }, box]);
    press('Delete Box 3');
    http.expectOne(`${endpoint}/b/usage`).flush({ cards: 1 });
    fixture.detectChanges();
    q<HTMLButtonElement>('.confirm-ok')!.click();
    http.expectOne({ method: 'DELETE', url: `${endpoint}/b` }).flush(null);
    fixture.detectChanges();
    expect(button('Delete Binder').disabled).toBeFalse();
  });

  it('leaves Escape to the delete confirm while it is open', () => {
    open();
    press('Delete Box 3');
    http.expectOne(`${endpoint}/b/usage`).flush({ cards: 0 });
    fixture.detectChanges();
    q('.lm-overlay section')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closed).toBe(0);
  });

  it('finds with the spaces around the words ignored', () => {
    open([{ id: 'a', name: 'Binder' }, box]);
    const find = q<HTMLInputElement>('.lm-find input')!;
    find.value = '  box ';
    find.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(
      Array.from(document.querySelectorAll('.lm-name')).map((n) => n.textContent?.trim()),
    ).toEqual(['Box 3']);
  });

  it('closes when the account signs out', () => {
    open();
    TestBed.inject(Store).dispatch(AuthActions.logout());
    expect(closed).toBe(1);
  });
});

describe('deleteMessage', () => {
  it('names the cards that lose the location, in the singular for one', () => {
    expect(deleteMessage(0)).toBe('No cards are in this location. This can’t be undone.');
    expect(deleteMessage(1)).toBe('1 card will have no location. This can’t be undone.');
    expect(deleteMessage(2)).toBe('2 cards will have no location. This can’t be undone.');
  });
});
