import { defineConfig } from '@playwright/test';
import type { Options } from './tests/e2e/support.ts';

const port = Number(process.env.E2E_PORT ?? 8799);

/** Runs against the production build served by the Worker in mock mode. Build first. */
export default defineConfig<Options>({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'pt-BR',
    trace: { mode: 'retain-on-failure', screenshots: false },
  },
  projects: [
    // Static orb and the light browser: the whole site, fast.
    { name: 'site', testIgnore: 'orb.spec.ts' },
    // Full Chromium with the GPU, for the WebGL orb.
    {
      name: 'orb',
      testMatch: 'orb.spec.ts',
      use: {
        liveOrb: true,
        channel: 'chromium',
        launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist'] },
      },
    },
  ],
  webServer: {
    // Its own inspector port and state, so it can run beside `npm run dev`.
    command: `npx wrangler dev --env mock --port ${port} --inspector-port 0 --persist-to .wrangler/e2e`,
    cwd: 'apps/worker',
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 45_000,
  },
});
