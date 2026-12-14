import { Injectable } from '@angular/core';
import { encodeWithin } from '../utils/avatar-image';

/**
 * The card scanner's caps, mirrored from the API's `CardScanImage.cs`, which refuses a frame
 * past either with a 413. The vision model bills by the pixel and reads a card's name far
 * below a camera's native resolution, so a frame is shrunk to these before it is sent.
 */
const CARD_SCAN_MAX_DIMENSION = 1568;
const CARD_SCAN_MAX_BYTES = 1024 * 1024;

/** Turns what the camera is showing into the frame the card scanner uploads. */
@Injectable({ providedIn: 'root' })
export class ScanFrameService {
  /**
   * The video's current frame, scaled into the scanner's caps and JPEG-encoded, as base64.
   *
   * Rejects with a message written for the user.
   */
  async capture(video: HTMLVideoElement): Promise<string> {
    // A video has a frame size once its first frame arrives: both edges at once, or neither.
    if (!video.videoWidth) {
      throw new Error('The camera has no picture yet.');
    }

    const frame = await encodeWithin(
      video,
      video.videoWidth,
      video.videoHeight,
      CARD_SCAN_MAX_DIMENSION,
      CARD_SCAN_MAX_BYTES,
    );
    return toBase64(frame.blob);
  }
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]);
    // An in-memory blob does not fail to read in practice; this is here so the promise can
    // never be left pending if a browser ever does.
    reader.onerror = () => reject(new Error('The camera frame could not be read.'));
    reader.readAsDataURL(blob);
  });
}
