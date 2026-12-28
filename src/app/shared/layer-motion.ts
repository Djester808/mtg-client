export type Layer = 'dialog' | 'sheet' | 'drawer' | 'responsive' | 'menu';

const frames = new WeakMap<HTMLVideoElement, HTMLCanvasElement>();

/** Stopping a MediaStream can clear its pixels before Angular destroys the view. */
export function freezeFrame(video: HTMLVideoElement): void {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) return;
  const frame = document.createElement('canvas');
  frame.width = video.videoWidth;
  frame.height = video.videoHeight;
  frame.getContext('2d')?.drawImage(video, 0, 0);
  frames.set(video, frame);
}

const pending = new Map<HTMLElement, () => void>();

/** Remember the layer while it is connected. Angular detaches embedded views (and
 * appToBody removes lifted nodes) before the child's destroy hook can read layout. */
export function enterLayer(panel: HTMLElement, kind: Layer): () => void {
  const root = kind === 'menu' ? panel : panel.parentElement!;
  for (const [copy, remove] of pending) {
    if (copy.dataset['leaving'] === kind) remove();
  }
  root.dataset['layer'] = kind;
  panel.dataset['panel'] = kind;

  const positions = new WeakMap<Element, [number, number]>();
  const remember = (event: Event) => {
    const node = event.target as Element;
    positions.set(node, [node.scrollLeft, node.scrollTop]);
  };
  root.addEventListener('scroll', remember, true);
  const inherited = getComputedStyle(root);
  const body = getComputedStyle(document.body);
  // Some browsers resolve custom properties but omit them from the list.
  const names = Array.from(inherited).filter((name) => name.startsWith('--'));
  const variables = names
    .filter((name) => inherited.getPropertyValue(name) !== body.getPropertyValue(name))
    .map((name) => [name, inherited.getPropertyValue(name)] as const);
  // Absolute menus lose their containing block when Angular removes the view.
  let bounds: DOMRect | undefined;
  const measure = () => {
    if (!root.isConnected) return;
    // Ignore entrance scale without finishing the live menu's animation.
    if (inherited.transform === 'none') {
      bounds = root.getBoundingClientRect();
      return;
    }
    const transform = root.style.transform;
    const priority = root.style.getPropertyPriority('transform');
    root.style.setProperty('transform', 'none', 'important');
    bounds = root.getBoundingClientRect();
    root.style.setProperty('transform', transform, priority);
  };
  const absolute = kind === 'menu' && inherited.position === 'absolute';
  if (absolute) {
    measure();
    root.addEventListener('animationend', measure);
    window.addEventListener('resize', measure);
    document.addEventListener('scroll', measure, true);
  }
  // Remember the top layer before Angular detaches the menu. Body sits behind it.
  const shownPopover = root.hasAttribute('popover') && root.matches(':popover-open');
  const menuParent =
    kind === 'menu' || shownPopover
      ? root.parentElement?.closest('[popover], [aria-modal="true"]')
      : null;
  const context = root.closest('app-deck-detail');

  return () => {
    root.removeEventListener('scroll', remember, true);
    if (absolute) {
      measure();
      root.removeEventListener('animationend', measure);
      window.removeEventListener('resize', measure);
      document.removeEventListener('scroll', measure, true);
    }
    if (
      (bounds && (!bounds.width || !bounds.height)) ||
      !names.length ||
      document.documentElement.classList.contains('reduce-motion') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;

    const copy = root.cloneNode(true) as HTMLElement;
    if (bounds)
      Object.assign(copy.style, {
        position: 'fixed',
        inset: 'auto',
        left: bounds.left + 'px',
        top: bounds.top + 'px',
        width: bounds.width + 'px',
        height: bounds.height + 'px',
      });
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    copy.dataset['leaving'] = kind;
    for (const [key, value] of variables) copy.style.setProperty(key, value);
    // cloneNode preserves native input and textarea values, but scroll offsets,
    // canvas bitmaps, live video and select state need separate handling.
    const nodes = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];
    const clones = [copy, ...Array.from(copy.querySelectorAll<HTMLElement>('*'))];
    const restore: (() => void)[] = [];
    clones.forEach((node, index) => {
      const source = nodes[index];
      for (const attr of ['id', 'role', 'aria-modal', 'autofocus', 'name'])
        node.removeAttribute(attr);
      const position = positions.get(source);
      if (position) restore.push(() => node.scrollTo(...position));
      if (source instanceof HTMLSelectElement && node instanceof HTMLSelectElement)
        node.selectedIndex = source.selectedIndex;
      if (
        source instanceof HTMLCanvasElement &&
        node instanceof HTMLCanvasElement &&
        source.width &&
        source.height
      )
        node.getContext('2d')?.drawImage(source, 0, 0);
      if (source instanceof HTMLVideoElement) {
        if (!frames.has(source)) freezeFrame(source);
        const frame = frames.get(source);
        if (!frame) return;
        for (const attr of Array.from(node.attributes)) frame.setAttribute(attr.name, attr.value);
        node.replaceWith(frame);
      }
    });

    // The publish dialog's rules are nested under the deck host.
    const mount = context ? document.createElement('app-deck-detail') : copy;
    if (mount !== copy) {
      mount.style.display = 'contents';
      mount.inert = true;
      mount.append(copy);
    }
    (menuParent ?? document.body).append(mount);
    if (shownPopover && copy.isConnected) copy.showPopover();
    restore.forEach((fn) => fn());
    const moving = kind === 'menu' ? copy : copy.querySelector<HTMLElement>('[data-panel]')!;
    const style = getComputedStyle(moving);
    const duration = style.animationDuration;
    const ms = parseFloat(duration) * (duration.endsWith('ms') ? 1 : 1000);
    const remove = () => {
      clearTimeout(timer);
      pending.delete(copy);
      mount.remove();
    };
    const timer = setTimeout(remove, ms + 100);
    pending.set(copy, remove);
    moving.addEventListener('animationend', (event) => {
      if (event.target === moving && event.animationName === style.animationName) remove();
    });
  };
}
