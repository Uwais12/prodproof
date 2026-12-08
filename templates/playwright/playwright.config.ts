// Copied from the prodproof templates to the repo root as `playwright.config.ts`.
// Plain @playwright/test: runs in CI with no agent involved.
import { defineConfig, devices } from '@playwright/test';

// Playwright does not read Next.js env files. Load the one named in .prodproof/target.json.
// process.loadEnvFile needs Node >= 20.12; use `dotenv` instead if the repo already depends on it.
try {
  process.loadEnvFile(process.env.PRODPROOF_ENV_FILE ?? '.env.local');
} catch {
  // No env file (CI injects variables directly).
}

const baseURL = process.env.BASE_URL ?? 'http://localhost:3000';
const isCI = !!process.env.CI;

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results/artifacts',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : undefined,
  timeout: 30_000,
  expect: { timeout: 7_500 },

  reporter: [
    ['list'],
    ['json', { outputFile: 'test-results/results.json' }],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
  ],

  // Deletes every row and user tagged `prodproof-test`. Uncomment once the file exists.
  // globalTeardown: './e2e/support/teardown.ts',

  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },

  projects: [
    // Signs in each role once and saves e2e/.auth/<role>.json.
    { name: 'setup', testMatch: /auth\.setup\.ts$/ },
    {
      name: 'desktop',
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile',
      dependencies: ['setup'],
      // Chromium with a phone-sized viewport; switch to devices['iPhone 14'] to cover WebKit.
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],

  // Skipped when BASE_URL points at a preview deployment.
  webServer: /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(baseURL)
    ? {
        command: process.env.PRODPROOF_START ?? 'npm run dev',
        url: baseURL,
        // Reuse a server that is already answering (local dev, or the app CI built and started);
        // start one only when nothing is listening.
        reuseExistingServer: true,
        timeout: 120_000,
        stdout: 'ignore',
        stderr: 'pipe',
      }
    : undefined,
});
