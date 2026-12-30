import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  testDir: fileURLToPath(new URL('.', import.meta.url)),
  testMatch: 'channels.spec.mjs',
  outputDir: fileURLToPath(new URL('./.results', import.meta.url)),
  workers: 1,
  timeout: 90 * 60 * 1000,
  reporter: 'list',
  use: {
    browserName: 'chromium', channel: 'chrome',
    viewport: { width: 1280, height: 770 }, deviceScaleFactor: 1,
    launchOptions: { args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] },
  },
});
