import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'tests',
  testIgnore: 'unit/**',          // unit tests run on Node's own test runner: npm run test:unit
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices['Pixel 7'],
    // The service worker would serve cached files and hide request routing from the tests.
    serviceWorkers: 'block',
    trace: 'off',
  },
  projects: [{ name: 'chromium' }],
  webServer: {
    command: 'node tests/server.mjs',
    url: `http://localhost:${PORT}/index.html`,
    reuseExistingServer: !process.env.CI,
  },
});
