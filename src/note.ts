// ARCHITECTURE.md 13.7: a view without JavaScript. The shell of a view has no markup of its own —
// the React bundle draws it — so without scripts it shows this note: what is wrong, and the way
// out, an ordinary form of POST /logout. It stands twice in the shell: in <noscript>, for a
// browser with scripts off, and inside #app, for a bundle that did not load (React replaces it with
// the first view). With scripts off both would show; the CSS of the module hides the one in #app
// when <noscript> holds the note (its content is markup only then). Shared by Core and Säckel,
// like embed.ts; each passes a picture of its own and styles .view-note in its own stylesheet.

import { html } from 'hono/html';

function note(picture: string) {
  return html`<main class="view-note framed">
    <img class="view-note-picture" src="${picture}" alt="" draggable="false" />
    <h1 class="title t-2">Двор открывается с включённым JavaScript</h1>
    <p class="muted">
      Включите JavaScript в браузере и откройте страницу снова. Если он включён, страница не
      догрузилась — обновите её.
    </p>
    <form method="post" action="/logout">
      <button type="submit" class="btn">Выйти</button>
    </form>
  </main>`;
}

// The two notes of a shell: the one for <body>, before #app, and the one inside #app.
export function viewNotes(picture: string) {
  const shown = note(picture);
  return { noScript: html`<noscript>${shown}</noscript>`, inApp: shown };
}
