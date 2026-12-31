import { coverArt } from './cover-art';

const host = 'https://cards.scryfall.io/';
const query = '?v=123&ref=/normal/front/file.png#face';

describe('coverArt', () => {
  it('turns every scan kind of either face into the art crop of the same printing', () => {
    for (const face of ['front', 'back']) {
      const path = '/' + face + '/a/b/card';
      const art = host + 'art_crop' + path + '.jpg' + query;
      for (const kind of ['small', 'normal', 'large', 'png', 'border_crop', 'art_crop']) {
        const url = host + kind + path + (kind === 'png' ? '.png' : '.jpg') + query;
        expect(coverArt(url)).withContext(url).toBe(art);
      }
    }
    expect(coverArt('http://cards.scryfall.io/normal/front/a.jpg')).toBe(
      'http://cards.scryfall.io/art_crop/front/a.jpg',
    );
  });

  it('leaves an uploaded, unknown or data address as it is', () => {
    for (const url of [
      'data:image/png;base64,AA==',
      '/uploads/normal/front/file.jpg',
      'https://uploads.example/normal/front/file.jpg',
      'https://cards.scryfall.io.example/normal/front/file.jpg',
      'https://proxy.example/?u=' + host + 'normal/front/file.jpg',
      host + 'uploads/normal/front/file.jpg',
      host + 'normal/other/file.jpg',
      host + 'normal/front/',
      host + 'normal/front/file.jpgx',
      host + 'custom/front/file.jpg',
      host + 'art_crop/back/file.jpg?old=/normal/front/file.jpg',
      '',
    ]) {
      expect(coverArt(url)).withContext(url).toBe(url);
    }
  });

  it('answers null when there is no address', () => {
    expect(coverArt(null)).toBeNull();
    expect(coverArt(undefined)).toBeNull();
  });
});
