import { OwnerDraftsService } from '../services/owner-drafts.service';

/**
 * A new comment's draft is filed under its post, an edit's under its comment. A draft is what is
 * in the box. Its life (MtgEngine#1090):
 *
 * | What happens      | New comment                        | Edit of a comment                 |
 * |-------------------|------------------------------------|-----------------------------------|
 * | typed             | the box's text                     | the box's text; none if unchanged |
 * | sent              | marked with what went, and when    | becomes what went, and is marked  |
 * | accepted          | keeps what was typed after it      | gone if it is what went           |
 * | refused           | mark cleared                       | mark cleared                      |
 * | no answer         | mark stays: warn, or drop if found | dropped if the comment now says it |
 * | changed elsewhere | emptied if another tab posts       | shown beneath the editor until    |
 * |                   | exactly this text                  | Save or Cancel; typing replaces it|
 * | deleted           | gone with its post                 | gone with its comment             |
 *
 * "No answer" is a lost connection, a 502, a 504, a reload or a sign-out. A send made while the
 * browser is offline is not marked. "Deleted" is this reader's own delete.
 */
export type CommentDraft = 'comment' | 'comment-edit';

export interface TypedComment {
  text: string;
  /** What an edited comment said when the edit began. */
  began?: string;
  /** A send that was started and never answered: what went, and when. */
  sent?: { text: string; at: number };
}

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 20000;

function isTyped(value: unknown): value is TypedComment {
  const typed = value as TypedComment | null;
  return (
    isText(typed?.text) &&
    (typed.began === undefined || isText(typed.began)) &&
    (typed.sent === undefined || (isText(typed.sent?.text) && Number.isFinite(typed.sent.at)))
  );
}

/** The signed-in account's unsent text, if it left any. */
export function readComment(
  drafts: OwnerDraftsService,
  scope: CommentDraft,
  id: string,
): TypedComment | null {
  return drafts.read(scope, id, isTyped);
}

/** Keeps a draft for the signed-in account; an empty one with no send behind it is none. */
export function keepComment(
  drafts: OwnerDraftsService,
  scope: CommentDraft,
  id: string,
  typed: TypedComment,
): void {
  if (typed.text.trim() || typed.sent) drafts.write(scope, id, typed);
  else drafts.remove(scope, id);
}

export function markSent(
  drafts: OwnerDraftsService,
  scope: CommentDraft,
  id: string,
  text: string,
): void {
  const draft = readComment(drafts, scope, id) ?? { text };
  keepComment(drafts, scope, id, { ...draft, sent: { text, at: Date.now() } });
}

/** The server answered that the send failed. */
export function clearSent(drafts: OwnerDraftsService, scope: CommentDraft, id: string): void {
  const draft = readComment(drafts, scope, id);
  if (draft) keepComment(drafts, scope, id, { ...draft, sent: undefined });
}

/**
 * The server has `sent`. A new comment's draft keeps only what was typed after it. An edit's
 * draft is the whole comment, so it goes only when it is what was sent, and else stays whole.
 */
export function settleSent(
  drafts: OwnerDraftsService,
  scope: CommentDraft,
  id: string,
  sent: string,
): void {
  const draft = readComment(drafts, scope, id);
  if (scope === 'comment') {
    const text = draftAfterSend(draft?.text ?? '', sent);
    // Other tabs hear that it was posted from this write; nothing else says so.
    drafts.write(scope, id, { text, posted: sent });
    keepComment(drafts, scope, id, { text });
  } else if (draft) {
    const text = draft.text.trim() === sent ? '' : draft.text;
    keepComment(drafts, scope, id, { text, began: sent });
  }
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

/** What another tab says it has just posted, if this write of the draft says so. */
export function postedByOtherTab(written: string | null): string | null {
  try {
    const posted: unknown = JSON.parse(written ?? 'null')?.posted;
    return isText(posted) ? posted : null;
  } catch {
    return null;
  }
}

/** How far the browser's clock may run ahead of the server's. */
const CLOCK_SLACK_MS = 10 * 60_000;

/** Whether `comments` hold the unanswered send: this account's, same text, made since. */
export function hasArrived(
  comments: readonly { authorUsername: string; content: string; createdAt: string }[],
  account: string,
  sent: { text: string; at: number },
): boolean {
  return comments.some(
    (c) =>
      c.authorUsername === account &&
      c.content === sent.text &&
      Date.parse(c.createdAt) >= sent.at - CLOCK_SLACK_MS,
  );
}
