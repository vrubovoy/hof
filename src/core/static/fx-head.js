// Hof — before the first paint (ARCHITECTURE.md §6). An ordinary script in <head>: what it puts
// on <html> is there before the browser draws the page. Without this file, or without the
// storage, the court stays still and every page simply appears.
//
// The class `fx-on` turns the animations of the CSS on. It is set only when «Анимации» are on on
// this device and the system does not ask for less motion.
//
// How this page arrives after the last one (M10.2). fx.js of the last page leaves one of two flags
// in sessionStorage; both are read here once and are gone:
// - `hof.arrive = {fx, to, at, keep}` — a link with data-fx was pressed. It counts only for a new
//   navigation (not a reload, not Back or Forward) to the address the link named, within 30 s.
// - `hof.after = {act, action, at}` — a form with data-fx was sent. It counts only within 30 s,
//   for a new navigation that came by a redirect, to an address the act leads to — never the
//   address of the form itself, where 400, 403 and 500 are drawn — and on a page that shows what
//   the act shows. A redirect alone proves nothing; without it, or where the browser does not say,
//   the page comes without an effect.
// What arrived is left for fx.js in `data-arrived` (the sound of a page is its own); the classes
// of the arrival go when its animation ends.
//
// Through a door of the courtyard (M10.3) a page comes out of the dark (from-door), and so does
// the sign-in after the way out through the gate (M12.15). After the
// sign-in and the founding (M10.4) the courtyard comes out of the dark and the banner unrolls
// (unroll); after «Забрать ключ» the key fades into the empty hook (key-off). After an expense of
// Säckel (M10.5) its record is written in and the sign of the pouch squeezed (spent); an income,
// laying out and a transfer only ring.
//
// A page of the book (flip-fwd, flip-back) comes as a slide the same way, in every browser: with
// View Transitions between documents Chrome turns a blank sheet instead of a page sent with
// `Cache-Control: no-store` (§4.9), so Hof does not use them.
(() => {
  const root = document.documentElement;
  const FRESH = 30_000;
  // The acts of forms: the address of the form (a pattern), the addresses it leads to and what
  // that page shows — both may depend on the address of the form — and the way the page arrives:
  // as fx of a link (fx) or classes of its own (arrive). A page with nothing to show has no marker
  // (null): only the redirect and the address count.
  /** @type {Record<string, { action: RegExp, leads: (path: string, match: RegExpExecArray) => boolean, marker: (match: RegExpExecArray) => string | null, fx?: string, arrive?: string }>} */
  const AFTER = {
    // M12.15: out through the gate, the sign-in comes out of the dark — after the ordinary sending
    // of the form; after the way out of fx.js (a fetch) it comes by the flag of a door.
    logout: {
      action: /^\/logout$/,
      leads: (path) => path === '/login',
      marker: () => 'form[action="/login"]',
      arrive: 'from-door',
    },
    // Signed in, or the court founded: the banner is drawn only for a person signed in, so a way
    // on to a page without it (`next` of Säckel) comes without an effect.
    login: {
      action: /^\/login$/,
      leads: (path) => path !== '/login' && path !== '/setup',
      marker: () => '.banner',
      arrive: 'from-door unroll',
    },
    setup: {
      action: /^\/setup$/,
      leads: (path) => path === '/',
      marker: () => '.banner',
      arrive: 'from-door unroll',
    },
    // «Забрать ключ»: the card of the same person, now with «Вернуть ключ».
    key: {
      action: /^\/admin\/users\/(\d+)\/disable$/,
      leads: (path, [, id]) => path === `/admin/users/${id}`,
      marker: ([, id]) => `form[action="/admin/users/${id}/enable"]`,
      arrive: 'key-off',
    },
    // Money of Säckel written (M10.5). An expense: the page of the same pouch with the record just
    // written marked (`?fresh`, only a record shown is marked). An income: «Разложить» with the
    // note of that income. Laying out and a transfer: Мешки — the server answers so only after
    // their records are committed; «В кладовую», the other way there, is a form of its own and
    // takes the flag away.
    expense: {
      action: /^\/saeckel\/pouches\/(\d+)\/expense$/,
      leads: (path, [, id]) => path === `/saeckel/pouches/${id}`,
      marker: () => 'mark.move',
      arrive: 'spent',
    },
    income: {
      action: /^\/saeckel\/income$/,
      leads: (path) => path === '/saeckel/assign',
      marker: () => '.note-income',
    },
    assign: {
      action: /^\/saeckel\/assign$/,
      leads: (path) => path === '/saeckel/',
      marker: () => null,
    },
    transfer: {
      action: /^\/saeckel\/transfer$/,
      // M13.11: or the page of the pouch «Переложить» was opened from.
      leads: (path) => path === '/saeckel/' || /^\/saeckel\/pouches\/[1-9]\d*$/.test(path),
      marker: () => null,
    },
  };
  // fx of the last page → the class of the arrival; the rustle of a page has none.
  const ARRIVE = {
    left: 'from-right',
    right: 'from-left',
    'flip-fwd': 'from-right',
    'flip-back': 'from-left',
    page: null,
    door: 'from-door',
  };

  let move = false;
  try {
    const settings = JSON.parse(localStorage.getItem('hof.fx') ?? 'null');
    move = settings?.anim === true && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    // No storage (a private window) or a broken value: no animations.
  }
  if (move) root.classList.add('fx-on');

  /** @param {string} key */
  const take = (key) => {
    try {
      const value = sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
      return JSON.parse(value ?? 'null');
    } catch {
      return null;
    }
  };
  const link = take('hof.arrive');
  const form = take('hof.after');
  let entry;
  try {
    entry = performance.getEntriesByType('navigation')[0];
  } catch {
    entry = undefined;
  }
  const navigated = entry?.type === 'navigate';
  /** @param {unknown} at */
  const fresh = (at) => typeof at === 'number' && Date.now() - at >= 0 && Date.now() - at <= FRESH;

  /** @type {string | null} */
  let arrived = null;
  /** @type {string | null} */
  let fx = null;
  /** The classes of the arrival of a form. @type {string | null} */
  let arrive = null;
  let keep = false;
  /** @type {string | null} */
  let marker = null;
  if (
    navigated &&
    Object.hasOwn(ARRIVE, link?.fx) &&
    fresh(link.at) &&
    link.to === location.origin + location.pathname + location.search
  ) {
    arrived = fx = link.fx;
    keep = link.keep === true;
  }
  const row = Object.hasOwn(AFTER, form?.act) ? AFTER[form.act] : null;
  const match =
    row !== null && typeof form.action === 'string' ? row.action.exec(form.action) : null;
  if (
    row !== null &&
    match !== null &&
    navigated &&
    (entry?.redirectCount ?? 0) >= 1 &&
    fresh(form.at) &&
    location.pathname !== form.action &&
    row.leads(location.pathname, match)
  ) {
    arrived = form.act;
    fx = row.fx ?? null;
    arrive = row.arrive ?? null;
    keep = false;
    marker = row.marker(match);
  }

  const ARRIVALS = [
    'from-left',
    'from-right',
    'from-door',
    'keep-banner',
    'unroll',
    'unroll-wait',
    'key-off',
    'spent',
  ];
  /** @param {string[]} names */
  const end = (names) => root.classList.remove(...names);
  if (arrived !== null) {
    root.dataset.arrived = arrived;
    const cls = !move ? null : fx !== null ? ARRIVE[fx] : arrive;
    if (cls !== null) root.classList.add(...cls.split(' '));
    if (cls !== null && keep) root.classList.add('keep-banner');
  }
  // M14.6: the page parsed. A shell of the views (#app, prototype B of M14) has no markup of its
  // view: the bundle — a module, run after the parse and before DOMContentLoaded — draws it. There
  // the page is parsed at DOMContentLoaded; a page of the server is parsed at readystatechange, as
  // before.
  let drawn = false;
  document.addEventListener('DOMContentLoaded', () => (drawn = true), { once: true });
  const waitingForView = () => document.getElementById('app') !== null && !drawn;
  /** @param {() => void} callback */
  const whenParsed = (callback) => {
    document.addEventListener(
      'readystatechange',
      () => {
        if (waitingForView()) {
          document.addEventListener('DOMContentLoaded', callback, { once: true });
        } else callback();
      },
      { once: true },
    );
  };
  // What the act shows is checked at the first frame or when the page is parsed, whichever comes
  // first. There, the effect stays; not there once the page is parsed — no effect. M12.7: a frame
  // drawn while the page is still being parsed proves nothing (Firefox can draw before the parser
  // reaches the banner): the end of the parse decides, not the images or anything else after it.
  if (marker !== null) {
    let checked = false;
    const check = () => {
      if (checked) return;
      const found = document.querySelector(marker) !== null;
      if (!found && (document.readyState === 'loading' || waitingForView())) return;
      checked = true;
      if (found) return;
      end(ARRIVALS);
      delete root.dataset.arrived;
    };
    whenParsed(check);
    requestAnimationFrame(check);
  }
  // The slide in and the way out of the dark end with their veil (both CSS files name the
  // animation so); the banner unrolled ends with its last swing — on the phone, without the
  // banner, with the veil; the key with its fading; an expense with the pen mark of its record,
  // which comes when the last cell is written.
  document.addEventListener('animationend', (event) => {
    if (event.animationName === 'veil-out') {
      end(['from-left', 'from-right', 'from-door', 'keep-banner']);
      if (!document.querySelector('.banner')?.getClientRects().length) end(['unroll']);
      // M12.7: a banner still waiting for its cloth when the courtyard is out of the dark is not
      // unrolled: it is there at once.
      if (root.classList.contains('unroll-wait')) end(['unroll', 'unroll-wait']);
    }
    if (event.animationName === 'fx-settle') end(['unroll']);
    if (event.animationName === 'key-off') end(['key-off']);
    if (event.animationName === 'fx-mark') end(['spent']);
  });

  // M12.7: the banner unrolls whole, from its bar, once its cloth and the roll have come. After
  // the sign-in the browser has forgotten them (§4.2) and they come after the map: the roll went
  // down over the bare paper and the cloth came in half unrolled — on a slow line after the end.
  // Until both have come the animations stand at their start (unroll-wait: the CSS shows only the
  // bar, without the roll and its shade); a picture the browser has comes at once. The images are
  // the ones the CSS names, asked for again: the browser shares one request. The menu is not kept
  // away for the sake of the animation: one that fails, or both not come while the courtyard
  // comes out of the dark (0.7 s, the end of the veil, above), and the banner is there at once,
  // without unrolling; a cloth that comes later does not unroll it. A focus that comes into the
  // banner shows it at once: what has the focus is seen. On the phone there is no banner, and the
  // veil ends it all. The banner stands over the veil while it unrolls (the CSS).
  if (root.classList.contains('unroll')) {
    root.classList.add('unroll-wait');
    const skip = () => end(['unroll', 'unroll-wait']);
    const go = () => end(['unroll-wait']);
    document.addEventListener('focusin', (event) => {
      if (event.target instanceof Element && event.target.closest('.banner') !== null) skip();
    });
    whenParsed(() => {
      if (!root.classList.contains('unroll-wait')) return;
      const banner = document.querySelector('.banner');
      if (banner === null || banner.getClientRects().length === 0) return go();
      // The cloth (the border of the banner) and the roll (after the shell, its parent).
      const urls = [
        getComputedStyle(banner).borderImageSource,
        banner.parentElement === null
          ? ''
          : getComputedStyle(banner.parentElement, '::after').backgroundImage,
      ].flatMap((value) => /^url\("?([^")]*)"?\)$/.exec(value)?.slice(1) ?? []);
      if (urls.length === 0) return go();
      let waiting = urls.length;
      for (const url of urls) {
        const image = new Image();
        image.addEventListener('load', () => {
          waiting -= 1;
          if (waiting === 0 && root.classList.contains('unroll-wait')) go();
        });
        image.addEventListener('error', skip);
        image.src = url;
      }
    });
  }

  // M12.16: a big picture of the first screen (data-reveal: its scene, or the image itself) is
  // not seen half drawn — a browser draws a WebP from the top as its bytes arrive. Until its image
  // has come, the scene is hidden (the CSS: nothing in it is seen, pressed or reached by Tab; its
  // place stays) and the paper shows; then it appears whole, at once, with no fade (a fade put
  // off the whole picture by its own length). An image the browser already has (its cache) is
  // complete as soon as it is in the page, before its load event: each frame, before it is drawn,
  // shows such a scene, so it is in the first frame that has it, as without this. The events of
  // the images are caught here, before the body, so none comes too early. An image that fails
  // shows what a broken one shows. At 3 s a scene whose image has come or failed is shown even if
  // its event was lost; one still coming waits for its end — shown before, it would be half drawn.
  // The check of each frame ends then too: an image that hangs is left to its own load or error,
  // and no frame is asked for while it waits. Without this script there is no class: every
  // picture is seen as it comes.
  root.classList.add('reveal');
  /** The image of a scene's picture. @param {Element} scene */
  const pictureOf = (scene) =>
    scene instanceof HTMLImageElement ? scene : scene.querySelector('img');
  /** The scene of an image that has come or failed, if it is that scene's picture. @param {EventTarget | null} img */
  const show = (img) => {
    if (!(img instanceof HTMLImageElement)) return;
    const scene = img.closest('[data-reveal]');
    if (scene !== null && pictureOf(scene) === img) scene.classList.add('shown');
  };
  document.addEventListener('load', (event) => show(event.target), true);
  document.addEventListener('error', (event) => show(event.target), true);
  // Before each frame, while the page is parsed or a scene waits, until the check of 3 s.
  let frames = true;
  const ready = () => {
    if (!frames) return;
    let waiting = document.readyState === 'loading';
    for (const scene of document.querySelectorAll('[data-reveal]:not(.shown)')) {
      const img = pictureOf(scene);
      if (img === null || (img.complete && img.naturalWidth > 0)) scene.classList.add('shown');
      else waiting = true;
    }
    if (waiting) requestAnimationFrame(ready);
  };
  requestAnimationFrame(ready);
  setTimeout(() => {
    frames = false;
    for (const scene of document.querySelectorAll('[data-reveal]:not(.shown)')) {
      const img = pictureOf(scene);
      if (img === null || img.complete) scene.classList.add('shown');
    }
  }, 3000);
})();
