// Prototype B of M14: the tests of the pages read the views of the way as the browser shows them.
// A view address answers with a shell and the data of its view; the React components draw it in
// the browser. drawShell draws a shell on the server side with the same components
// (src/web/render.tsx, bundled for Node by esbuild once per test run) and puts the markup into
// it — the infrastructure of the tests of the components. A response that is no shell stays as it
// is.

import { build } from 'esbuild';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// #app of a shell holds the note for a bundle that did not load (src/note.ts) until React
// replaces it with the view; the note has no <div> of its own.
const SHELL = /<div id="app" data-session>[^]*?<\/div>/;
const NO_SCRIPT = /<noscript>[^]*?<\/noscript>\s*/;
const DATA = /<script type="application\/json" id="hof-data">([^<]*)<\/script>/;

interface Render {
  renderView: (url: string, data: unknown) => string;
  renderEntryFields: (
    values: { amount: string; date: string; note: string },
    errors: Record<string, string>,
  ) => string;
}
let render: Promise<Render> | undefined;

async function bundle() {
  // Written inside node_modules, so that the packages it imports resolve as for any module.
  const outfile = join(import.meta.dirname, '..', 'node_modules', '.cache', 'hof', 'render.mjs');
  await build({
    entryPoints: [join(import.meta.dirname, 'web', 'render.tsx')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    jsx: 'automatic',
    packages: 'external',
    logLevel: 'error',
  });
  return (await import(pathToFileURL(outfile).href)) as Render;
}

// The markup of React written as the templates of M13 write the same elements, so that the tests
// compare elements, not two ways of writing them: an empty element closed «" />», not «"/>»;
// attribute names in lower case, as HTML reads them (React on the server keeps the case of some
// properties: srcSet, fetchPriority, inputMode); an attribute that needs no value (data-reveal, required) without «=""»; a
// form with id, class, method and action first — React 19 writes method and action last.
function asTemplates(markup: string): string {
  return markup
    .replaceAll('"/>', '" />')
    .replace(/<[a-z][^>]*>/g, (tag) =>
      tag.replace(/ ([A-Za-z-]+)(?==)/g, (_, name: string) => ` ${name.toLowerCase()}`),
    )
    .replace(/ (data-[a-z-]+|required|checked|selected|hidden|autofocus)=""/g, ' $1')
    .replace(/<form ([^>]*)>/g, (_, attributes: string) => {
      const list = [...attributes.matchAll(/[a-z-]+(?:="[^"]*")?/g)].map(([one]) => one);
      const rank = (one: string) => ['id', 'class', 'method', 'action'].indexOf(one.split('=')[0]!);
      const first = list.filter((one) => rank(one) >= 0).sort((a, b) => rank(a) - rank(b));
      return `<form ${[...first, ...list.filter((one) => rank(one) < 0)].join(' ')}>`;
    });
}

export async function drawShell(url: string, page: string): Promise<string> {
  const data = DATA.exec(page);
  if (!SHELL.test(page) || data === null) return page;
  render ??= bundle();
  const view = (await render).renderView(url, JSON.parse(data[1]!));
  const markup = asTemplates(view);
  // A browser that runs the bundle shows no <noscript>: its note is not part of the page drawn.
  return page.replace(NO_SCRIPT, '').replace(SHELL, `<div id="app" data-session>${markup}</div>`);
}

// A response with its shell drawn.
export async function drawn(url: string, response: Response): Promise<Response> {
  if (!response.headers.get('Content-Type')?.startsWith('text/html')) return response;
  const page = await drawShell(url, await response.text());
  return new Response(page, { status: response.status, headers: response.headers });
}

// The fields of a money form of a view with the errors of a refusal (src/web/render.tsx), written
// as the templates of M13 write them.
export async function drawEntryFields(
  values: { amount: string; date: string; note: string },
  errors: Record<string, string>,
): Promise<string> {
  render ??= bundle();
  return asTemplates((await render).renderEntryFields(values, errors));
}
