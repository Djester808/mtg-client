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
import { BehaviorSubject, Observable, Subject, of, throwError } from 'rxjs';
import { LoadMoreDirective } from '../../components/load-error/load-more.directive';
import { ForumComment, ForumPostDetail } from '../../models/forum.models';
import { ForumApiService } from '../../services/forum-api.service';
import { PreferencesApiService } from '../../services/preferences-api.service';
import { ToastService } from '../../services/toast.service';
import { AuthActions } from '../../store/auth/auth.actions';
import { authReducer } from '../../store/auth/auth.reducer';
import { ForumActions } from '../../store/forum/forum.actions';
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

  /** The comments the server holds; `getPost` answers with them. */
  let server: ForumComment[];
  /** A page of more comments fails. */
  let failMore: boolean;
  const tokenOf = (owner: string) => `h.${btoa(JSON.stringify({ sub: owner }))}.s`;
  /** The stored session token, which another tab can change under this page. */
  const signInAs = (owner: string) => localStorage.setItem('auth_token', tokenOf(owner));
  const draftKey = (scope: string, id: string, owner = 'me') =>
    `compleat.draft.v1.${owner}.${scope}.${id}`;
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
    server = [comment('c1', 'First'), comment('c2', 'Second')];
    failMore = false;
    const api = {
      getPost: (id: string, offset = 0) =>
        offset && failMore
          ? throwError(() => refused)
          : of(post(id, server.slice(offset, offset + 50))),
      deleteComment: () => of(undefined),
      deletePost: () => of(undefined),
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
          imports: [CommonModule, FormsModule, OracleSymbolsPipe, LoadMoreDirective],
          schemas: [NO_ERRORS_SCHEMA],
        },
      })
      .compileComponents();
    TestBed.inject(Store).dispatch(
      AuthActions.loginSuccess({ token: tokenOf('me'), username: 'me' }),
    );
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
    expect(stored().sent.text).toBe('Nice deck');
    await refuse();
    expect(box().value).toBe('  Nice deck  ');
    expect(stored()).toEqual({ text: '  Nice deck  ' });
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
    expect(stored()).toEqual({ text: 'and more' });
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
    store.dispatch(AuthActions.loginSuccess({ token: tokenOf(username), username }));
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
    expect(stored(editKey).sent.text).toBe('Changed');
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
    expect(localStorage.getItem(draftKey('comment-edit', 'c1'))).toBeNull();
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

  // ---- An edit's draft is the whole comment, so it is never shortened --------------

  it('keeps a longer edit whole after the shorter one is saved', async () => {
    await saveEdit('Changed');
    await type(editor()!, 'Changed and more');
    server = [comment('c1', 'Changed'), server[1]];
    await acceptEdit('Changed');
    await goTo('p2');
    await goTo('p1');
    await press(editButton());
    expect(editor()!.value).toBe('Changed and more');
  });

  it('counts what is typed after a save as an edit of the saved text', async () => {
    await saveEdit('Changed');
    await type(editor()!, 'Changed and more');
    server = [comment('c1', 'Changed'), server[1]];
    await acceptEdit('Changed');
    await type(editor()!, 'Changed and even more');
    await goTo('p2');
    await goTo('p1');
    await press(editButton());
    expect(editor()!.value).toBe('Changed and even more');
    expect(older()).toBeNull();
  });

  // ---- A send that was never answered ---------------------------------------------

  const WARNING = 'This may already be posted. Check the comments first.';
  const warning = () => el().querySelector('.comment-form [role="status"]')?.textContent?.trim();
  const older = () => el().querySelector('.comment-older')?.textContent?.trim() ?? null;
  const mine = (text: string, at = Date.now()) => ({
    ...comment('sent', text),
    createdAt: new Date(at).toISOString(),
  });

  it('gives an unanswered comment back with a warning, gone on typing', async () => {
    await send('Nice deck');
    await signOutAndIn('me');
    expect(box().value).toBe('Nice deck');
    expect(warning()).toBe(WARNING);
    await type(box(), 'Nice deck!');
    expect(warning()).toBe('');
  });

  it('takes the warning away when the reader posts anyway', async () => {
    await send('Nice deck');
    await signOutAndIn('me');
    await press(postButton());
    expect(warning()).toBe('');
    expect(adds.length).toBe(2);
    await refuse(1);
    expect(warning()).toBe('');
  });

  it('drops an unanswered comment the server has, by a clock five minutes behind', async () => {
    await send('Nice deck');
    server = [...server, mine('Nice deck', Date.now() - 5 * 60_000)];
    await signOutAndIn('me');
    expect(box().value).toBe('');
    expect(warning()).toBe('');
    expect(localStorage.getItem(draftKey('comment', 'p1'))).toBeNull();
  });

  it('does not take an older or another account’s same words for the sent one', async () => {
    await send('Nice deck');
    server = [
      ...server,
      mine('Nice deck', Date.now() - 60 * 60_000),
      { ...mine('Nice deck'), id: 'theirs', authorUsername: 'other' },
    ];
    await signOutAndIn('me');
    expect(box().value).toBe('Nice deck');
    expect(warning()).toBe(WARNING);
  });

  it('drops the text once a later page of comments turns out to hold it', async () => {
    await send('Nice deck');
    await signOutAndIn('me');
    TestBed.inject(Store).dispatch(
      ForumActions.loadMoreCommentsSuccess({ id: 'p1', offset: 2, comments: [mine('Nice deck')] }),
    );
    await settle();
    expect(box().value).toBe('');
    expect(warning()).toBe('');
  });

  it('gives no warning once the server has answered that the send failed', async () => {
    await send('Nice deck');
    await refuse();
    await signOutAndIn('me');
    expect(box().value).toBe('Nice deck');
    expect(warning()).toBe('');
  });

  it('warns after a dropped connection, which answers nothing', async () => {
    await send('Nice deck');
    adds[0].answer.error(new HttpErrorResponse({ status: 0 }));
    await settle();
    expect(warning()).toBe(WARNING);
  });

  it('opens an unanswered edit the server has as the saved comment, with no line', async () => {
    await saveEdit('Changed');
    server = [comment('c1', 'Changed'), server[1]];
    await signOutAndIn('me');
    await press(editButton());
    expect(editor()!.value).toBe('Changed');
    expect(older()).toBeNull();
    expect(localStorage.getItem(draftKey('comment-edit', 'c1'))).toBeNull();
  });

  // ---- A draft of an edit and a newer comment -------------------------------------

  it('shows a newer comment in the editor, and the older draft beneath it', async () => {
    await press(editButton());
    await type(editor()!, 'My old words');
    server = [comment('c1', 'Rewritten elsewhere'), server[1]];
    await reopen();
    const live = el().querySelector('[data-comment="c1"] [role="status"]');
    expect(live?.textContent?.trim()).toBe('');
    await press(editButton());
    expect(editor()!.value).toBe('Rewritten elsewhere');
    expect(live?.querySelector('.comment-older')?.textContent).toBe('My old words');
    const returnFocus = spyOn(editButton(), 'focus').and.callThrough();
    await type(editor()!, 'Trying a different edit');
    await press(cancel());
    expect(document.activeElement).toBe(editButton());
    expect(returnFocus).toHaveBeenCalledWith({ preventScroll: true });
    await reopen();
    await press(editButton());
    expect(older()).toBe('My old words');
  });

  /** An edit left unsaved, then the comment rewritten somewhere else. */
  async function saveOverOlderDraft() {
    await press(editButton());
    await type(editor()!, 'My old words');
    server = [comment('c1', 'Rewritten elsewhere'), server[1]];
    await reopen();
    await press(editButton());
    await press(save());
    expect(older()).toBeNull();
  }

  async function expectOnlyTheNewerComment() {
    await reopen();
    await press(editButton());
    expect(editor()!.value).toBe('Rewritten elsewhere');
    expect(older()).toBeNull();
  }

  it('never brings an older edit back once the newer comment was saved', async () => {
    await saveOverOlderDraft();
    await acceptEdit('Rewritten elsewhere');
    await expectOnlyTheNewerComment();
  });

  it('never brings an older edit back after a save that got no answer', async () => {
    await saveOverOlderDraft();
    edits[0].answer.error(new HttpErrorResponse({ status: 0 }));
    await settle();
    await expectOnlyTheNewerComment();
  });

  for (const status of [502, 504])
    it(`warns after a ${status}, which the server did not answer`, async () => {
      await send('Nice deck');
      adds[0].answer.error(new HttpErrorResponse({ status }));
      await settle();
      expect(warning()).toBe(WARNING);
    });

  it('gives no warning for a send made while the browser was offline', async () => {
    spyOnProperty(navigator, 'onLine').and.returnValue(false);
    await send('Nice deck');
    adds[0].answer.error(new HttpErrorResponse({ status: 0 }));
    await settle();
    expect(box().value).toBe('Nice deck');
    expect(warning()).toBe('');
  });

  it('tells other tabs what was posted once the server has it', async () => {
    const write = spyOn(Storage.prototype, 'setItem').and.callThrough();
    await send('Nice deck');
    await accept();
    const posted = write.calls
      .allArgs()
      .filter(([key]) => key === draftKey('comment', 'p1'))
      .map(([, value]) => JSON.parse(value).posted);
    expect(posted).toContain('Nice deck');
    expect(localStorage.getItem(draftKey('comment', 'p1'))).toBeNull();
  });

  it('drops the draft of a deleted comment', async () => {
    await press(editButton());
    await type(editor()!, 'Half written');
    TestBed.inject(Store).dispatch(ForumActions.deleteComment({ postId: 'p1', commentId: 'c1' }));
    await settle();
    expect(localStorage.getItem(draftKey('comment-edit', 'c1'))).toBeNull();
  });

  it('drops the draft of a deleted post', async () => {
    await type(box(), 'Half written');
    TestBed.inject(Store).dispatch(ForumActions.deletePost({ id: 'p1' }));
    await settle();
    expect(localStorage.getItem(draftKey('comment', 'p1'))).toBeNull();
  });

  // ---- Two tabs -------------------------------------------------------------------

  /** What this tab is told when another one rewrites this post's draft. */
  async function otherTab(before: object, after: object | null) {
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: draftKey('comment', 'p1'),
        oldValue: JSON.stringify(before),
        newValue: after && JSON.stringify(after),
      }),
    );
    await settle();
  }
  const sending = { text: 'Nice deck', sent: { text: 'Nice deck', at: Date.now() } };

  const posted = { text: '', posted: 'Nice deck' };

  it('empties the box when another tab posts the same text', async () => {
    await type(box(), '  Nice deck  ');
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: draftKey('comment', 'p2'),
        newValue: JSON.stringify(posted),
      }),
    );
    await settle();
    expect(box().value).toBe('  Nice deck  ');
    await otherTab(sending, posted);
    expect(box().value).toBe('');
  });

  it('keeps a text the reader changed, when another tab posts the first one', async () => {
    await type(box(), 'Nice deck, and more');
    await otherTab(sending, posted);
    expect(box().value).toBe('Nice deck, and more');
  });

  it('keeps the text when the reader empties the box in another tab', async () => {
    await type(box(), 'Nice deck');
    await otherTab(sending, null);
    expect(box().value).toBe('Nice deck');
  });

  it('keeps the text when another tab’s send fails', async () => {
    await type(box(), 'Nice deck');
    await otherTab(sending, { text: 'Nice deck' });
    expect(box().value).toBe('Nice deck');
  });

  it('never files the text under an account another tab signed in', async () => {
    signInAs('other');
    await type(box(), 'Only mine');
    expect(localStorage.getItem(draftKey('comment', 'p1', 'other'))).toBeNull();
    expect(localStorage.getItem(draftKey('comment', 'p1'))).toContain('Only mine');
  });

  it('names both textareas with visible labels', async () => {
    await press(editButton());
    expect(box().labels?.[0]?.textContent?.trim()).toBe('Your comment');
    expect(editor()!.labels?.[0]?.textContent?.trim()).toBe('Edit your comment');
  });

  it('loads the next page at the warning and returns focus when it finds the send', async () => {
    server = Array.from({ length: 50 }, (_, i) => comment(String(i), 'Other'));
    await reopen();
    await send('Nice deck');
    adds[0].answer.error(new HttpErrorResponse({ status: 504 }));
    await settle();
    server.push(mine('Nice deck'));
    const more = el().querySelector<HTMLButtonElement>('.comment-form .load-more-comments');
    expect(more?.textContent?.trim()).toBe('Load more');
    if (!more) return;
    const returnFocus = spyOn(box(), 'focus').and.callThrough();
    await press(more);
    expect(returnFocus).toHaveBeenCalledWith({ preventScroll: true });
    expect(bodies().length).toBe(51);
    expect(box().value).toBe('');
    expect(warning()).toBe('');
    expect(el().querySelector('.load-more-comments')).toBeNull();
    expect(document.activeElement).toBe(box());
  });

  const key = draftKey('comment', 'p1');
  const editKey = draftKey('comment-edit', 'c1');
  const writeOther = (text: string) => localStorage.setItem(key, JSON.stringify({ text }));
  const stored = (k = key) => JSON.parse(localStorage.getItem(k) ?? 'null');

  for (const text of ['Nice deck and more', 'Different']) {
    for (const when of ['before send', 'during send']) {
      it('keeps the other tab draft "' + text + '" ' + when + ' through acceptance', async () => {
        await type(box(), 'Nice deck');
        if (when === 'before send') writeOther(text);
        await press(postButton());
        if (when === 'during send') writeOther(text);
        await accept();
        expect(box().value).toBe('');
        expect(stored()).toEqual({ text });
        await reopen();
        expect(box().value).toBe(text);
        expect(warning()).toBe('');
      });
    }
  }
  it('keeps typing after acceptance even when its storage event arrives late', async () => {
    await send('Nice deck');
    await accept();
    await type(box(), 'Nice deck and more');
    await otherTab(sending, posted);
    expect(stored()).toEqual({ text: 'Nice deck and more' });
    expect(box().value).toBe('Nice deck and more');
  });

  it('clears only the matching warning on refusal in the sending tab', async () => {
    localStorage.setItem(key, JSON.stringify(sending));
    await reopen();
    expect(warning()).toBe(WARNING);
    await otherTab(
      { ...sending, sent: { ...sending.sent, at: sending.sent.at - 1 } },
      { text: 'Nice deck' },
    );
    expect(warning()).toBe(WARNING);
    await otherTab(sending, { text: 'Changed in another tab' });
    expect(warning()).toBe(WARNING);
    await otherTab(
      { ...sending, sent: { ...sending.sent, text: 'Different send' } },
      { text: 'Nice deck' },
    );
    expect(warning()).toBe(WARNING);
    await otherTab({ text: 'Nice deck' }, { text: 'Nice deck' });
    expect(warning()).toBe(WARNING);
    window.dispatchEvent(
      new StorageEvent('storage', { key, oldValue: JSON.stringify(sending), newValue: '{' }),
    );
    await settle();
    expect(warning()).toBe(WARNING);
    writeOther('Nice deck');
    await otherTab(sending, { text: 'Nice deck' });
    expect(warning()).toBe('');
    expect(box().value).toBe('Nice deck');
    await type(box(), 'after refusal');
    expect(stored()).toEqual({ text: 'after refusal' });
  });

  it('still warns after a timeout when another tab replaced the draft before Post', async () => {
    await type(box(), 'Nice deck');
    writeOther('Nice deck and more');
    await press(postButton());
    adds[0].answer.error(new HttpErrorResponse({ status: 504 }));
    await settle();
    expect(warning()).toBe(WARNING);
    expect(stored().text).toBe('Nice deck and more');
    // The send turns out to have arrived: the other tab's longer text is not cut down.
    server.push(mine('Nice deck'));
    await reopen();
    expect(box().value).toBe('Nice deck and more');
    expect(stored()).toEqual({ text: 'Nice deck and more' });
    expect(warning()).toBe('');
  });

  it('empties the sending box of an arrived send and keeps the other tab text', async () => {
    await type(box(), 'Nice deck');
    writeOther('Different');
    await press(postButton());
    adds[0].answer.error(new HttpErrorResponse({ status: 504 }));
    await settle();
    server.push(mine('Nice deck'));
    TestBed.inject(Store).dispatch(ForumActions.loadPost({ id: 'p1' }));
    await settle();
    expect(box().value).toBe('');
    expect(stored()).toEqual({ text: 'Different' });
  });

  it('keeps only the words typed during a send that began over another tab draft', async () => {
    await type(box(), 'Nice deck');
    writeOther('Different');
    await press(postButton());
    await type(box(), 'Nice deck\nand more');
    await accept();
    expect(box().value).toBe('and more');
    expect(stored()).toEqual({ text: 'and more' });
  });

  it('keeps focus on Load more while more pages remain', async () => {
    server = Array.from({ length: 120 }, (_, i) => comment(String(i), 'Other'));
    await reopen();
    const more = () => el().querySelector<HTMLButtonElement>('.load-more-comments')!;
    await press(more());
    expect(bodies().length).toBe(100);
    expect(document.activeElement).toBe(more());
    await press(more());
    await new Promise((done) => setTimeout(done));
    expect(bodies().length).toBe(120);
    expect(document.activeElement!.getAttribute('data-comment')).toBe('100');
  });

  it('keeps the second tab text on refusal even if it signed out', async () => {
    await send('Nice deck');
    writeOther('Newer');
    localStorage.removeItem('auth_token');
    await refuse();
    expect(stored()).toEqual({ text: 'Newer' });
    expect(warning()).toBe('');
    expect(box().value).toBe('Nice deck');
  });

  it('keeps a timeout uncertain across a change of stored session and reopening', async () => {
    await send('Nice deck');
    signInAs('other');
    adds[0].answer.error(new HttpErrorResponse({ status: 504 }));
    await reopen();
    expect(warning()).toBe(WARNING);
    expect(stored(draftKey('comment', 'p1', 'other'))).toBeNull();
    expect(box().value).toBe('Nice deck');
  });

  for (const unchanged of [true, false]) {
    it(
      'drops a refused edit equal to the original ' + (unchanged ? 'at save' : 'after retyping'),
      async () => {
        await saveEdit(unchanged ? 'First' : 'Changed');
        if (!unchanged) await type(editor()!, ' First ');
        edits[0].answer.error(refused);
        await settle();
        expect(stored(editKey)).toBeNull();
        await type(editor()!, 'Different');
        expect(stored(editKey).text).toBe('Different');
      },
    );
  }

  it('keeps newer typing after an unchanged edit fails, but keeps the mark on timeout', async () => {
    await saveEdit('First');
    await type(editor()!, 'Changed');
    edits[0].answer.error(refused);
    await settle();
    expect(stored(editKey).text).toBe('Changed');
    expect(stored(editKey).sent).toBeUndefined();
    await saveEdit('First');
    edits[1].answer.error(new HttpErrorResponse({ status: 504 }));
    await settle();
    expect(stored(editKey).sent.text).toBe('First');
  });

  it('removes only this account and post edits, even off the loaded page', async () => {
    await saveEdit('Changed');
    await type(editor()!, 'Changed again');
    await acceptEdit('Changed');
    const other = draftKey('comment-edit', 'c1', 'other');
    localStorage.setItem(other, JSON.stringify({ text: 'Other', postId: 'p1' }));
    server = [comment('c3', 'Third')];
    await goTo('p2');
    await press(editButton());
    await type(editor()!, 'Keep');
    server = [comment('c2', 'Second')];
    await goTo('p1');
    localStorage.setItem(
      draftKey('comment-edit', 'c2'),
      JSON.stringify({ text: 'Legacy', began: 'Second' }),
    );
    const store = TestBed.inject(Store);
    store.dispatch(ForumActions.deletePost({ id: 'unrelated' }));
    await settle();
    expect(stored(draftKey('comment-edit', 'c2')).text).toBe('Legacy');
    expect(stored(editKey).text).toBe('Changed again');
    store.dispatch(ForumActions.deletePost({ id: 'p1' }));
    await settle();
    expect(stored(editKey)).toBeNull();
    expect(stored(draftKey('comment-edit', 'c2'))).toBeNull();
    expect(stored(other).text).toBe('Other');
    expect(stored(draftKey('comment-edit', 'c3')).text).toBe('Keep');
  });

  it('settles matching whitespace but leaves an independent send marked', async () => {
    await send('Nice deck');
    writeOther(' Nice deck ');
    await accept();
    expect(stored()).toBeNull();
    await send('First send');
    localStorage.setItem(key, JSON.stringify(sending));
    await accept(1);
    expect(stored()).toEqual(sending);
  });

  it('does not move focus from the new comment when the edit succeeds', async () => {
    await saveEdit('Updated');
    box().focus();
    await acceptEdit('Updated');
    expect(document.activeElement).toBe(box());
    expect(editor()).toBeNull();
  });

  it('ignores a malformed edit record without losing the original comment', async () => {
    localStorage.setItem(editKey, JSON.stringify({ text: 'Invalid', began: 'First', postId: 7 }));
    await press(editButton());
    expect(editor()!.value).toBe('First');
    expect(older()).toBeNull();
  });

  // ---- What this tab sent is its own to remember ----------------------------------

  const timeOut = async (i = 0) => {
    adds[i].answer.error(new HttpErrorResponse({ status: 504 }));
    await settle();
  };

  it('does not bring posted words back when another tab typed during the send', async () => {
    await send('Nice deck');
    writeOther('Different');
    await type(box(), 'Nice deck\nand more');
    await accept();
    expect(box().value).toBe('and more');
    expect(stored()).toEqual({ text: 'and more' });
    await reopen();
    expect(box().value).toBe('and more');
  });

  it('warns after a timeout when another tab typed during the send', async () => {
    await send('Nice deck');
    writeOther('Different');
    await timeOut();
    expect(box().value).toBe('Nice deck');
    expect(warning()).toBe(WARNING);
  });

  it('keeps the warning when another tab types and then an edit is saved here', async () => {
    await send('Nice deck');
    await timeOut();
    writeOther('Different');
    await saveEdit('Changed');
    await acceptEdit('Changed');
    expect(box().value).toBe('Nice deck');
    expect(warning()).toBe(WARNING);
  });

  it('still warns after a timeout when storage is full', async () => {
    await type(box(), 'Nice deck');
    spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');
    await type(box(), 'Nice deck more');
    await press(postButton());
    await timeOut();
    expect(box().value).toBe('Nice deck more');
    expect(warning()).toBe(WARNING);
  });

  it('warns while the box still begins with what was sent', async () => {
    await send('Nice deck');
    await type(box(), 'Nice deck\nand more');
    await timeOut();
    expect(warning()).toBe(WARNING);
  });

  it('does not warn about words that were not the ones sent', async () => {
    localStorage.setItem(
      key,
      JSON.stringify({ text: 'Different', sent: { ...sending.sent, apart: true } }),
    );
    await reopen();
    expect(box().value).toBe('Different');
    expect(warning()).toBe('');
  });

  it('keeps another tab’s longer text whole on return to a send that arrived', async () => {
    await send('Nice deck');
    await goTo('p2');
    writeOther('Nice deck and more from the other tab');
    await timeOut();
    server.push(mine('Nice deck'));
    await goTo('p1');
    expect(box().value).toBe('Nice deck and more from the other tab');
    expect(warning()).toBe('');
  });

  it('forgets the send once the reader types again', async () => {
    await send('Nice deck');
    await timeOut();
    await type(box(), 'Other words');
    await type(box(), 'Nice deck');
    expect(warning()).toBe('');
    await reopen();
    expect(warning()).toBe('');
  });

  it('forgets the send once the server has taken it', async () => {
    await send('Nice deck');
    await accept();
    await type(box(), 'Nice deck');
    await reopen();
    expect(warning()).toBe('');
  });

  for (const [what, sent, corrected] of [
    ['a full stop added', 'Nice deck', 'Nice deck.'],
    ['a typo corrected', 'Nice dekc, add lands', 'Nice deck, add lands'],
  ]) {
    it('warns after a timeout with ' + what + ' during the send', async () => {
      await send(sent);
      await type(box(), corrected);
      await timeOut();
      expect(box().value).toBe(corrected);
      expect(warning()).toBe(WARNING);
    });
  }

  it('warns after a reload when the box was corrected during the send', async () => {
    localStorage.setItem(
      key,
      JSON.stringify({ text: 'Nice deck.', sent: { ...sending.sent, apart: false } }),
    );
    await reopen();
    expect(warning()).toBe(WARNING);
  });

  it('brings nothing posted back when storage was full through an accepted send', async () => {
    await type(box(), 'Nice deck');
    const full = spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');
    await type(box(), 'Nice deck more');
    await press(postButton());
    await accept();
    expect(box().value).toBe('');
    full.and.callThrough();
    await reopen();
    expect(box().value).toBe('');
  });

  it('keeps another tab’s words when storage was full for the send', async () => {
    await type(box(), 'Nice deck');
    writeOther('Different');
    spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');
    await press(postButton());
    await accept();
    expect(stored()).toEqual({ text: 'Different' });
  });

  for (const [when, roomAtPost, leaves] of [
    ['through the send', false, false],
    ['until Post', true, false],
    ['through a send the reader left', false, true],
  ] as const) {
    it('drops its own older draft when storage was full ' + when, async () => {
      await type(box(), 'Nice dekc');
      const full = spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');
      await type(box(), 'Nice deck more');
      if (roomAtPost) full.and.callThrough();
      await press(postButton());
      if (leaves) await goTo('p2');
      await accept();
      full.and.callThrough();
      if (leaves) await goTo('p1');
      else await reopen();
      expect(box().value).toBe('');
    });
  }

  it('drops an old draft it put back after a page load, and tells other tabs', async () => {
    writeOther('Nice dekc');
    await reopen();
    const write = spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');
    await type(box(), 'Nice deck more');
    write.and.callThrough();
    await press(postButton());
    await accept();
    const told = write.calls.allArgs().map(([, value]) => JSON.parse(value).posted);
    expect(told).toContain('Nice deck more');
    await reopen();
    expect(box().value).toBe('');
  });

  it('drops what an accepted send left, once a later send over it is accepted', async () => {
    await send('First');
    await type(box(), 'First\nsecnd');
    await accept();
    const full = spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');
    await type(box(), 'second');
    await press(postButton());
    await accept(1);
    full.and.callThrough();
    await reopen();
    expect(box().value).toBe('');
  });

  it('still knows its own draft when storage was full as the send was accepted', async () => {
    await type(box(), 'Nice deck');
    await press(postButton());
    await type(box(), 'Nice deck\nmore');
    // What is left cannot be written, so the slot keeps the longer text.
    const full = spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');
    await accept();
    await type(box(), 'second');
    await press(postButton());
    await accept(1);
    full.and.callThrough();
    await reopen();
    expect(box().value).toBe('');
  });

  it('keeps another tab’s shorter draft when storage was full for the send', async () => {
    await type(box(), 'Nice deck');
    writeOther('Nice');
    spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');
    await press(postButton());
    await accept();
    expect(stored()).toEqual({ text: 'Nice' });
  });

  it('keeps another tab’s longer words in the box when the send is accepted', async () => {
    await send('Nice deck');
    await goTo('p2');
    writeOther('Nice deck and theirs');
    await goTo('p1');
    await accept();
    expect(box().value).toBe('Nice deck and theirs');
    expect(stored()).toEqual({ text: 'Nice deck and theirs' });
  });

  it('keeps what one account sent to itself', async () => {
    await send('Nice deck');
    await timeOut();
    localStorage.setItem(draftKey('comment', 'p1', 'other'), JSON.stringify({ text: 'Nice deck' }));
    await signOutAndIn('other');
    expect(box().value).toBe('Nice deck');
    expect(warning()).toBe('');
  });

  // ---- Where the focus goes after Load more ---------------------------------------

  const more = () => el().querySelector<HTMLButtonElement>('.load-more-comments')!;
  const nextTask = () => new Promise((done) => setTimeout(done));
  /** A click made by a finger or a mouse has a click count; one made by a key has none. */
  async function tap(button: HTMLButtonElement) {
    button.focus();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await settle();
    await nextTask();
  }
  const focused = () => (document.activeElement as HTMLElement).getAttribute('data-comment');

  it('goes to the first new comment after the last page, not to the field', async () => {
    server = Array.from({ length: 60 }, (_, i) => comment(String(i), 'Other'));
    await reopen();
    await press(more());
    await nextTask();
    expect(bodies().length).toBe(60);
    expect(focused()).toBe('50');
  });

  it('goes to the found comment, not the field, when a tap finds the send', async () => {
    server = Array.from({ length: 50 }, (_, i) => comment(String(i), 'Other'));
    await reopen();
    await send('Nice deck');
    await timeOut();
    server.push(mine('Nice deck'));
    const onField = spyOn(box(), 'focus').and.callThrough();
    await tap(more());
    expect(box().value).toBe('');
    expect(onField).not.toHaveBeenCalled();
    expect(focused()).toBe('sent');
  });

  it('says in one line that more comments did not load, and keeps the button', async () => {
    server = Array.from({ length: 60 }, (_, i) => comment(String(i), 'Other'));
    await reopen();
    const said = spyOn(TestBed.inject(ToastService), 'error');
    failMore = true;
    await press(more());
    expect(said).toHaveBeenCalledOnceWith("More comments didn't load. Try again.");
    expect(more().getAttribute('aria-disabled')).toBeNull();
    expect(document.activeElement).toBe(more());
    failMore = false;
    await press(more());
    expect(bodies().length).toBe(60);
  });
});
