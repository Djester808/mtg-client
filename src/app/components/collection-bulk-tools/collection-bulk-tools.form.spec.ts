import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionBulkToolsComponent } from './collection-bulk-tools.component';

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
    return fixture.nativeElement.querySelector('form button') as HTMLButtonElement;
  }

  async function choose(action: string) {
    const select = fixture.nativeElement.querySelector(
      'select[name="action"]',
    ) as HTMLSelectElement;
    select.value = action;
    select.dispatchEvent(new Event('change'));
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
    fixture.componentInstance.open = true;
    fixture.componentInstance.collectionId = 'col';
    fixture.componentInstance.selectedIds = new Set(['r1']);
    await settle();
  });
  afterEach(() => {
    http.verify();
    fixture.destroy();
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

  it('keeps "Remove tag" disabled until a tag is typed', async () => {
    await choose('untag');
    expect(submit().disabled).toBeTrue();
    await typeTag('trade');
    expect(submit().disabled).toBeFalse();
  });

  it('enables "Remove cards" with an empty tag', async () => {
    await choose('remove');
    expect(submit().textContent).toContain('Remove selected cards');
    expect(submit().disabled).toBeFalse();
  });

  it('enables "Set condition" with an empty tag', async () => {
    await choose('condition');
    expect(submit().disabled).toBeFalse();
  });

  it('disables the button again when the action goes back to "Add tag" with no tag', async () => {
    await choose('remove');
    await choose('tag');
    expect(submit().disabled).toBeTrue();
  });

  it('removes the selected cards in one request without a tag', async () => {
    await choose('remove');
    submit().click();
    const req = http.expectOne('/api/collections/col/cards/bulk');
    expect(req.request.body.action).toBe('remove');
    expect(req.request.body.cardIds).toEqual(['r1']);
    req.flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 1 });
  });
});
