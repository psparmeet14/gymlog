// @ts-check
/* Gymlog: local-first workout log. All data stays in this browser (localStorage), and in the person's account once they turn on automatic backup.
   Entry point: connects the page, loads the saved data and draws the first screen. */
import * as store from './store.js';
import { S } from './store.js';
import { render } from './ui/common.js';
import { importData } from './ui/backup.js';
import { start } from './ui/app.js';
import { openCalculator } from './ui/learn.js';
import { watchForUpdates } from './ui/update.js';
import * as sync from './ui/sync.js';

start();
/** @type {any} */ (window).gymlog = { importData, state: () => S, render }; // for debugging from the console
/** @type {any} */ (window).Snapshots = store.Snapshots; // for debugging and the browser tests
watchForUpdates();
store.start();
render();
sync.start();
if (location.hash === '#numbers' && !store.recovery) openCalculator(); // the link on learn.html
