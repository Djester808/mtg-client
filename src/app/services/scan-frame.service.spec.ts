import { ScanFrameService } from './scan-frame.service';

describe('ScanFrameService', () => {
  const service = new ScanFrameService();
  const videos: HTMLVideoElement[] = [];

  /** A real video element playing a canvas of the given size, as a camera would. */
  async function camera(width: number, height: number): Promise<HTMLVideoElement> {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#3366cc';
    ctx.fillRect(0, 0, width, height);

    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = canvas.captureStream();
    await video.play();
    // A frame has to be drawn after the stream starts before the video has a size.
    ctx.fillRect(0, 0, width, height);
    while (!video.videoWidth) await new Promise((r) => setTimeout(r, 10));
    videos.push(video);
    return video;
  }

  /** Decodes an uploaded frame back into an image, the way the API's sniffer reads it. */
  function decode(base64: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = `data:image/jpeg;base64,${base64}`;
    });
  }

  afterEach(() => {
    for (const v of videos.splice(0)) {
      (v.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
    }
  });

  it('shrinks a camera frame past the cap to the cap on its longest edge, as a JPEG', async () => {
    const frame = await service.capture(await camera(3000, 2000));

    const bytes = atob(frame);
    // JPEG's start-of-image marker, which is what the API sniffs.
    expect(bytes.charCodeAt(0)).toBe(0xff);
    expect(bytes.charCodeAt(1)).toBe(0xd8);
    // The API's caps (CardScanImage.cs) as literals: a client over either is a 413.
    expect(bytes.length).toBeLessThanOrEqual(1_048_576);

    const image = await decode(frame);
    expect(image.naturalWidth).toBe(1568);
    expect(image.naturalHeight).toBe(1045);
  });

  it('sends a frame already inside the cap at its own size', async () => {
    const image = await decode(await service.capture(await camera(640, 480)));

    expect(image.naturalWidth).toBe(640);
    expect(image.naturalHeight).toBe(480);
  });

  it('refuses to send a frame before the camera has a picture', async () => {
    const video = document.createElement('video');

    await expectAsync(service.capture(video)).toBeRejectedWithError(
      'The camera has no picture yet.',
    );
  });
});
