import { defineConfig } from "@playwright/test";

// La suite maneja la app de escritorio REAL (WinForms + WebView2) por CDP: un solo proceso, una sola base
// (EmpenoE2E). Por eso workers: 1 y sin reintentos (un reintento repetiría cobros sobre datos ya cambiados).
export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 900_000,   // cada ingreso/cambio de usuario corre el barrido de intereses (minutos)
  expect: { timeout: 20_000 },
  globalSetup: require.resolve("./tests/global-setup"),
  globalTeardown: require.resolve("./tests/global-teardown"),
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  outputDir: "test-results",
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 20_000,
  },
});
