// Browser tests of automatic backup, against Firebase's emulators: npm run test:sync starts them, runs this and stops them.
import { defineConfig } from '@playwright/test';
import base from './playwright.config.mjs';

export default defineConfig({ ...base, testDir: 'tests/sync', testIgnore: [], timeout: 45_000 });
