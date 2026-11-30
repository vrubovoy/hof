// Hof — the way between the views in one document, prototype A of M14 (Issue #165): Turbo Drive
// (vendor/turbo-8.0.23.js, the file of the release as it is) and only the glue it needs. Never
// merged into main: the comparison of M14.6 decides.
//
// Turbo follows a link to one of the views of DRIVEN (Двор, Мешки, a pouch, Летопись, a record) in this
// document: it asks the server for the page, as the browser would, and puts its <body> in place of
// this one. Any other address — the pages not moved yet, the sign-in and the way out — is opened by
// the browser itself, as before. A form goes through Turbo only when its markup asks for it
// (data-turbo="true", M14.3: «Записать трату», a record changed); every other form is the browser's. The music, the
// AudioContext and every script stay alive between the views; fx.js keeps the effects of a view
// to its view (turbo:render) and asks for the render to wait for the animation of the way away.
//
// The glue (the journal of Turbo: docs/m14-prototype-a.md):
// - the views of DRIVEN only: turbo:click of any other address is let go to the browser, and a
//   response that ends on one (a redirect to the sign-in when the session is over) is loaded by
//   the browser;
// - the stylesheet of a module (hof.css, saeckel.css) changes with the <body> that names it: they
//   share class names and both style <html> and <body>, so the two never apply at once. Turbo puts
//   the stylesheet of the next page into <head> before it lets the page hold the render; here it
//   waits switched off (media) and is switched on in the same task as the <body> is put in place;
//   the other one goes;
// - the render of a view waits for the animation of the way away when fx.js asks (hold): Turbo
//   asks the server at once, the page is put in place when both are over. A render held while
//   another visit starts (a second press, Back) is let go at once and puts nothing in place: Turbo
//   renders one page after another, and the next would wait for it;
// - a view put in place says so: performance.mark('hof:view') (src/measure.ts);
// - a page of a view back from the back/forward cache shows what it showed before: it is hidden as
//   it is put away and asked for again when it comes back;
// - a form of money (M14.3, §4.8) goes once and is never sent again by the script: Turbo sends it
//   by fetch (urlencoded, as the browser would) and does not repeat it; fx.js lets the form go
//   once (its guard) and Turbo keeps the button disabled while it goes. The answer of the server
//   is drawn as it came: 303 — the view it leads to, where the act of the form (data-fx) is said
//   to have arrived (fx.js: the coins) and the place the form names (data-anchor) is gone to;
//   400 — the same page with the errors, what was typed and the focus on the field refused, at
//   the address of the page; 404, 403 and 500 — their pages. No
//   network when the form is sent: nothing goes, and the page says so. The connection broken
//   after the form went, or the answer given up for another visit (a press, Back): the server may
//   have written it or not, and the page says that it is not known and where to look. Nothing is
//   sent again: the form stays shut until its view is opened anew.
// Turbo settings: forms only on demand (optin), no progress bar (its <style> is inline, which the
// CSP refuses), no prefetch (meta turbo-prefetch), no snapshot cache (meta turbo-cache-control):
// Back and Forward always ask the server.

/**
 * The views Turbo opens in this document: their paths. A query (Летопись, its pages) is the
 * view's own.
 */
export const DRIVEN = Object.freeze([
  /^\/$/,
  /^\/saeckel\/$/,
  /^\/saeckel\/pouches\/[1-9]\d*$/,
  /^\/saeckel\/history$/,
  // M14.3: a record of Летопись, to read and to change.
  /^\/saeckel\/operations\/[1-9]\d*$/,
]);

/**
 * Whether Turbo opens an address in this document: one of DRIVEN on this origin.
 * @param {string} href
 * @param {string} origin the origin of this page
 */
export function drives(href, origin) {
  let url;
  try {
    url = new URL(href, origin);
  } catch {
    return false;
  }
  return url.origin === origin && DRIVEN.some((path) => path.test(url.pathname));
}

/**
 * What changes in <head> when a view whose page names the stylesheet `wanted` is put in place:
 * which stylesheet is switched on and which go. Without `wanted` (a page that names none) nothing
 * changes.
 * @param {readonly string[]} sheets the href of every stylesheet in <head>
 * @param {string | undefined} wanted
 * @returns {{ on: string | null, off: string[] }}
 */
export function sheetSwap(sheets, wanted) {
  if (wanted === undefined || !sheets.includes(wanted)) return { on: null, off: [] };
  return { on: wanted, off: sheets.filter((href) => href !== wanted) };
}

/**
 * What became of a form Turbo sent, by the detail of its turbo:submit-end: the server answered
 * (`answered`, whatever the status); the connection broke before an answer (`lost`); or the
 * answer was given up for another visit (`left`). After `lost` and `left` the request may have
 * reached the server and been written, or not.
 * @param {{ fetchResponse?: unknown, error?: unknown }} detail
 * @returns {'answered' | 'lost' | 'left'}
 */
export function outcome(detail) {
  if (detail.fetchResponse !== undefined) return 'answered';
  return detail.error === undefined ? 'left' : 'lost';
}

/**
 * The view a form Turbo sent leads to when the server has done what it asked: its answer was a
 * redirect (303) to a view of DRIVEN. Else null — a refusal, an error, a redirect to the sign-in.
 * @param {{ success?: boolean, error?: unknown, fetchResponse?: { redirected: boolean, location: URL | string } }} detail
 * @param {string} origin the origin of this page
 * @returns {string | null}
 */
export function writtenTo(detail, origin) {
  const response = detail.fetchResponse;
  if (detail.success !== true || response === undefined || !response.redirected) return null;
  const href = String(response.location);
  return drives(href, origin) ? href : null;
}

/**
 * What a page says about a form of money it could not see through (M14.3): text, and links as
 * [where, text] — `again` is the view of the form opened anew, `history` is Летопись.
 * @type {Readonly<Record<'offline' | 'lost' | 'left', readonly (string | readonly ['again' | 'history', string])[]>>}
 */
export const NOTES = Object.freeze({
  offline: ['Нет связи — ничего не отправлено. Когда связь вернётся, нажмите ещё раз.'],
  lost: [
    'Связь оборвалась до ответа: неизвестно, записано ли. Прежде чем отправлять снова, откройте ',
    ['again', 'страницу заново'],
    ' и проверьте ',
    ['history', 'Летопись'],
    '.',
  ],
  left: [
    'Ответа на отправленное не дождались: неизвестно, записано ли. Прежде чем отправлять снова, проверьте ',
    ['history', 'Летопись'],
    '.',
  ],
});

/** Longer than any visit: Turbo's progress bar is never shown. */
const NEVER_MS = 2_147_483_647;

/**
 * The note of a form of money in the view, with the red seal: before the form, or at the top of
 * the view when the form is gone. One at a time.
 * @param {keyof typeof NOTES} what
 * @param {HTMLFormElement | null} form
 */
function say(what, form) {
  for (const old of document.querySelectorAll('[data-unsure]')) old.remove();
  const note = document.createElement('p');
  note.className = 'note note-error';
  note.setAttribute('role', 'alert');
  note.dataset.unsure = what;
  // This view anew, without the mark of a record written before (?fresh).
  const again = new URL(location.href);
  again.searchParams.delete('fresh');
  for (const piece of NOTES[what]) {
    if (typeof piece === 'string') {
      note.append(piece);
      continue;
    }
    const link = document.createElement('a');
    link.className = 'link';
    link.href = piece[0] === 'again' ? again.pathname + again.search : '/saeckel/history';
    link.textContent = piece[1];
    note.append(link);
  }
  if (form?.isConnected === true) return form.before(note);
  (
    document.querySelector('.sk-main') ??
    document.querySelector('.pouch-pane') ??
    document.querySelector('main')
  )?.prepend(note);
}

function start() {
  const Turbo = /** @type {any} */ (window).Turbo;
  if (Turbo === undefined) return;
  Turbo.config.forms.mode = 'optin';
  Turbo.config.drive.progressBarDelay = NEVER_MS;
  /** @param {string} href */
  const driven = (href) => drives(href, location.origin);
  /** Whether Turbo sends this form: its markup asks for it. @param {HTMLFormElement} form */
  const sends = (form) => form.closest('[data-turbo="true"]') !== null;
  // The render of the next visit waits until then (fx.js: the way away by a link).
  let holdUntil = 0;
  /** A render that waits now. @type {{ resume: () => void, timer: ReturnType<typeof setTimeout> } | null} */
  let held = null;
  // Renders let go for a visit no longer wanted: they put nothing in place, and their turbo:render
  // reaches nobody.
  let skips = 0;
  let muted = false;
  // A form Turbo sent whose answer leads to a view: the act of the form (data-fx), said to have
  // arrived when that view is put in place, and the place of the view to go to (data-anchor).
  /** @type {{ href: string, act: string | undefined, anchor: string | undefined } | null} */
  let written = null;
  /** The place to go to once the view of a form's answer is put in place. @type {string | undefined} */
  let anchor;
  // A form whose answer was given up for another visit: the next view says so.
  let left = false;
  /** @type {any} */ (window).hofDrive = Object.freeze({
    drives: driven,
    sends,
    /** @param {number} ms */
    hold: (ms) => {
      holdUntil = Date.now() + ms;
    },
  });
  document.addEventListener('turbo:visit', () => {
    if (held === null) return;
    clearTimeout(held.timer);
    const { resume } = held;
    held = null;
    skips += 1;
    resume();
  });

  document.addEventListener('turbo:click', (event) => {
    if (!driven(/** @type {CustomEvent} */ (event).detail.url)) event.preventDefault();
  });
  // Only a redirect may end elsewhere: the answer to a form is drawn at the address of its page.
  document.addEventListener('turbo:before-fetch-response', (event) => {
    const response = /** @type {CustomEvent} */ (event).detail.fetchResponse;
    const where = String(response.location);
    if (!response.redirected || driven(where)) return;
    event.preventDefault();
    location.assign(where);
  });

  // ---- the forms Turbo sends (M14.3). Before fx.js: a form that cannot go is not let to it.
  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (event.defaultPrevented || !(form instanceof HTMLFormElement) || !sends(form)) return;
    if (navigator.onLine !== false) return;
    event.preventDefault();
    say('offline', form);
  });
  document.addEventListener('turbo:submit-end', (event) => {
    const detail = /** @type {CustomEvent} */ (event).detail;
    const form = /** @type {HTMLFormElement} */ (event.target);
    const end = outcome(detail);
    if (end === 'left') {
      left = true;
    } else if (end === 'lost') {
      // Shut until the view is opened anew: Turbo has just let its button go.
      for (const control of form.elements) {
        if (control instanceof HTMLButtonElement && control.type === 'submit')
          control.disabled = true;
      }
      say('lost', form);
    } else {
      const href = writtenTo(detail, location.origin);
      written = href === null ? null : { href, act: form.dataset.fx, anchor: form.dataset.anchor };
    }
  });

  // A stylesheet Turbo puts into <head> waits switched off until its <body> comes.
  const sheets = () =>
    /** @type {HTMLLinkElement[]} */ ([
      ...document.head.querySelectorAll('link[rel="stylesheet"]'),
    ]);
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof HTMLLinkElement && node.rel === 'stylesheet') node.media = 'not all';
      }
    }
  }).observe(document.head, { childList: true });
  document.addEventListener('turbo:before-render', (event) => {
    const detail = /** @type {CustomEvent} */ (event).detail;
    const wanted = /** @type {HTMLBodyElement} */ (detail.newBody).dataset.css;
    const render = detail.render;
    detail.render = (/** @type {Element} */ current, /** @type {Element} */ next) => {
      if (skips > 0) {
        skips -= 1;
        muted = true;
        return;
      }
      const all = sheets();
      const { on, off } = sheetSwap(
        all.map((link) => link.getAttribute('href') ?? ''),
        wanted,
      );
      for (const link of all) {
        const href = link.getAttribute('href');
        if (href === on) link.removeAttribute('media');
        else if (off.includes(href ?? '')) link.remove();
      }
      return render(current, next);
    };
    const wait = holdUntil - Date.now();
    holdUntil = 0;
    if (wait <= 0) return;
    event.preventDefault();
    held = {
      resume: detail.resume,
      timer: setTimeout(() => {
        held = null;
        detail.resume();
      }, wait),
    };
  });

  // Before anybody else hears it: a render that put nothing in place is not a view.
  addEventListener(
    'turbo:render',
    (event) => {
      if (muted) {
        muted = false;
        event.stopImmediatePropagation();
        return;
      }
      performance.mark('hof:view');
      // The act of a form arrives with the view its answer led to (fx.js reads it), never with
      // another one.
      const came = written !== null && written.href === location.href;
      if (came && written?.act !== undefined) {
        document.documentElement.dataset.arrived = written.act;
      }
      anchor = came ? written?.anchor : undefined;
      written = null;
      if (left) say('left', null);
      left = false;
    },
    true,
  );

  // The address a redirect gives to fetch has no #place (the fragment of Location is not told),
  // so a form names it itself; Turbo has scrolled the view to its top by turbo:load.
  document.addEventListener('turbo:load', () => {
    const target = anchor === undefined ? null : document.getElementById(anchor);
    if (target !== null) {
      history.replaceState(history.state, '', `#${anchor}`);
      target.scrollIntoView();
    }
    anchor = undefined;
  });

  addEventListener('pagehide', (event) => {
    if (event.persisted && driven(location.href)) document.body.style.visibility = 'hidden';
  });
  addEventListener('pageshow', (event) => {
    if (event.persisted && driven(location.href)) Turbo.visit(location.href, { action: 'replace' });
  });
}

if (typeof document !== 'undefined') start();
