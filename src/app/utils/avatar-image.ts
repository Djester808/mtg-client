/**
 * Preparing a chosen photo for somewhere small: downscale it, flatten it, and encode it
 * under a byte cap.
 *
 * A phone camera roll image is 3–12 MB and 4000px on its longest edge; an avatar renders at
 * 96px and a life-counter backdrop at a few hundred. Keeping the original would spend a
 * user's data allowance on pixels that are thrown away — so the shrink happens here, where
 * the picture already is.
 *
 * Three callers, and the destination is the only thing that differs between them. The avatar
 * goes to the server, which refuses anything over its own cap; the life counter's backdrop
 * goes to localStorage, which has a few megabytes for the whole table; a card scanner frame
 * goes to the vision model, which bills by the pixel. All want exactly this, so it takes its
 * limits as arguments and belongs to none of them.
 *
 * None of this is a security control. The server re-sniffs the bytes it receives
 * (`AvatarImage.cs`, `CardScanImage.cs`) because anything sent from a browser can be sent by
 * something else.
 */

/** Scales `width`×`height` down to fit inside a `max` square, never up. */
export function fitWithin(
  width: number,
  height: number,
  max: number,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max || longest === 0) return { width, height };

  const scale = max / longest;
  // Round, then floor at 1: a very wide, very short image would otherwise scale its short
  // edge to 0 and produce a canvas that cannot be drawn to.
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Quality ladder for the JPEG re-encode, tried in order until one fits the byte cap. */
const QUALITY_STEPS = [0.9, 0.8, 0.7, 0.55, 0.4];

export interface PreparedImage {
  blob: Blob;
  width: number;
  height: number;
}

/**
 * Loads an image file, scales it into `maxDimension`, and encodes it as JPEG under
 * `maxBytes`.
 *
 * Rejects with a message written for the user — the caller shows it as-is.
 */
export async function prepareImage(
  file: File,
  maxDimension: number,
  maxBytes: number,
): Promise<PreparedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Choose an image file.');
  }

  const source = await loadImage(file);
  try {
    return await encodeWithin(source.image, source.width, source.height, maxDimension, maxBytes);
  } finally {
    source.release();
  }
}

/**
 * Scales anything a canvas can draw (a loaded photo, a camera's video frame) into
 * `maxDimension`, and encodes it as JPEG under `maxBytes`. `width`×`height` is the source's own
 * size: an image's natural size, a video's frame size.
 *
 * Rejects with a message written for the user — the caller shows it as-is.
 */
export async function encodeWithin(
  image: CanvasImageSource,
  width: number,
  height: number,
  maxDimension: number,
  maxBytes: number,
): Promise<PreparedImage> {
  const size = fitWithin(width, height, maxDimension);

  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not process the image.');

  // Flatten onto an opaque ground first. JPEG has no alpha, and a transparent PNG encoded
  // straight to JPEG gets black wherever it was see-through — which is most of a cut-out
  // avatar.
  ctx.fillStyle = '#14120e';
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(image, 0, 0, size.width, size.height);

  for (const quality of QUALITY_STEPS) {
    const blob = await toBlob(canvas, quality);
    if (blob && blob.size <= maxBytes) {
      return { blob, width: size.width, height: size.height };
    }
  }

  // Every quality step still too big means the source is pathological (a huge photograph
  // of noise). Saying so beats uploading something the server will only reject.
  throw new Error('That image is too detailed to shrink. Try a smaller crop.');
}

interface LoadedImage {
  image: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

function loadImage(file: File): Promise<LoadedImage> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () =>
      resolve({
        image,
        width: image.naturalWidth,
        height: image.naturalHeight,
        release: () => URL.revokeObjectURL(url),
      });

    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That file could not be read as an image.'));
    };

    image.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}
