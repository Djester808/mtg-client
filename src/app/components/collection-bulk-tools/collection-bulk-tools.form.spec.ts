import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionBulkToolsComponent } from './collection-bulk-tools.component';
import { CollectionUndoService } from '../../services/collection-undo.service';

// MtgEngine#343: the Tag field exists only for "Add tag" / "Remove tag". Fields the chosen
// action does not show must never keep the submit button disabled.
describe('CollectionBulkToolsComponent form', () => {
  let fixture: ComponentFixture<CollectionBulkToolsComponent>;
  let http: HttpTestingController;

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function submit(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('form button[type=submit]') as HTMLButtonElement;
  }

  function removeButton(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('.bulk-remove') as HTMLButtonElement;
  }

  async function choose(action: string) {
    fixture.nativeElement.querySelector('#bulk-' + action).click();
    await settle();
  }

  async function typeTag(value: string) {
    const input = fixture.nativeElement.querySelector('input[name="tag"]') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [CollectionBulkToolsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CollectionBulkToolsComponent);
    fixture.componentRef.setInput('open', true);
    fixture.componentRef.setInput('collectionId', 'col');
    fixture.componentRef.setInput('selectedIds', new Set(['r1']));
    await settle();
    http
      .match((r) => r.url.endsWith('/filter-choices'))
      .forEach((r) => r.flush({ types: [], tags: ['Trade'] }));
  });
  afterEach(() => {
    http
      .match((r) => r.url.endsWith('/filter-choices'))
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush({ types: [], tags: [] }));
    http.verify();
    fixture.destroy();
  });

  it('releases a pending lookup when switching action, closing or leaving the page', async () => {
    const begin = async () => {
      await typeTag('Tr');
      return http.expectOne('/api/collections/col/filter-choices');
    };
    const switched = await begin();
    await choose('condition');
    expect(switched.cancelled).toBeTrue();
    await choose('tag');
    http.expectOne('/api/collections/col/filter-choices').flush({ tags: [], types: [] });
    const closed = await begin();
    fixture.componentRef.setInput('open', false);
    await settle();
    expect(closed.cancelled).toBeTrue();
    fixture.componentRef.setInput('open', true);
    await settle();
    const left = http.expectOne('/api/collections/col/filter-choices');
    fixture.destroy();
    expect(left.cancelled).toBeTrue();
  });

  it('offers no tag dropdown for untagged rows and clears errors on Cancel', async () => {
    fixture.componentRef.setInput('cards', [{ id: 'r1', finishData: { foil: {} } }]);
    await choose('untag');
    expect(fixture.nativeElement.querySelector('.bulk-field .asm-btn')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('The selected cards have no tags.');
    const page = fixture.componentInstance;
    page.error.set('Could not save');
    page.cancel();
    expect(page.error()).toBe('');
  });

  it('keeps an active tag draft and offers current binder matches as the user types', async () => {
    await typeTag('Tra');
    const lookup = http.expectOne('/api/collections/col/filter-choices');
    expect(lookup.request.body).toEqual({ tagPrefix: 'Tra' });
    lookup.flush({ tags: ['Trade'], types: [] });
    await choose('tag');
    fixture.nativeElement
      .querySelector('#bulk-tag')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    await settle();
    const input = fixture.nativeElement.querySelector('input[name=tag]');
    expect(input.value).toBe('Tra');
    expect(input.maxLength).toBe(64);
    const offered = fixture.nativeElement.querySelector('[role=option]');
    expect(offered.textContent.trim()).toBe('Trade');
    await choose('untag');
    expect(fixture.nativeElement.textContent).toContain('The selected cards have no tags.');
    expect(submit().disabled).toBeTrue();
  });

  it('visits all three tabs of a page with no locations, with one tab stop, wraparound, Home and End', async () => {
    const tabs = Array.from<HTMLButtonElement>(
      fixture.nativeElement.querySelectorAll('[role=tab]'),
    );
    expect(tabs.map((b) => b.textContent?.trim())).toEqual([
      'Add tag',
      'Remove tag',
      'Set condition',
    ]);
    let index = 0;
    // The keys go to the focused tab, as from a keyboard.
    tabs[0].focus();
    for (const [key, next] of [
      ['ArrowRight', 1],
      ['ArrowRight', 2],
      ['ArrowLeft', 1],
      ['End', 2],
      ['ArrowRight', 0],
      ['ArrowLeft', 2],
      ['Home', 0],
    ] as const) {
      // A real key bubbles: the tab list hears it (appTabKeys).
      const e = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true });
      tabs[index].dispatchEvent(e);
      await settle();
      expect(e.defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(tabs[next]);
      expect(tabs.filter((b) => b.tabIndex === 0)).toEqual([tabs[next]]);
      expect(tabs[next].getAttribute('aria-selected')).toBe('true');
      index = next;
    }
    const other = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
    tabs[index].dispatchEvent(other);
    expect(other.defaultPrevented).toBeFalse();
  });

  it('cancels without applying and reopens on a clean Add tag tab', async () => {
    const page = fixture.componentInstance;
    const closed = spyOn(page.closed, 'emit');
    const applied = spyOn(page.applied, 'emit');
    await choose('condition');
    page.condition = 'HP';
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    fixture.nativeElement.querySelector('.bulk-field .asm-btn').dispatchEvent(escape);
    expect(escape.defaultPrevented).toBeTrue();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(applied).not.toHaveBeenCalled();
    fixture.componentRef.setInput('open', false);
    await settle();
    fixture.componentRef.setInput('open', true);
    await settle();
    expect(page.action).toBe('tag');
    expect(page.condition).toBe('NM');
    expect(http.expectOne('/api/collections/col/filter-choices').request.body).toEqual({
      tagPrefix: '',
    });
  });

  it('keeps "Add tag" disabled until a tag is typed', async () => {
    expect(submit().disabled).toBeTrue();
    await typeTag('trade');
    expect(submit().disabled).toBeFalse();
  });

  it('keeps "Add tag" disabled for a tag made only of spaces', async () => {
    await typeTag('   ');
    expect(submit().disabled).toBeTrue();
  });

  it('offers just the selected rows’ distinct tags across finishes and requires a choice', async () => {
    fixture.componentRef.setInput('cards', [
      { id: 'r1', tags: ['Trade'], finishData: { foil: { tags: ['trade', 'Box A'] } } },
      { id: 'r2', tags: ['Hidden'] },
    ]);
    await choose('untag');
    expect(submit().disabled).toBeTrue();
    fixture.nativeElement.querySelector('.bulk-field .asm-btn').click();
    await settle();
    const options = Array.from(document.querySelectorAll<HTMLElement>('.asm-menu [role=option]'));
    expect(options.map((o) => o.textContent?.trim())).toEqual(['Box A', 'Trade']);
    options[0].click();
    await settle();
    expect(submit().disabled).toBeFalse();
    submit().click();
    const req = http.expectOne('/api/collections/col/cards/bulk');
    expect(req.request.body).toEqual({
      cardIds: ['r1'],
      action: 'untag',
      tag: 'Box A',
      condition: null,
      locationId: null,
    });
  });

  it('enables Remove with an empty tag while Add tag still waits for one', async () => {
    expect(submit().disabled).toBeTrue();
    expect(removeButton().textContent).toContain('Remove 1 card');
    expect(removeButton().disabled).toBeFalse();
  });

  it('retries errors on the same selection and only clears after a successful response', async () => {
    const page = fixture.componentInstance;
    const closed = spyOn(page.closed, 'emit');
    const applied = spyOn(page.applied, 'emit');
    fixture.componentRef.setInput('selectedIds', new Set(['r1', 'r2']));
    await settle();
    expect(removeButton().textContent?.trim()).toBe('Remove 2 cards');
    removeButton().click();
    await settle();
    document.querySelector<HTMLButtonElement>('app-confirm-dialog .confirm-ok')!.click();
    page.cancel();
    expect(closed).not.toHaveBeenCalled();
    http
      .expectOne('/api/collections/col/cards/bulk')
      .flush(null, { status: 503, statusText: 'Offline' });
    await settle();
    // The shared refusal: red words with an icon, not a plain grey line.
    const refusal = fixture.nativeElement.querySelector('[role=alert]') as HTMLElement;
    expect(refusal.classList).toContain('save-error');
    expect(refusal.querySelector('.bi-exclamation-circle')).not.toBeNull();
    expect(applied).not.toHaveBeenCalled();
    expect(closed).not.toHaveBeenCalled();
    await choose('condition');
    expect(fixture.nativeElement.querySelector('[role=alert]')).toBeNull();
    submit().click();
    const req = http.expectOne('/api/collections/col/cards/bulk');
    expect(req.request.body.cardIds).toEqual(['r1', 'r2']);
    req.flush({ undoToken: 'ok', expiresAt: '2999-01-01', affected: 2 });
    expect(applied).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(TestBed.inject(CollectionUndoService).offer()?.label).toBe('Set 2 cards to NM');
  });

  it('enables "Set condition" with an empty tag', async () => {
    await choose('condition');
    expect(submit().disabled).toBeFalse();
  });

  it('disables the button again when the action goes back to "Add tag" with no tag', async () => {
    await choose('condition');
    await choose('tag');
    expect(submit().disabled).toBeTrue();
  });

  it('removes the selected cards in one request without a tag, from any tab', async () => {
    await typeTag('Trade');
    removeButton().click();
    await settle();
    document.querySelector<HTMLButtonElement>('app-confirm-dialog .confirm-ok')!.click();
    const req = http.expectOne('/api/collections/col/cards/bulk');
    expect(req.request.body.action).toBe('remove');
    expect(req.request.body.tag).toBeNull();
    expect(req.request.body.cardIds).toEqual(['r1']);
    req.flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 1 });
  });
});
