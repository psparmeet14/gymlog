// @ts-check
/* Gymlog: local-first workout log. All data stays in this browser (localStorage); nothing is sent anywhere.
   Entry point: connects the page, loads the saved data and draws the first screen. */
import * as store from './store.js';
import { S } from './store.js';
import { render } from './ui/common.js';
import { importData } from './ui/backup.js';
import { start } from './ui/app.js';

start();
/** @type {any} */ (window).gymlog = { importData, state: () => S, render };     // for debugging from the console
/** @type {any} */ (window).Snapshots = store.Snapshots;                       // for debugging and the browser tests
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
store.start();
render();
