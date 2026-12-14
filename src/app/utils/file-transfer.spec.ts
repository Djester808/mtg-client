import { fakeAsync, tick } from '@angular/core/testing';
import { copyText, fileNameFrom, saveBlob } from './file-transfer';

describe('file-transfer', () => {
  describe('fileNameFrom', () => {
    it('prefers the UTF-8 filename* over the plain filename', () => {
      expect(
        fileNameFrom(
          "attachment; filename=Unicode-Deck.txt; filename*=UTF-8''%C3%9Cn%C3%AFcode-Deck.txt",
          'deck.txt',
        ),
      ).toBe('Ünïcode-Deck.txt');
    });

    it('reads a plain filename, quoted or not', () => {
      expect(fileNameFrom('attachment; filename="Mono Red.dek"', 'deck.dek')).toBe('Mono Red.dek');
      expect(fileNameFrom('attachment; filename=Mono-Red.csv', 'deck.csv')).toBe('Mono-Red.csv');
    });

    it('falls back to the plain name when filename* is malformed', () => {
      expect(fileNameFrom("attachment; filename=a.txt; filename*=UTF-8''%E0%A4%A", 'x')).toBe(
        'a.txt',
      );
    });

    it('allows spaces around "=" and trims a name before the next parameter', () => {
      expect(fileNameFrom("attachment; filename* = UTF-8''Mono%20Red.dek ; size=9", 'x')).toBe(
        'Mono Red.dek',
      );
      expect(fileNameFrom('attachment; filename = Mono-Red.csv ; size=9', 'x')).toBe(
        'Mono-Red.csv',
      );
    });

    it('uses the fallback when the header is missing or names no file', () => {
      expect(fileNameFrom(null, 'deck.txt')).toBe('deck.txt');
      expect(fileNameFrom('attachment', 'deck.txt')).toBe('deck.txt');
    });
  });

  describe('saveBlob', () => {
    it('clicks a link that downloads the blob under the name, then releases the URL', fakeAsync(() => {
      const blob = new Blob(['4 Lightning Bolt\n']);
      spyOn(URL, 'createObjectURL').and.returnValue('blob:export');
      const revoke = spyOn(URL, 'revokeObjectURL');
      const clickeds: HTMLAnchorElement[] = [];
      spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
        clickeds.push(this);
      });

      saveBlob(blob, 'Mono-Red.txt');

      expect(URL.createObjectURL).toHaveBeenCalledWith(blob);
      expect(clickeds[0].download).toBe('Mono-Red.txt');
      expect(clickeds[0].href).toBe('blob:export');
      expect(revoke).not.toHaveBeenCalled();
      tick(1000);
      expect(revoke).toHaveBeenCalledWith('blob:export');
    }));
  });

  describe('copyText', () => {
    it('writes a ClipboardItem during the tap that resolves to the fetched text', async () => {
      let written: ClipboardItem[] = [];
      const clipboard = {
        write: (items: ClipboardItem[]) => {
          written = items;
          return Promise.resolve();
        },
        writeText: jasmine.createSpy('writeText'),
      } as unknown as Clipboard;

      await copyText(Promise.resolve('About\nName Mono Red\n'), clipboard);

      expect(written.length).toBe(1);
      const blob = await written[0].getType('text/plain');
      expect(blob.type).toBe('text/plain');
      expect(await blob.text()).toBe('About\nName Mono Red\n');
      expect(clipboard.writeText).not.toHaveBeenCalled();
    });

    it('uses writeText where the browser has write but no ClipboardItem', async () => {
      const own = Object.getOwnPropertyDescriptor(window, 'ClipboardItem')!;
      Object.defineProperty(window, 'ClipboardItem', { value: undefined, configurable: true });
      try {
        const write = jasmine.createSpy('write');
        const writeText = jasmine.createSpy('writeText').and.returnValue(Promise.resolve());
        const clipboard = { write, writeText } as unknown as Clipboard;

        await copyText(Promise.resolve('1 Sol Ring\n'), clipboard);

        expect(writeText).toHaveBeenCalledOnceWith('1 Sol Ring\n');
        expect(write).not.toHaveBeenCalled();
      } finally {
        Object.defineProperty(window, 'ClipboardItem', own);
      }
    });

    it('falls back to writeText with the fetched text where write is missing', async () => {
      const writeText = jasmine.createSpy('writeText').and.returnValue(Promise.resolve());
      const clipboard = { writeText } as unknown as Clipboard;

      await copyText(Promise.resolve('1 Sol Ring\n'), clipboard);

      expect(writeText).toHaveBeenCalledOnceWith('1 Sol Ring\n');
    });

    it('rejects when the text cannot be fetched, so the caller can say so', async () => {
      const writeText = jasmine.createSpy('writeText').and.returnValue(Promise.resolve());
      const clipboard = { writeText } as unknown as Clipboard;

      await expectAsync(copyText(Promise.reject(new Error('offline')), clipboard)).toBeRejected();
      expect(writeText).not.toHaveBeenCalled();
    });
  });
});
