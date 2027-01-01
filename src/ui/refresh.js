// @ts-check
/* Draws the screen again after data came from another device or another tab, without getting in the way of what the person is doing. */
import { S, save, onChange, keepCopy } from '../store.js';
import { $, ui, view, render } from './common.js';
import { makeDraft, nextPlan } from './log.js';

/** True while a question or dialog is open. The one about signing out doesn't count: it holds nothing of the log, and syncs before it removes it. */
const asking = () => [...document.querySelectorAll('dialog[open]')].some(d => !$('#signout', d));
/** True while something on the screen is being typed in or chosen. */
const typing = () => {
  const el = document.activeElement;
  return view.contains(el) && el.matches('input:not([type="checkbox"]), select');
};
let waiting = false;

/** Draws the screen, keeping what was typed but not saved yet, and which explanations are open. */
function redraw() {
  waiting = false;
  const title = d => $('summary', d).textContent.replace(/\d+/g, ''),
    open = new Set([...view.querySelectorAll('details[open]')].map(title)),
    typed = [...view.querySelectorAll('input[id]')].filter(
      el => el.value !== el.defaultValue || el.checked !== el.defaultChecked,
    );
  render();
  for (const d of view.querySelectorAll('details')) if (open.has(title(d))) d.open = true;
  for (const { id, value, checked } of typed) {
    const el = $(`#${id}`, view);
    if (el) Object.assign(el, { value, checked });
  }
}
/** Draws the screen now, or as soon as the person is done with the field or dialog they are in. */
export function refresh() {
  waiting = asking() || typing();
  if (!waiting) redraw();
}
const later = () =>
  setTimeout(() => {
    if (waiting) refresh();
  }, 300);
document.addEventListener('focusout', later);
for (const d of document.querySelectorAll('dialog')) d.addEventListener('close', later);

/** Resolves once the data may change: no question is open, and nobody is typing on Plan, where rows are known by their place. */
export const ready = () =>
  /** @type {Promise<void>} */ (
    new Promise(done => {
      const look = () => (asking() || (ui.tab === 'plan' && typing()) ? setTimeout(look, 300) : done());
      look();
    })
  );
/**
 * To be called just before the data changes; what it returns is called just after.
 * Today's workout is worked out again from the new data, unless the person has done anything with it.
 */
export function aroundChange() {
  const untouched =
    S.draft && S.plan.length && !typing() && JSON.stringify(S.draft) === JSON.stringify(makeDraft(nextPlan()));
  const edited = S.draft && S.draft.editId,
    look = () => JSON.stringify(S.sessions.find(s => s.id === edited)),
    before = edited && look();
  return () => {
    // Saving the edit replaces the session, so what the other device made of it is kept first.
    if (edited && look() !== before) keepCopy('Changed on another device during an edit', S);
    if (untouched) {
      S.draft = null;
      save();
    }
    refresh();
  };
}

// Another tab's data is in place already, so a half-typed field can't wait.
onChange(what => {
  if (what === 'replaced') redraw();
});
