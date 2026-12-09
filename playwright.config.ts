import { defineConfig, devices } from 'playwright/test';

// Inspection only: agents use `npm run inspect` to look at the UI. No visual-regression tests.
export default defineConfig({
  projects: [
    { name: 'mobile', use: { ...devices['iPhone 15'] } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
});
