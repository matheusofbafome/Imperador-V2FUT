import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const chromiumPath = existsSync('/repl/tools/bin/chromium') ? '/repl/tools/bin/chromium' : undefined;

export default defineConfig({
  testDir: './tests/browser',
  testMatch: 'visual-regression.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 90000,
  expect: { timeout: 15000 },
  outputDir: '../.local/v1-implementation/visual-results',
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:8881',
    browserName: 'chromium',
    launchOptions: chromiumPath ? { executablePath: chromiumPath } : undefined,
    headless: true,
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
    colorScheme: 'dark',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'V1_WEB_PORT=8881 V1_API_PORT=8882 node scripts/test-server.mjs',
    url: 'http://127.0.0.1:8881/api/session',
    timeout: 90000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10000 },
  },
});
