import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL: 'http://127.0.0.1:3107',
    launchOptions: { executablePath: process.env.KOTOBA_CHROMIUM },
  },
  webServer: { command: 'npm run preview -- --port 3107 --strictPort --bypass-lock', url: 'http://127.0.0.1:3107', reuseExistingServer: false },
})
