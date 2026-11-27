// Prototype B of M14 (Issue #167): data embedded into a page for the React views, in
// <script type="application/json">. Nothing in it may end the element, open a comment or be read
// as an HTML entity, and the two line separators JavaScript once refused stay escaped. Shared by
// Core and Säckel, like static.ts.

import { raw } from 'hono/html';

export function embedJson(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

// The element with the data, ready for a template of hono/html.
export function dataScript(value: unknown) {
  return raw(`<script type="application/json" id="hof-data">${embedJson(value)}</script>`);
}
