// @ts-check
/* Questions: a sheet in the app instead of the browser's own boxes. It can open over the exercise dialog. */
import { $, esc } from './common.js';

const box = $('#ask');
/** Gets what was typed ('' when there was nothing to type), or null for no. @type {((answer: string|null) => void) | null} */
let settle = null;
/** @type {((text: string) => string|null) | null} */
let problemWith = null;

/** @param {string|null} answer */
function finish(answer) {
  const done = settle;
  settle = null;
  if (box.open) box.close();
  if (done) done(answer);
}
/** @param {string} title @param {string} body  HTML @param {string} ok @param {boolean} [danger] @returns {Promise<string|null>} */
function open(title, body, ok, danger) {
  finish(null); // one question at a time
  box.innerHTML = `<form novalidate><h2 tabindex="-1">${esc(title)}</h2>${body}
    <div class="row"><button type="button" class="btn" data-act="askno">Cancel</button><button class="primary${danger ? ' stop' : ''}">${esc(ok)}</button></div></form>`;
  const field = $('input', box);
  box.classList.toggle('typing', !!field);
  box.showModal();
  (field || $('h2', box)).focus();
  if (field) field.select();
  return new Promise(resolve => (settle = resolve));
}

/**
 * Asks a yes or no question.
 * @param {{ title: string, text: string, ok: string, danger?: boolean }} q  `ok`: what the yes button says
 * @returns {Promise<boolean>}
 */
export async function ask({ title, text, ok, danger }) {
  problemWith = null;
  return (await open(title, `<p class="ink2">${esc(text)}</p>`, ok, danger)) !== null;
}
/**
 * Asks for a short text. Resolves to it without spaces around it, or to null for Cancel.
 * @param {{ title: string, text?: string, label: string, value?: string, ok: string, problem: (text: string) => string|null }} q
 *   `problem`: why a text can't be used, shown under the box, or null
 * @returns {Promise<string|null>}
 */
export function askText({ title, text = '', label, value = '', ok, problem }) {
  problemWith = problem;
  return open(
    title,
    `${text && `<p class="small ink2">${esc(text)}</p>`}<label class="f">${esc(label)}<input type="text" value="${esc(value)}" autocomplete="off" enterkeyhint="done"></label><p class="small warn" id="askproblem" role="alert"></p>`,
    ok,
  );
}

box.addEventListener('submit', e => {
  e.preventDefault();
  const field = $('input', box),
    text = field ? field.value.trim() : '',
    problem = problemWith && problemWith(text);
  if (problem) {
    $('#askproblem').textContent = problem;
    field.focus();
  } else finish(text);
});
// Escape or the back button. Another question may already be open by the time this arrives.
box.addEventListener('close', () => {
  if (!box.open) finish(null);
});

export const actions = {
  askno() {
    finish(null);
  },
};
