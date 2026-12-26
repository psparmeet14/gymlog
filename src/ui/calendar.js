// @ts-check
/* Training days on the Plan screen: puts a weekly event with an alert in the phone's calendar. */
import { DAYS, TIMES, ALERT_BEFORE, spreadDays, calendarPath, trainingFile } from '../core/calendar.js';
import { S } from '../store.js';
import { today, now } from '../clock.js';
import { $, saveFile, isIOS } from './common.js';
import { toast } from './toast.js';

/** Chosen days, or null for a spread that fits Sessions / week. The calendar keeps the event, so this isn't saved. @type {string[]|null} */
let picked = null;
let time = '18:00';
const days = () => picked || spreadDays(S.settings.target);

export function calendarCard() {
  const on = days(),
    none = !on.length;
  // An iPhone offers to add the event only when it opens the file from a web address, so the site has one for every choice.
  const buttons = !isIOS()
    ? `<button class="btn wide" data-act="calsave"${none ? ' disabled' : ''}>Save calendar file</button>`
    : `<a class="primary wide" data-act="caladd"${none ? ' aria-disabled="true"' : ` href="${calendarPath(on, time)}"`}>Add to Calendar</a>
      <button class="link tall" data-act="calsave"${none ? ' disabled' : ''}>Save the file instead</button>`;
  const how = isIOS()
    ? 'To change your days later, delete the old event in Calendar and add a new one.'
    : 'Open the file to add it to your calendar. For Google Calendar, import it on a computer: calendar.google.com, Settings, Import & export. To change your days later, delete the old event first.';
  return `<section class="card" id="training"><h3>Training days</h3>
    <p class="small ink2">Puts a session in your calendar on these days, every week, with an alert ${ALERT_BEFORE} minutes before.</p>
    <div class="days" role="group" aria-label="Days">${DAYS.map(d => `<button data-act="calday" data-day="${d.code}" aria-pressed="${on.includes(d.code)}">${d.label}</button>`).join('')}</div>
    <label class="f">Time<select data-chg="caltime">${TIMES.map(t => `<option${t === time ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    ${buttons}
    <p class="small ink2">${none ? 'Pick at least one day.' : how}</p></section>`;
}
/** Draws only this card again, so the rest of the screen stays where it was. */
const redraw = () => ($('#training').outerHTML = calendarCard());

export const actions = {
  calday(b) {
    const day = b.dataset.day,
      on = days();
    picked = on.includes(day) ? on.filter(d => d !== day) : [...on, day];
    redraw();
    $(`[data-day="${day}"]`).focus();
  },
  /** The link opens the file; this only steps in when it can't. */
  caladd(b, e) {
    if (navigator.onLine) return;
    e.preventDefault();
    toast('Adding to Calendar needs a connection. Try again online, or save the file instead.');
  },
  calsave() {
    // The file names its time zone, because some calendars read times without one as UTC.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
      offsetAt = ms => -new Date(ms).getTimezoneOffset();
    const text = trainingFile({ days: days(), time, from: today(), stamp: now(), zone, offsetAt });
    saveFile('gymlog-training-days.ics', text, 'text/calendar');
  },
};
export const changes = {
  caltime(el) {
    time = el.value;
    redraw();
    $('[data-chg="caltime"]').focus();
  },
};
