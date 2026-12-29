import { ChangeDetectorRef, Directive, ElementRef, inject } from '@angular/core';
import { ScannedActionsSubject, Store } from '@ngrx/store';
import { Observable, takeUntil } from 'rxjs';
import { AppState } from '../../store';
import { ForumActions } from '../../store/forum/forum.actions';
import { selectForumSending } from '../../store/forum/forum.selectors';
import { ForumComment } from '../../models/forum.models';
import { draftAfterSend } from './draft-after-send';

type AddedComment = ReturnType<typeof ForumActions.addCommentSuccess>;
type UpdatedComment = ReturnType<typeof ForumActions.updateCommentSuccess>;

/**
 * The two boxes a reader types a comment into, new and edit. Each keeps its text until the
 * server has accepted it (MtgEngine#1090).
 */
@Directive()
export abstract class CommentBoxes {
  private readonly sends = inject<Store<AppState>>(Store);
  private readonly view = inject(ChangeDetectorRef);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Absent under a mock store, where nothing is ever answered. */
  private readonly answers = inject(ScannedActionsSubject, { optional: true });

  protected postId = '';
  commentDraft = '';
  editingCommentId: string | null = null;
  editDraft = '';
  /** What is on its way to the server, from the store: it outlives this page. */
  sending: { comments: readonly string[]; edits: readonly string[] } = { comments: [], edits: [] };
  /** The text this page sent from each box and is waiting to hear about. */
  private sentComment: string | null = null;
  private sentEdit: string | null = null;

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
        this.commentAccepted((action as AddedComment).postId);
      else if (action.type === ForumActions.updateCommentSuccess.type)
        this.editAccepted((action as UpdatedComment).comment.id);
    });
  }

  /** Empties both boxes: another post, or another account, must not see what was typed. */
  protected forgetTyped(): void {
    this.commentDraft = '';
    this.sentComment = null;
    this.cancelEdit();
  }

  submitComment(postId: string): void {
    const content = this.commentDraft.trim();
    if (!content || this.sending.comments.includes(postId)) return;
    this.sentComment = content;
    this.sends.dispatch(ForumActions.addComment({ postId, content }));
  }

  startEdit(comment: ForumComment): void {
    // The open editor holds its text until the server has it.
    if (this.savingEdit()) return;
    this.sentEdit = null;
    this.editingCommentId = comment.id;
    this.editDraft = comment.content;
  }

  savingEdit(): boolean {
    return this.editingCommentId !== null && this.sending.edits.includes(this.editingCommentId);
  }

  cancelEdit(): void {
    this.sentEdit = null;
    this.editingCommentId = null;
    this.editDraft = '';
  }

  submitEdit(postId: string, commentId: string): void {
    const content = this.editDraft.trim();
    if (!content || this.savingEdit()) return;
    this.sentEdit = content;
    this.sends.dispatch(ForumActions.updateComment({ postId, commentId, content }));
  }

  /** The server took a comment: empty the box it came from, if this page sent it. */
  private commentAccepted(postId: string): void {
    if (postId !== this.postId || this.sentComment === null) return;
    this.commentDraft = draftAfterSend(this.commentDraft, this.sentComment);
    this.sentComment = null;
    this.view.markForCheck();
  }

  /**
   * The server took an edit: the editor closes and focus goes back to that comment's Edit,
   * unless more was typed meanwhile.
   */
  private editAccepted(commentId: string): void {
    if (commentId !== this.editingCommentId || this.sentEdit !== this.editDraft.trim()) return;
    const host = this.element.nativeElement;
    const inEditor = !!host.querySelector('.comment-edit')?.contains(document.activeElement);
    this.cancelEdit();
    this.view.markForCheck();
    if (inEditor)
      setTimeout(() =>
        host
          .querySelector<HTMLElement>(`[data-comment="${commentId}"] .comment-action-btn`)
          ?.focus(),
      );
  }
}
