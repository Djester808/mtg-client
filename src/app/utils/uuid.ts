/**
 * A random version-4 UUID, on any origin.
 *
 * `crypto.randomUUID()` exists only in a secure context (HTTPS or localhost). The app is
 * tested on a real phone over plain http on the LAN, where it is undefined, and calling it
 * there threw inside the life counter's constructor and left the page blank.
 * `crypto.getRandomValues()` is available on every origin, so this builds the UUID from it
 * (RFC 9562 section 5.4: version nibble 4, variant bits 10). The version nibble also means
 * the result is never the nil UUID, which the API rejects as `Guid.Empty`.
 *
 * Use this instead of calling `crypto.randomUUID()` directly.
 */
export function randomUuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
