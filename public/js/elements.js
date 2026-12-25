/* ------------------------------------------------------------------
   elements.js
   Makes parts of the page. Names of players are always added as plain
   text, so nobody can put code into another player's page.
------------------------------------------------------------------- */
export function el(tag, options = {}, ...inside) {
  const e = Object.assign(document.createElement(tag), options);
  e.append(...inside.filter(x => x !== ""));
  return e;
}
export const cleanCode = text => String(text).toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
