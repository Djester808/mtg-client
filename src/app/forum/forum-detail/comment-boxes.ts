import { ChangeDetectorRef, Directive, ElementRef, inject } from '@angular/core';
import { ScannedActionsSubject, Store } from '@ngrx/store';
import { Observable, takeUntil } from 'rxjs';
import { AppState } from '../../store';
import { ForumActions } from '../../store/forum/forum.actions';
import { selectForumSending } from '../../store/forum/forum.selectors';
import { ForumComment } from '../../models/forum.models';
import { OwnerDraftsService } from '../../services/owner-drafts.service';
import { draftAfterSend, keepComment, readComment } from '../../utils/draft-after-send';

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
  /** What is on its way to the server, from the store: it outlives this page. */
  sending: { comments: readonly string[]; edits: readonly string[] } = { comments: [], edits: [] };

  get commentDraft(): string {
    return this.commentText;
  }
  set commentDraft(text: string) {
    this.commentText = text;
    keepComment(this.drafts, 'comment', this.postId, text);
  }

  get editDraft(): string {
    return this.editText;
  }
  set editDraft(text: string) {
    this.editText = text;
    if (this.editingCommentId)
      keepComment(
        this.drafts,
        'comment-edit',
        this.editingCommentId,
        text === this.editOriginal ? '' : text,
      );
  }

  protected followSends(until: Observable<unknown>): void {
    this.sends
      .select(selectForumSending)
      .pipe(takeUntil(until))
      .subscribe((sending) => {
        this.sending = sending;
        this.view.markForCheck();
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
    this.cancelEdit();
  }

  /** Puts back what this account had typed under this post and not sent. */
  protected restoreTyped(): void {
    this.commentText = readComment(this.drafts, 'comment', this.postId) ?? '';
  }

  submitComment(postId: string): void {
    const content = this.commentDraft.trim();
    if (!content || this.sending.comments.includes(postId)) return;
    this.sends.dispatch(ForumActions.addComment({ postId, content }));
  }

  startEdit(comment: ForumComment): void {
    // The open editor keeps what is in it: on its own Edit, and while it is being saved.
    if (comment.id === this.editingCommentId || this.savingEdit()) return;
    this.editOriginal = comment.content;
    this.editingCommentId = comment.id;
    this.editText = readComment(this.drafts, 'comment-edit', comment.id) ?? comment.content;
  }

  savingEdit(): boolean {
    return this.editingCommentId !== null && this.sending.edits.includes(this.editingCommentId);
  }

  cancelEdit(): void {
    this.editingCommentId = null;
    this.editText = '';
  }

  /** The reader's own Cancel: the text is not wanted any more. */
  discardEdit(): void {
    if (this.editingCommentId) this.drafts.remove('comment-edit', this.editingCommentId);
    this.cancelEdit();
  }

  submitEdit(postId: string, commentId: string): void {
    const content = this.editDraft.trim();
    if (!content || this.savingEdit()) return;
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
    if (comment.id !== this.editingCommentId || this.editDraft.trim() !== comment.content) return;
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
