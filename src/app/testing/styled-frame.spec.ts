import { styledFrame } from './styled-frame';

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

  it('does not wait on a stylesheet link that never loaded', async () => {
    await addLink('/base/styled-frame-spec-missing.css');

    const f = await styledFrame(375, 667);
    frames.push(f.frame);

    expect(f.frame.isConnected).toBeTrue();
  });
});
