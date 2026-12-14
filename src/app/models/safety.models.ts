/**
 * Reporting, hiding and blocking (MtgEngine#139). Mirrors the API's ContentSafetyDtos; the C#
 * side is the definition. No response names a reporter or a blocker.
 */
export type ContentKind = 'Post' | 'Comment' | 'Profile';

export type ReportReason = 'Spam' | 'Harassment' | 'Hate' | 'Explicit' | 'Other';

/** The reasons a member can pick, in the order the report dialog lists them. */
export const REPORT_REASONS: readonly { value: ReportReason; label: string; hint: string }[] = [
  { value: 'Spam', label: 'Spam', hint: 'Ads, scams or the same thing posted over and over' },
  { value: 'Harassment', label: 'Harassment', hint: 'Insults, threats or targeting a person' },
  { value: 'Hate', label: 'Hate', hint: 'Attacks on a group of people' },
  { value: 'Explicit', label: 'Explicit content', hint: 'Sexual or graphic material' },
  { value: 'Other', label: 'Something else', hint: 'Tell the moderators in the note' },
];

/** Longest note the API accepts on a report. */
export const REPORT_NOTE_MAX = 500;

export interface ReportContentRequest {
  kind: ContentKind;
  /** A post or comment id; for a profile, the username. */
  targetId: string;
  reason: ReportReason;
  note: string | null;
}

export interface BlockedUser {
  username: string;
  blockedAt: string;
}

export interface HiddenContent {
  kind: Exclude<ContentKind, 'Profile'>;
  id: string;
  postId: string;
  authorUsername: string;
  excerpt: string;
  hiddenAt: string;
}
