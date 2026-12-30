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
 * | changed elsewhere | emptied if another tab posts       | shown beneath the editor; Cancel  |
 * |                   | exactly this text                  | keeps it, Save lets it go         |
 * | deleted           | gone with its post                 | gone with its comment or post     |
 *
 * The tab that sent a new comment also keeps what went in memory: another tab's typing clears
 * the stored mark, and only the sender's memory outlives that.
 *
 * "No answer" is a lost connection, a 502, a 504, a reload or a sign-out. A send made while the
 * browser is offline is not marked. "Deleted" is this reader's own delete.
 */
export type CommentDraft = 'comment' | 'comment-edit';

export interface TypedComment {
  text: string;
  /** What an edited comment said when the edit began. */
  began?: string;
  /** Edits on other pages still belong to the post when it is deleted. */
  postId?: string;
  /** A send that was started and never answered: what went, and when. */
  sent?: {
    text: string;
    at: number;
    /** The stored text was another tab's when the send began: acceptance must not cut it. */
    apart?: boolean;
  };
}

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 20000;

function isTyped(value: unknown): value is TypedComment {
  const typed = value as TypedComment | null;
  return (
    isText(typed?.text) &&
    (typed.postId === undefined || isText(typed.postId)) &&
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

type Sent = NonNullable<TypedComment['sent']> & {
  /** This tab's own older draft, still in the slot as the send began: storage had been full. */
  stale?: string;
};

/**
 * The new comments this tab itself sent and has not heard the end of. The stored draft is one
 * slot for every tab, and can be full, so the sending tab does not ask it (MtgEngine#1090).
 */
const tabSends = new WeakMap<OwnerDraftsService, Map<string, Sent>>();

/** The last text this tab itself got into each post's slot. */
const tabStored = new WeakMap<OwnerDraftsService, Map<string, string>>();

/** The slot's text is this tab's own: a box put it back, or an accepted send left it. */
export function adoptStored(drafts: OwnerDraftsService, id: string, text: string): void {
  const key = drafts.key('comment', id);
  if (key) tabStored.set(drafts, (tabStored.get(drafts) ?? new Map()).set(key, text));
}

/** Called after a box has kept its own text; a write that failed stored nothing. */
export function rememberStored(drafts: OwnerDraftsService, id: string, text: string): void {
  const key = drafts.key('comment', id);
  if (!key || !drafts.saved()) return;
  adoptStored(drafts, id, text);
  // What is typed during a send is newer than the send, not an old draft.
  delete tabSends.get(drafts)?.get(key)?.stale;
}

export function ownSend(drafts: OwnerDraftsService, id: string): Sent | undefined {
  const key = drafts.key('comment', id);
  return key ? tabSends.get(drafts)?.get(key) : undefined;
}

export function forgetOwnSend(drafts: OwnerDraftsService, id: string): void {
  const key = drafts.key('comment', id);
  if (key) tabSends.get(drafts)?.delete(key);
}

export function markSent(
  drafts: OwnerDraftsService,
  scope: CommentDraft,
  id: string,
  text: string,
): void {
  const draft = readComment(drafts, scope, id) ?? { text };
  const key = scope === 'comment' ? drafts.key(scope, id) : null;
  const differs = !!key && draft.text.trim() !== text;
  const mine = !!key && tabStored.get(drafts)?.get(key) === draft.text;
  // Another tab may already have replaced this box's text before Post was pressed. The send is
  // still marked, so that an unanswered one still warns.
  const sent = { text, at: Date.now(), apart: differs && !mine };
  keepComment(drafts, scope, id, { ...draft, sent });
  if (!key) return;
  const own = { ...sent, stale: differs && mine ? draft.text : undefined };
  tabSends.set(drafts, (tabSends.get(drafts) ?? new Map()).set(key, own));
}

/** The server answered that the send failed. */
export function clearSent(drafts: OwnerDraftsService, scope: CommentDraft, id: string): void {
  if (scope === 'comment') forgetOwnSend(drafts, id);
  const draft = readComment(drafts, scope, id);
  if (!draft) return;
  if (scope === 'comment-edit' && draft.text.trim() === draft.began) drafts.remove(scope, id);
  else keepComment(drafts, scope, id, { ...draft, sent: undefined });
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
    const own = ownSend(drafts, id);
    forgetOwnSend(drafts, id);
    // The slot still holds this tab's own older draft: what went replaces it. Removing needs
    // no room. Anything else in the slot is another tab's, and stays.
    if (own?.text === sent && own.stale !== undefined && draft?.text === own.stale) {
      drafts.write(scope, id, { text: '', posted: sent });
      drafts.remove(scope, id);
      return;
    }
    // Only typing in the sending box carries its mark. Never strip a shared prefix
    // from another tab's independent draft.
    if (draft?.sent && draft.sent.text !== sent) return;
    if (draft && !draft.sent && draft.text.trim() !== sent) return;
    const text = draft?.sent?.apart ? draft.text : draftAfterSend(draft?.text ?? '', sent);
    // Other tabs hear that it was posted from this write; nothing else says so.
    drafts.write(scope, id, { text, posted: sent });
    keepComment(drafts, scope, id, { text });
    // Only what the slot really holds now: with full storage the write may have failed.
    if (own && !draft?.sent?.apart && (readComment(drafts, scope, id)?.text ?? '') === text)
      adoptStored(drafts, id, text);
  } else if (draft) {
    const text = draft.text.trim() === sent ? '' : draft.text;
    keepComment(drafts, scope, id, { ...draft, text, began: sent, sent: undefined });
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

/**
 * A refusal removes the mark but leaves the text. A delayed event for an earlier
 * attempt must not dismiss a warning for a later one.
 */
export function answeredInOtherTab(
  event: StorageEvent,
  sent: NonNullable<TypedComment['sent']>,
): boolean {
  try {
    const before: unknown = JSON.parse(event.oldValue ?? 'null');
    const after: unknown = JSON.parse(event.newValue ?? 'null');
    return (
      isTyped(before) &&
      before.sent?.at === sent.at &&
      before.sent.text === sent.text &&
      isTyped(after) &&
      !after.sent &&
      after.text === before.text
    );
  } catch {
    return false;
  }
}

/** Older edit drafts have no post id. The loaded comments identify those we can remove. */
export function removePostDrafts(
  drafts: OwnerDraftsService,
  postId: string,
  comments: readonly { id: string }[],
): void {
  forgetOwnSend(drafts, postId);
  drafts.remove('comment', postId);
  for (const comment of comments) drafts.remove('comment-edit', comment.id);
  const prefix = drafts.key('comment-edit', '');
  if (!prefix) return;
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      if (readComment(drafts, 'comment-edit', id)?.postId === postId)
        drafts.remove('comment-edit', id);
    }
  } catch {
    drafts.saved.set(false);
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
