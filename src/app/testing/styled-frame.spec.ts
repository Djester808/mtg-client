import { setPointer, styledFrame } from './styled-frame';

/**
 * styledFrame is the base of every layout spec that needs a phone-width page. It used to copy
 * the page's <link> sheets into the frame and wait for them to load again, so a busy Karma
 * server turned that wait into a timeout (Djester808/MtgEngine#303), and a sheet that failed to
 * load made it wait forever.
 */
describe('styledFrame', () => {
  const links: HTMLElement[] = [];
  const frames: HTMLIFrameElement[] = [];

  afterEach(() => {
    links.splice(0).forEach((link) => link.remove());
    frames.splice(0).forEach((frame) => frame.remove());
  });

  function addLink(href: string): Promise<HTMLLinkElement> {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    links.push(link);
    return new Promise((done) => {
      link.addEventListener('load', () => done(link), { once: true });
      link.addEventListener('error', () => done(link), { once: true });
      document.head.appendChild(link);
    });
  }

  it('styles the frame from a loaded stylesheet link without fetching it again', async () => {
    const href = URL.createObjectURL(new Blob(['.sf-probe { width: 77px }'], { type: 'text/css' }));
    await addLink(href);

    const f = await styledFrame(375, 667);
    frames.push(f.frame);
    f.doc.body.innerHTML = '<div class="sf-probe"></div>';

    expect(f.win.getComputedStyle(f.doc.querySelector('.sf-probe')!).width).toBe('77px');
    const fetched = f.win.performance.getEntriesByType('resource').map((entry) => entry.name);
    expect(fetched).not.toContain(href);
    URL.revokeObjectURL(href);
  });

  it('skips a stylesheet link that is still loading instead of throwing on its missing sheet', async () => {
    const href = URL.createObjectURL(
      new Blob(['.sf-pending { width: 55px }'], { type: 'text/css' }),
    );
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    links.push(link);
    document.head.appendChild(link);
    expect(link.sheet).withContext('still loading').toBeNull();

    const f = await styledFrame(375, 667);
    frames.push(f.frame);
    f.doc.body.innerHTML = '<div class="sf-pending"></div>';

    expect(f.win.getComputedStyle(f.doc.querySelector('.sf-pending')!).width).not.toBe('55px');
    URL.revokeObjectURL(href);
  });

  it('keeps the media condition of a style element, which a rule copy would drop', async () => {
    const style = document.createElement('style');
    style.media = '(max-width: 100px)';
    style.textContent = '.sf-media { width: 33px }';
    document.head.appendChild(style);
    links.push(style);

    const f = await styledFrame(375, 667);
    frames.push(f.frame);
    f.doc.body.innerHTML = '<div class="sf-media"></div>';

    expect(f.win.getComputedStyle(f.doc.querySelector('.sf-media')!).width).not.toBe('33px');
  });

  it('lays out at the width asked for, whichever Karma reporter styled the page', async () => {
    // With the default reporters the page carries jasmine.css; a copy of it in the frame drew
    // a scrollbar and took 4 px off the layout width (MtgEngine#595).
    const f = await styledFrame(375, 667);
    frames.push(f.frame);
    f.doc.body.style.margin = '0';
    f.doc.body.innerHTML = '<div class="sf-full" style="height: 10px"></div>';

    expect(f.doc.querySelector('.sf-full')!.getBoundingClientRect().width).toBe(375);
  });

  it('does not wait on a stylesheet link that never loaded', async () => {
    await addLink('/base/styled-frame-spec-missing.css');

    const f = await styledFrame(375, 667);
    frames.push(f.frame);

    expect(f.frame.isConnected).toBeTrue();
  });
});

/**
 * setPointer stands a frame in for a mouse or a finger. Karma's browser answers `(hover: none)`
 * differently from machine to machine (CI's headless Chrome reports no hover), so a size spec
 * that trusted it passed locally and failed in CI (mtg-client#98).
 */
describe('setPointer', () => {
  const frames: HTMLIFrameElement[] = [];
  afterEach(() => frames.splice(0).forEach((frame) => frame.remove()));

  async function probe(kind: 'mouse' | 'touch'): Promise<string[]> {
    const f = await styledFrame(375, 667);
    frames.push(f.frame);
    const style = f.doc.createElement('style');
    style.textContent = `
      .sp-a { width: 10px } .sp-b { width: 10px }
      @media (hover: none) { .sp-a { width: 44px } .sp-a { height: 44px } .sp-d { height: 30px } }
      @media (hover: hover) { .sp-b { width: 36px } }
      @media (hover:none) { .sp-b { height: 20px } .sp-d { height: 50px } }`;
    f.doc.head.appendChild(style);
    setPointer(f, kind);
    f.doc.body.innerHTML =
      '<div class="sp-a"></div><div class="sp-b"></div><div class="sp-d"></div>';
    const css = (s: string) => f.win.getComputedStyle(f.doc.querySelector(s)!);
    return [css('.sp-a').width, css('.sp-a').height, css('.sp-b').height, css('.sp-d').height];
  }

  it('applies a touch rule even when it is the first rule in the sheet', async () => {
    const f = await styledFrame(375, 667);
    frames.push(f.frame);
    const style = f.doc.createElement('style');
    style.textContent = '@media (hover: none) { .first-rule { width: 44px } }';
    f.doc.head.appendChild(style);
    setPointer(f, 'touch');
    expect(style.sheet!.cssRules.length).toBe(0);
    f.doc.body.innerHTML = '<div class="first-rule"></div>';
    expect(f.win.getComputedStyle(f.doc.querySelector('.first-rule')!).width).toBe('44px');
  });

  it('applies every (hover: none) rule, in source order, for a finger', async () => {
    expect(await probe('touch')).toEqual(['44px', '44px', '20px', '50px']);
  });

  it('drops every (hover: none) rule for a mouse, and leaves other media rules', async () => {
    expect(await probe('mouse')).toEqual(['10px', '0px', '0px', '0px']);
    const f = await styledFrame(375, 667);
    frames.push(f.frame);
    const style = f.doc.createElement('style');
    style.textContent = '@media (min-width: 1px) { .sp-c { width: 9px } }';
    f.doc.head.appendChild(style);
    setPointer(f, 'mouse');
    f.doc.body.innerHTML = '<div class="sp-c"></div>';
    expect(f.win.getComputedStyle(f.doc.querySelector('.sp-c')!).width).toBe('9px');
  });
});
