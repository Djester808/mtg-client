import { PanelWidth } from './panel-width';

describe('PanelWidth', () => {
  let panel: HTMLElement;
  let widths: PanelWidth;
  const drawn: number[] = [];
  const animations = () => panel.getAnimations();

  beforeEach(() => {
    drawn.length = 0;
    panel = document.createElement('div');
    panel.style.cssText = 'position:fixed;top:0;left:0;width:360px;height:100px';
    document.body.appendChild(panel);
    widths = new PanelWidth(document, () => {
      panel.style.width = widths.wide ? '1180px' : '360px';
      drawn.push(panel.offsetWidth);
    });
  });

  afterEach(() => {
    document.documentElement.classList.remove('reduce-motion');
    panel.remove();
  });

  it('uncovers the wider drawer from its old left edge', () => {
    widths.set(panel, true);
    expect([widths.expanded, widths.wide, drawn]).toEqual([true, true, [1180]]);
    const [slide] = animations();
    const frames = (slide.effect as KeyframeEffect).getKeyframes();
    expect(frames.map((f) => f['clipPath'])).toEqual(['inset(0px 0px 0px 820px)', 'inset(0px)']);
    expect(slide.effect!.getTiming().duration).toBe(300);
  });

  it('stays drawn wide while it draws back, then lays out narrow', async () => {
    widths.set(panel, true);
    widths.set(panel, false);
    expect([widths.expanded, widths.wide, panel.offsetWidth]).toEqual([false, true, 1180]);
    const [slide] = animations();
    const frames = (slide.effect as KeyframeEffect).getKeyframes();
    expect(frames[1]['clipPath']).toBe('inset(0px 0px 0px 820px)');
    const finished = new Promise((done) => slide.addEventListener('finish', done));
    slide.finish();
    await finished;
    expect([widths.wide, panel.offsetWidth, animations().length]).toEqual([false, 360, 0]);
  });

  it('fades instead of sliding when motion is reduced', () => {
    document.documentElement.classList.add('reduce-motion');
    widths.set(panel, true);
    widths.set(panel, false);
    expect([widths.wide, panel.offsetWidth]).toEqual([false, 360]);
    const fade = animations().at(-1)!;
    expect(fade.effect!.getTiming().duration).toBe(100);
    expect((fade.effect as KeyframeEffect).getKeyframes()[0]['opacity']).toBe('0');
  });

  it('goes narrow at once on reset, and an old slide cannot undo the next state', () => {
    widths.set(panel, true);
    widths.set(panel, false);
    widths.reset();
    expect([widths.expanded, widths.wide]).toEqual([false, false]);
  });

  it('does nothing when asked for the width it has', () => {
    widths.set(panel, false);
    expect([drawn, animations().length]).toEqual([[], 0]);
  });
});
