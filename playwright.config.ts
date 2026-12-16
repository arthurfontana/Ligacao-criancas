import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * Testes ponta a ponta (SPEC §9) contra o build de produção com o provedor simulado (LIVE_MOCK=1).
 * Rode `npm run build` antes: os dois servidores abaixo usam o mesmo build.
 * - 3200: ligação normal (10 minutos).
 * - 3201: ligação de 0,3 minuto (cenário 5: despedida automática em 9 s).
 */
const WAV = path.resolve(__dirname, "tests/e2e/fixtures/fala-crianca.wav");
const CI = !!process.env.CI;
const ENV_BASE = { LIVE_MOCK: "1", APP_ACCESS_CODE: "teste123" };

const PORTA = 3200;
const PORTA_CURTA = 3201; // usada em tests/e2e/tempo.spec.ts

export default defineConfig({
  testDir: "tests/e2e",
  // áudio e tempo reais: um teste por vez
  workers: 1,
  fullyParallel: false,
  retries: CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  forbidOnly: CI,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORTA}`,
    trace: "off",
    ...devices["Desktop Chrome"],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: false,
    isMobile: false,
    locale: "pt-BR",
    permissions: ["microphone"],
    launchOptions: {
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${WAV}`,
        "--autoplay-policy=no-user-gesture-required",
      ],
    },
  },
  projects: [{ name: "chromium" }],
  webServer: [
    {
      command: `npx next start -p ${PORTA}`,
      url: `http://localhost:${PORTA}`,
      env: { ...ENV_BASE, CALL_MAX_MINUTES: "10" },
      reuseExistingServer: !CI,
      timeout: 120_000,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: `npx next start -p ${PORTA_CURTA}`,
      url: `http://localhost:${PORTA_CURTA}`,
      env: { ...ENV_BASE, CALL_MAX_MINUTES: "0.3" },
      reuseExistingServer: !CI,
      timeout: 120_000,
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
