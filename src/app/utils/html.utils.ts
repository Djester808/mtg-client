/**
 * Escapes text for use anywhere in HTML: element content and quoted attribute values.
 *
 * The pipes that render card and user text build HTML strings and hand them to
 * `bypassSecurityTrustHtml`, so this is the only thing standing between a forum post and
 * the page. It used to escape only `& < >`, which is enough for element content but not
 * for a value inside `class="…"` — a quote closed the attribute (issue #23).
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
