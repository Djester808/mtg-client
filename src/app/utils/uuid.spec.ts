import { randomUuid } from './uuid';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Makes `crypto.getRandomValues` fill its buffer with one byte value. */
function randomBytesAre(value: number): void {
  spyOn(crypto, 'getRandomValues').and.callFake(<T extends ArrayBufferView | null>(array: T): T => {
    (array as unknown as Uint8Array).fill(value);
    return array;
  });
}

describe('randomUuid', () => {
  it('stamps version 4 and the RFC variant onto all-zero random bytes, so it is never the nil UUID', () => {
    randomBytesAre(0x00);
    expect(randomUuid()).toBe('00000000-0000-4000-8000-000000000000');
  });

  it('clears the bits the version and variant replace when the random bytes are all ones', () => {
    randomBytesAre(0xff);
    expect(randomUuid()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });

  it('works where crypto.randomUUID does not exist (plain http on the LAN)', () => {
    const proto = Crypto.prototype as { randomUUID?: unknown };
    const original = Object.getOwnPropertyDescriptor(proto, 'randomUUID');
    delete proto.randomUUID;
    try {
      const a = randomUuid();
      const b = randomUuid();
      expect(a).toMatch(V4);
      expect(b).toMatch(V4);
      expect(a).not.toBe(b);
    } finally {
      if (original) Object.defineProperty(proto, 'randomUUID', original);
    }
  });
});
