// Prototype B of M14: the stylesheets of the two modules, hof.css of Core and saeckel.css of
// Säckel. They share class names and both style <html> and <body>, so only one may apply at a
// time. A shell names the stylesheet of its view (data-module); the other one is loaded switched
// off (media="not all") when a view of its module is asked for, and the two change places in the
// same commit as the views (the layout effect of Views in main.tsx), before a frame is drawn.

export type Module = 'core' | 'saeckel';

const OFF = 'not all';

// The stylesheet of a module there and loaded, switched off unless it is the one in use; a new
// version (another address) replaces the old one when it is switched on.
export function loadStylesheet(module: Module, href: string): Promise<void> {
  const there = [...document.querySelectorAll<HTMLLinkElement>(`link[data-module="${module}"]`)];
  if (there.some((link) => link.getAttribute('href') === href)) return Promise.resolve();
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.media = OFF;
  link.dataset.module = module;
  link.dataset.next = '';
  const loaded = new Promise<void>((resolve, reject) => {
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => reject(new Error(`${href} not loaded`)), { once: true });
  });
  document.head.append(link);
  return loaded;
}

// Only the stylesheet of `module` applies; an older copy of it, replaced, goes.
export function switchStylesheet(module: Module) {
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[data-module]')) {
    const mine = link.dataset.module === module;
    if (mine && link.dataset.next === undefined) {
      const next = document.querySelector(`link[data-module="${module}"][data-next]`);
      if (next !== null) {
        link.remove();
        continue;
      }
    }
    if (mine) {
      link.media = '';
      delete link.dataset.next;
    } else {
      link.media = OFF;
    }
  }
}
