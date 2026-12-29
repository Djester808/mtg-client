import { OwnerDraftsService } from '../services/owner-drafts.service';

/** A new comment's draft is filed under its post, an edit's under its comment. */
export type CommentDraft = 'comment' | 'comment-edit';

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 20000;

/** The signed-in account's unsent text, if it left any. */
export function readComment(
  drafts: OwnerDraftsService,
  scope: CommentDraft,
  id: string,
): string | null {
  return drafts.read(scope, id, isText);
}

/** Keeps `text` for the signed-in account; an empty one is no draft. */
export function keepComment(
  drafts: OwnerDraftsService,
  scope: CommentDraft,
  id: string,
  text: string,
): void {
  if (text.trim()) drafts.write(scope, id, text);
  else drafts.remove(scope, id);
}

/**
 * What stays in a box once the server has accepted `sent` from it. The box stays open while the
 * request runs, so it can hold more by then: words added after the sent text on a new line or
 * after a space are kept, and a text rewritten in any other way is kept whole (MtgEngine#1090).
 */
export function draftAfterSend(draft: string, sent: string): string {
  const typed = draft.trimStart();
  if (typed.trimEnd() === sent) return '';
  const rest = typed.slice(sent.length);
  return typed.startsWith(sent) && /^\s/.test(rest) ? rest.trimStart() : draft;
}
