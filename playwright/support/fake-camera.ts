/** A card-shaped bright rectangle on a dark field, which the scanner's edge detector tracks. */
export function fakeCamera() {
  const camera = () => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 360;
    const g = c.getContext('2d')!;
    const draw = () => {
      g.fillStyle = '#101010';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#f4f0e6';
      g.fillRect(250, 50, 140, 196);
    };
    draw();
    setInterval(draw, 100);
    return Promise.resolve(c.captureStream(30));
  };
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: camera } });
}
