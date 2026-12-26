// @ts-check
/* The only place the app reads the clock, so everything else can take today's date as an argument. */
import { iso } from './core/dates.js';

export const today = () => iso(new Date());
export const thisYear = () => new Date().getFullYear();
export const now = () => Date.now();
