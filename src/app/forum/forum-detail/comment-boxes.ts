import { ChangeDetectorRef, Directive, ElementRef, HostListener, inject } from '@angular/core';
import { ScannedActionsSubject, Store } from '@ngrx/store';
import { Observable, takeUntil } from 'rxjs';
import { AppState } from '../../store';
import { ForumActions } from '../../store/forum/forum.actions';
import { selectActiveForumPost, selectForumSending } from '../../store/forum/forum.selectors';
import { selectUsername } from '../../store/auth/auth.selectors';
import { ForumComment, ForumPostDetail } from '../../models/forum.models';
import { OwnerDraftsService } from '../../services/owner-drafts.service';
import {
  TypedComment,
  draftAfterSend,
  hasArrived,
  keepComment,
  readComment,
  settleSent,
  postedByOtherTab,
} from '../../utils/draft-after-send';

type AddedComment = ReturnType<typeof ForumActions.addCommentSuccess>;
type UpdatedComment = ReturnType<typeof ForumActions.updateCommentSuccess>;

/**
 * The two boxes a reader types a comment into, new and edit. Each keeps its text until the
 * server has accepted it (MtgEngine#1090), and as the account's draft meanwhile, so that
 * leaving the page or losing the session does not lose it.
 */
@Directive()
export abstract class CommentBoxes {
  private readonly sends = inject<Store<AppState>>(Store);
  private readonly view = inject(ChangeDetectorRef);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly drafts = inject(OwnerDraftsService);
  /** Absent under a mock store, where nothing is ever answered. */
  private readonly answers = inject(ScannedActionsSubject, { optional: true });

  protected postId = '';
  editingCommentId: string | null = null;
  private commentText = '';
  private editText = '';
  /** What the comment being edited said when its editor opened. */
  private editOriginal = '';
  /** An edit draft older than the comment as it now is: shown, not put in the editor. */
  olderEdit: string | null = null;
  /** A new comment that was sent from this box and never answered. */
  private unanswered: TypedComment['sent'];
  private account: string | null = null;
  private shown: ForumPostDetail | null = null;
  /** What is on its way to the server, from the store: it outlives this page. */
  sending: { comments: readonly string[]; edits: readonly string[] } = { comments: [], edits: [] };

  get commentDraft(): string {
    return this.commentText;
  }
  set commentDraft(text: string) {
    this.commentText = text;
    // While it is on its way the mark stays; typing after that means the reader has seen it.
    const onItsWay = this.sending.comments.includes(this.postId);
    const sent = onItsWay ? readComment(this.drafts, 'comment', this.postId)?.sent : undefined;
    if (!onItsWay) this.unanswered = undefined;
    keepComment(this.drafts, 'comment', this.postId, { text, sent });
  }

  get editDraft(): string {
    return this.editText;
  }
  set editDraft(text: string) {
    this.editText = text;
    const id = this.editingCommentId;
    if (!id) return;
    const sent = this.savingEdit() ? readComment(this.drafts, 'comment-edit', id)?.sent : undefined;
    const unchanged = text === this.editOriginal && !sent;
    keepComment(this.drafts, 'comment-edit', id, {
      text: unchanged ? '' : text,
      began: this.editOriginal,
      sent,
    });
  }

  /** Whether the box holds text that was sent and may have arrived. */
  maybePosted(): boolean {
    return (
      !!this.unanswered && !!this.commentText.trim() && !this.sending.comments.includes(this.postId)
    );
  }

  protected followSends(until: Observable<unknown>): void {
    this.sends
      .select(selectForumSending)
      .pipe(takeUntil(until))
      .subscribe((sending) => {
        this.sending = sending;
        // A send that ended has had its mark cleared, unless nothing answered it.
        this.unanswered = readComment(this.drafts, 'comment', this.postId)?.sent;
        this.view.markForCheck();
      });
    this.sends
      .select(selectUsername)
      .pipe(takeUntil(until))
      .subscribe((account) => (this.account = account));
    this.sends
      .select(selectActiveForumPost)
      .pipe(takeUntil(until))
      .subscribe((post) => {
        this.shown = post;
        this.lookForIt();
      });
    this.answers?.pipe(takeUntil(until)).subscribe((action) => {
      if (action.type === ForumActions.addCommentSuccess.type)
        this.commentAccepted(action as AddedComment);
      else if (action.type === ForumActions.updateCommentSuccess.type)
        this.editAccepted((action as UpdatedComment).comment);
    });
  }

  /**
   * Empties both boxes, and leaves the drafts: another post, or another account, must not
   * see what was typed.
   */
  protected forgetTyped(): void {
    this.commentText = '';
    this.unanswered = undefined;
    this.cancelEdit();
  }

  /** Puts back what this account had typed under this post and not sent. */
  protected restoreTyped(): void {
    const draft = readComment(this.drafts, 'comment', this.postId);
    this.commentText = draft?.text ?? '';
    this.unanswered = draft?.sent;
    this.lookForIt();
  }

  /**
   * Drops an unanswered send's text once the post's comments hold it. Run for every page of
   * comments that loads, since a new comment is on the last one.
   */
  private lookForIt(): void {
    const post = this.shown;
    const sent = this.unanswered;
    if (!sent || post?.id !== this.postId || this.sending.comments.includes(post.id)) return;
    if (!hasArrived(post.comments, this.account ?? '', sent)) return;
    settleSent(this.drafts, 'comment', post.id, sent.text);
    this.commentText = draftAfterSend(this.commentText, sent.text);
    this.unanswered = undefined;
    this.view.markForCheck();
  }

  /** Another tab of this account posted the text this box still holds. */
  @HostListener('window:storage', ['$event'])
  otherTabChanged(event: StorageEvent): void {
    if (event.key !== this.drafts.key('comment', this.postId)) return;
    const posted = postedByOtherTab(event.newValue);
    if (posted === null || this.commentText.trim() !== posted) return;
    this.commentText = '';
    this.unanswered = undefined;
    this.view.markForCheck();
  }

  submitComment(postId: string): void {
    const content = this.commentDraft.trim();
    if (!content || this.sending.comments.includes(postId)) return;
    this.unanswered = undefined;
    this.sends.dispatch(ForumActions.addComment({ postId, content }));
  }

  startEdit(comment: ForumComment): void {
    // The open editor keeps what is in it: on its own Edit, and while it is being saved.
    if (comment.id === this.editingCommentId || this.savingEdit()) return;
    this.editOriginal = comment.content;
    this.editingCommentId = comment.id;
    this.editText = comment.content;
    this.olderEdit = null;
    const draft = readComment(this.drafts, 'comment-edit', comment.id);
    if (!draft) return;
    // Saved after all, though nothing said so.
    if (draft.text.trim() === comment.content) this.drafts.remove('comment-edit', comment.id);
    else if ([draft.began, draft.sent?.text].includes(comment.content)) this.editText = draft.text;
    else this.olderEdit = draft.text || null;
  }

  savingEdit(): boolean {
    return this.editingCommentId !== null && this.sending.edits.includes(this.editingCommentId);
  }

  cancelEdit(): void {
    this.editingCommentId = null;
    this.editText = '';
    this.olderEdit = null;
  }

  /** The reader's own Cancel: the text is not wanted any more. */
  discardEdit(): void {
    if (this.editingCommentId) this.drafts.remove('comment-edit', this.editingCommentId);
    this.cancelEdit();
  }

  submitEdit(postId: string, commentId: string): void {
    const content = this.editDraft.trim();
    if (!content || this.savingEdit()) return;
    // From here the draft is what is being sent; an older one shown beneath is let go.
    keepComment(this.drafts, 'comment-edit', commentId, {
      text: content,
      began: this.editOriginal,
    });
    this.olderEdit = null;
    this.sends.dispatch(ForumActions.updateComment({ postId, commentId, content }));
  }

  /** The server took a comment: its text leaves the box, if it is this post's. */
  private commentAccepted({ postId, comment }: AddedComment): void {
    if (postId !== this.postId) return;
    this.commentDraft = draftAfterSend(this.commentDraft, comment.content);
    this.view.markForCheck();
  }

  /**
   * The server took an edit: the editor closes and focus goes back to that comment's Edit,
   * unless more was typed meanwhile.
   */
  private editAccepted(comment: ForumComment): void {
    if (comment.id !== this.editingCommentId) return;
    if (this.editDraft.trim() !== comment.content) {
      // What is typed from here on is an edit of the saved text.
      this.editOriginal = comment.content;
      return;
    }
    const host = this.element.nativeElement;
    const inEditor = !!host.querySelector('.comment-edit')?.contains(document.activeElement);
    this.cancelEdit();
    this.view.markForCheck();
    if (inEditor)
      setTimeout(() =>
        host
          .querySelector<HTMLElement>(`[data-comment="${comment.id}"] .comment-action-btn`)
          ?.focus(),
      );
  }
}
