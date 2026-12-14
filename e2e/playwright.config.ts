import { defineConfig } from "@playwright/test";

// La suite maneja la app de escritorio REAL (WinForms + WebView2) por CDP: UNA app, UNA base (EmpenoE2E),
// UN ingreso como Admin para todo lo administrativo y UN cambio a Yendry al final. Por eso workers: 1 y sin
// reintentos (un reintento repetiría cobros sobre datos ya cambiados).
// Orden: proyecto "admin" (todo menos @empleado) y después "empleado" (@empleado: C3 y cierre de sesión).
export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 900_000,   // un cambio de usuario corre el barrido de intereses (3–14 min medidos)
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
  projects: [
    { name: "admin", grepInvert: /@empleado/ },
    // Sin `dependencies` a propósito: un fallo de Admin no debe saltear las pruebas de la empleada.
    { name: "empleado", grep: /@empleado/ },
  ],
});
