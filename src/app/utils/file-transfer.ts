import { HttpResponse } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';

/**
 * Getting a server file to the person: saved as a download, or put on the clipboard. Shared by
 * every export (collections, decks) so the two do not drift.
 */

/**
 * Fetches one server file and saves it under the name its Content-Disposition gives, or
 * `fallback`; resolves to the name it was saved as. A failed request rejects and saves nothing.
 */
export async function downloadFile(
  request: Observable<HttpResponse<Blob>>,
  fallback: string,
): Promise<string> {
  const response = await firstValueFrom(request);
  const name = fileNameFrom(response.headers.get('Content-Disposition'), fallback);
  saveBlob(response.body ?? new Blob([]), name);
  return name;
}

/** Saves a blob as a download named `fileName`. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // The browser has read the URL once the click has run; release it after.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * The file name a Content-Disposition header gives, preferring the RFC 6266 `filename*`
 * (UTF-8, percent-encoded) over the plain `filename`; `fallback` when it names none.
 */
export function fileNameFrom(disposition: string | null, fallback: string): string {
  const header = disposition ?? '';
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  const decoded = encoded ? decodeOrNull(encoded[1].trim()) : null;
  if (decoded) return decoded;
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
  return plain ? plain[1].trim() : fallback;
}

/** A percent-encoded value decoded, or null when an escape is malformed. */
function decodeOrNull(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/**
 * Puts text that is still being fetched on the clipboard.
 *
 * Safari (and so every iPhone browser) only lets a page write to the clipboard during the tap
 * that asked for it, and the tap is over by the time a request answers. A ClipboardItem built
 * from a promise is written during the tap and filled when the promise resolves, so it works
 * there; writeText after the fetch is the fallback where ClipboardItem is missing.
 */
export async function copyText(
  text: Promise<string>,
  clipboard: Clipboard = navigator.clipboard,
): Promise<void> {
  if (typeof ClipboardItem !== 'undefined' && clipboard.write) {
    const blob = text.then((value) => new Blob([value], { type: 'text/plain' }));
    // A failed fetch is reported once, through `text` below; the browser may not observe the
    // copy of the rejection it was handed, which would otherwise surface as uncaught.
    blob.catch(() => undefined);
    await Promise.all([clipboard.write([new ClipboardItem({ 'text/plain': blob })]), text]);
    return;
  }
  await clipboard.writeText(await text);
}
