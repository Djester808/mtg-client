// What a reader typed stays until the server has it (MtgEngine#1090). The real store, reducers
// and effects run; only the API is faked, with a request the test answers by hand.
import { CommonModule } from '@angular/common';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { OracleSymbolsPipe } from '../../pipes/oracle-symbols.pipe';
import { provideEffects } from '@ngrx/effects';
import { provideStore, Store } from '@ngrx/store';
import { BehaviorSubject, Observable, Subject, of } from 'rxjs';
import { ForumComment, ForumPostDetail } from '../../models/forum.models';
import { ForumApiService } from '../../services/forum-api.service';
import { PreferencesApiService } from '../../services/preferences-api.service';
import { ToastService } from '../../services/toast.service';
import { AuthActions } from '../../store/auth/auth.actions';
import { authReducer } from '../../store/auth/auth.reducer';
import { ForumEffects } from '../../store/forum/forum.effects';
import { forumReducer } from '../../store/forum/forum.reducer';
import { ForumDetailComponent } from './forum-detail.component';

const comment = (id: string, content: string): ForumComment => ({
  id,
  authorUsername: 'me',
  content,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
});

const post = (id: string, comments: ForumComment[]): ForumPostDetail => ({
  id,
  deckId: 'd1',
  authorUsername: 'someone',
  deckName: 'My Deck',
  deckCoverUri: null,
  deckFormat: 'commander',
  commanderOracleId: null,
  commanderImageUri: null,
  commanderName: null,
  description: null,
  colorIdentity: [],
  publishedAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  cards: [],
  comments,
});

describe('Forum detail keeps typed text until it is saved (MtgEngine#1090)', () => {
  let fixture: ComponentFixture<ForumDetailComponent>;
  let adds: { postId: string; content: string; answer: Subject<ForumComment> }[];
  let edits: { commentId: string; content: string; answer: Subject<ForumComment> }[];
  let route: BehaviorSubject<{ get: () => string }>;
  const refused = new HttpErrorResponse({ status: 500 });

  const held = <T>(calls: T[], call: T & { answer: Subject<ForumComment> }) => {
    calls.push(call);
    return call.answer as Observable<ForumComment>;
  };

  /** Drafts are filed under the account of the stored session token. */
  const signInAs = (owner: string) =>
    localStorage.setItem('auth_token', `h.${btoa(JSON.stringify({ sub: owner }))}.s`);
  let tokenBefore: string | null;
  const dropDrafts = () =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith('compleat.draft.'))
      .forEach((key) => localStorage.removeItem(key));
  beforeAll(() => (tokenBefore = localStorage.getItem('auth_token')));
  afterAll(() => {
    if (tokenBefore === null) localStorage.removeItem('auth_token');
    else localStorage.setItem('auth_token', tokenBefore);
  });
  afterEach(dropDrafts);

  beforeEach(async () => {
    dropDrafts();
    signInAs('me');
    adds = [];
    edits = [];
    route = new BehaviorSubject({ get: () => 'p1' });
    const api = {
      getPost: (id: string) => of(post(id, [comment('c1', 'First'), comment('c2', 'Second')])),
      addComment: (postId: string, content: string) =>
        held(adds, { postId, content, answer: new Subject<ForumComment>() }),
      updateComment: (_: string, commentId: string, content: string) =>
        held(edits, { commentId, content, answer: new Subject<ForumComment>() }),
    };
    await TestBed.configureTestingModule({
      // The forum effects `repeat()` when a stream ends, so destroying the store after a test
      // resubscribes them to a finished stream until the stack overflows.
      teardown: { destroyAfterEach: false },
      imports: [ForumDetailComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        provideStore({ forum: forumReducer, auth: authReducer }),
        provideEffects(ForumEffects),
        provideHttpClient(),
        { provide: ForumApiService, useValue: api },
        { provide: ToastService, useValue: { error: () => undefined } },
        { provide: PreferencesApiService, useValue: { load: () => of({}), save: () => {} } },
        { provide: Router, useValue: { navigate: () => Promise.resolve(true), events: of() } },
        { provide: ActivatedRoute, useValue: { paramMap: route } },
      ],
    })
      // The child parts are not under test; the template's own elements are.
      .overrideComponent(ForumDetailComponent, {
        set: {
          imports: [CommonModule, FormsModule, OracleSymbolsPipe],
          schemas: [NO_ERRORS_SCHEMA],
        },
      })
      .compileComponents();
    TestBed.inject(Store).dispatch(AuthActions.loginSuccess({ token: 't', username: 'me' }));
    fixture = TestBed.createComponent(ForumDetailComponent);
    document.body.appendChild(fixture.nativeElement);
    await settle();
  });

  afterEach(() => fixture.nativeElement.remove());

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const el = () => fixture.nativeElement as HTMLElement;
  const box = () => el().querySelector<HTMLTextAreaElement>('.comment-form textarea')!;
  const postButton = () => el().querySelector<HTMLButtonElement>('.comment-form button')!;
  const bodies = () =>
    Array.from(el().querySelectorAll('.comment-body'), (b) => b.textContent!.trim());

  async function type(field: HTMLTextAreaElement, text: string) {
    field.value = text;
    field.dispatchEvent(new Event('input'));
    await settle();
  }
  async function press(button: HTMLButtonElement) {
    button.focus();
    button.click();
    await settle();
  }
  async function send(text: string) {
    await type(box(), text);
    await press(postButton());
  }
  async function accept(i = 0) {
    adds[i].answer.next(comment('new' + i, adds[i].content));
    adds[i].answer.complete();
    await settle();
  }
  async function refuse(i = 0) {
    adds[i].answer.error(refused);
    await settle();
  }
  async function goTo(id: string) {
    route.next({ get: () => id });
    await settle();
  }

  it('keeps the text and holds Post while the comment is being sent', async () => {
    await send('Nice deck');
    expect(box().value).toBe('Nice deck');
    expect(postButton().textContent!.trim()).toBe('Posting…');
    expect(postButton().getAttribute('aria-busy')).toBe('true');
    expect(postButton().getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(postButton());
    await press(postButton());
    expect(adds.map((a) => a.content)).toEqual(['Nice deck']);
  });

  it('clears the box once the server has the comment, and keeps focus on Post', async () => {
    await send('Nice deck');
    await accept();
    expect(box().value).toBe('');
    expect(bodies()).toEqual(['First', 'Second', 'Nice deck']);
    expect(postButton().textContent!.trim()).toBe('Post Comment');
    expect(postButton().getAttribute('aria-busy')).toBeNull();
    expect(postButton().getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(postButton());
  });

  it('leaves the text unchanged after a failure and sends it again', async () => {
    await send('  Nice deck  ');
    await refuse();
    expect(box().value).toBe('  Nice deck  ');
    expect(postButton().getAttribute('aria-disabled')).toBeNull();
    expect(postButton().getAttribute('aria-busy')).toBeNull();
    expect(document.activeElement).toBe(postButton());
    await press(postButton());
    await accept(1);
    expect(box().value).toBe('');
    expect(bodies()).toEqual(['First', 'Second', 'Nice deck']);
  });

  it('keeps what was typed after the sent text while it was being sent', async () => {
    await send('Nice deck');
    await type(box(), 'Nice deck\nand more');
    await accept();
    expect(box().value).toBe('and more');
  });

  it('keeps a rewritten text whole when the first one is accepted', async () => {
    await send('ok');
    await type(box(), 'okay then');
    await accept();
    expect(box().value).toBe('okay then');
  });

  it("does not let one post's answer touch another post's box", async () => {
    await send('For the first');
    await goTo('p2');
    expect(box().value).toBe('');
    expect(postButton().textContent!.trim()).toBe('Post Comment');
    await type(box(), 'For the first');
    await accept();
    expect(box().value).toBe('For the first');
  });

  it('stays busy on return to a post whose comment is still being sent', async () => {
    await send('Once');
    await goTo('p2');
    await send('Twice');
    await goTo('p1');
    expect(box().value).toBe('Once');
    expect(postButton().textContent!.trim()).toBe('Posting…');
    await type(box(), 'Once');
    await press(postButton());
    expect(adds.map((a) => a.content)).toEqual(['Once']);
    await refuse(0);
    // The second post's request was queued behind the first; its failure or success is its own.
    expect(postButton().textContent!.trim()).toBe('Post Comment');
    await goTo('p2');
    expect(postButton().textContent!.trim()).toBe('Posting…');
  });

  it('drops the text on sign-out, so the next account never sees it', async () => {
    await send('Mine alone');
    const store = TestBed.inject(Store);
    store.dispatch(AuthActions.logout());
    await settle();
    store.dispatch(AuthActions.loginSuccess({ token: 'u', username: 'other' }));
    await settle();
    expect(box().value).toBe('');
    expect(postButton().textContent!.trim()).toBe('Post Comment');
  });

  /** The page is left and opened again, as after /login. */
  async function reopen() {
    fixture.destroy();
    fixture.nativeElement.remove();
    fixture = TestBed.createComponent(ForumDetailComponent);
    document.body.appendChild(fixture.nativeElement);
    await settle();
  }
  async function signOutAndIn(username: string) {
    const store = TestBed.inject(Store);
    store.dispatch(AuthActions.logout());
    await settle();
    signInAs(username);
    store.dispatch(AuthActions.loginSuccess({ token: 't', username }));
    await settle();
    await reopen();
  }

  it('still has the text when the send fails after the reader left the post', async () => {
    await send('Nice deck');
    await goTo('p2');
    expect(box().value).toBe('');
    await refuse();
    await goTo('p1');
    expect(box().value).toBe('Nice deck');
    await goTo('p2');
    expect(box().value).toBe('');
  });

  it('gives the text back after the session ended, to the same account only', async () => {
    await send('Mine alone');
    await signOutAndIn('other');
    expect(box().value).toBe('');
    await signOutAndIn('me');
    expect(box().value).toBe('Mine alone');
  });

  it('drops the draft once the server has the comment, though the reader had left', async () => {
    await send('Nice deck');
    await goTo('p2');
    await accept();
    await goTo('p1');
    expect(box().value).toBe('');
  });

  it('empties the box the reader came back to when the comment is accepted', async () => {
    await send('Nice deck');
    await goTo('p2');
    await goTo('p1');
    await accept();
    expect(box().value).toBe('');
  });

  const editButton = (i = 0) =>
    el().querySelectorAll<HTMLButtonElement>('.comment-actions .comment-action-btn')[i * 2];
  const editor = () => el().querySelector<HTMLTextAreaElement>('.comment-edit textarea');
  const save = () => el().querySelector<HTMLButtonElement>('.comment-edit .comment-submit-btn')!;
  const cancel = () => el().querySelector<HTMLButtonElement>('.comment-edit .comment-cancel-btn')!;

  async function saveEdit(text: string) {
    await press(editButton());
    await type(editor()!, text);
    await press(save());
  }

  it('holds the editor open while an edit is being saved, and saves it once', async () => {
    await saveEdit('Changed');
    expect(editor()!.value).toBe('Changed');
    expect(save().textContent!.trim()).toBe('Saving…');
    expect(save().getAttribute('aria-busy')).toBe('true');
    await press(save());
    await press(cancel());
    await press(editButton(0));
    expect(editor()!.value).toBe('Changed');
    expect(edits.map((e) => e.content)).toEqual(['Changed']);
  });

  it('closes the editor once the edit is saved, with focus back on Edit', async () => {
    await saveEdit('Changed');
    edits[0].answer.next(comment('c1', 'Changed'));
    edits[0].answer.complete();
    await settle();
    await new Promise((done) => setTimeout(done));
    expect(editor()).toBeNull();
    expect(bodies()).toEqual(['Changed', 'Second']);
    expect(document.activeElement).toBe(editButton());
  });

  it('keeps the edited text after a failure, ready to save again', async () => {
    await saveEdit('Changed');
    edits[0].answer.error(refused);
    await settle();
    expect(editor()!.value).toBe('Changed');
    expect(save().textContent!.trim()).toBe('Save');
    expect(save().getAttribute('aria-disabled')).toBeNull();
    await press(save());
    expect(edits.length).toBe(2);
  });

  async function acceptEdit(text: string) {
    edits[0].answer.next(comment('c1', text));
    edits[0].answer.complete();
    await settle();
  }

  it('opens the text being saved, not the old one, on return to the post', async () => {
    await saveEdit('Changed');
    await goTo('p2');
    await goTo('p1');
    await press(editButton());
    expect(editor()!.value).toBe('Changed');
    await acceptEdit('Changed');
    expect(editor()).toBeNull();
  });

  it('keeps the typed text when Edit is pressed again on the open comment', async () => {
    await press(editButton());
    await type(editor()!, 'Half written');
    await press(editButton());
    expect(editor()!.value).toBe('Half written');
  });

  it('still has the edit when the save fails after the reader left the post', async () => {
    await saveEdit('Changed');
    await goTo('p2');
    edits[0].answer.error(refused);
    await settle();
    await goTo('p1');
    await press(editButton());
    expect(editor()!.value).toBe('Changed');
    await press(editButton(1));
    expect(editor()!.value).toBe('Second');
  });

  it('keeps an edit draft from another account, and returns it to its own', async () => {
    await press(editButton());
    await type(editor()!, 'Half written');
    await signOutAndIn('other');
    signInAs('other');
    await signOutAndIn('me');
    await press(editButton());
    expect(editor()!.value).toBe('Half written');
  });

  it('forgets an edit that was saved while the reader was away', async () => {
    await saveEdit('Changed');
    await goTo('p2');
    await acceptEdit('Changed');
    await goTo('p1');
    await press(editButton());
    // The stub post still reads "First": a kept draft would show "Changed" instead.
    expect(editor()!.value).toBe('First');
  });

  it('forgets an edit the reader cancelled', async () => {
    await press(editButton());
    await type(editor()!, 'Half written');
    await press(cancel());
    await press(editButton());
    expect(editor()!.value).toBe('First');
  });

  it('keeps the editor open when more was typed while the edit was saving', async () => {
    await saveEdit('Changed');
    await type(editor()!, 'Changed again');
    edits[0].answer.next(comment('c1', 'Changed'));
    await settle();
    expect(editor()!.value).toBe('Changed again');
  });
});
