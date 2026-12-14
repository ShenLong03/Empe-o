import { test as base, Page, BrowserContext } from "@playwright/test";
import * as fs from "fs";
import { CDP_URL, browser, currentShell, launchApp, sql } from "./helpers";
import { loginAs, UserKey } from "./session";

/**
 * UNA sola app para toda la corrida: el fixture de worker `session` la abre (si no está corriendo), se conecta
 * por CDP y entra como Admin una vez. Cada test reusa esa misma sesión (navega dentro del dashboard y limpia
 * los modales entre tests). Solo se relanza si la conexión CDP/WebView2 murió (recuperación).
 * Las capturas/trace de fallo se adjuntan desde acá porque la página no la abre Playwright.
 */
type App = {
  /** Devuelve shell.html con `who` logueado; reusa la sesión si ya es ese usuario (no re-ingresa). */
  as: (who: UserKey) => Promise<Page>;
  page: () => Page;
};

async function cdpVivo(): Promise<boolean> {
  try { const r = await fetch(CDP_URL + "/json/list"); return r.ok; } catch { return false; }
}

export const test = base.extend<{ app: App }, { session: { ready: true } }>({
  session: [async ({}, use) => {
    if (!(await cdpVivo())) await launchApp();
    await browser();
    if (!(await currentShell())) await loginAs("admin", { firstOfDay: true });
    await use({ ready: true });
  }, { scope: "worker", timeout: 1_200_000 }],

  app: async ({ session }, use, testInfo) => {
    void session;
    let current = null as Page | null;
    let ctx = null as BrowserContext | null;
    let tracing = false;
    const startTrace = async (p: Page) => {
      try {
        if (tracing) return;
        ctx = p.context();
        await ctx.tracing.start({ screenshots: true, snapshots: true, title: testInfo.title });
        tracing = true;
      } catch { tracing = false; }
    };
    const app: App = {
      as: async (who) => {
        // Recuperación: si la app o el CDP murieron, se relanza (único caso de relanzamiento).
        if (!(await cdpVivo())) await launchApp();
        // El trace con capturas sobre una página NUEVA del WebView2 la deja colgada: se corta antes de un ingreso.
        if (tracing) { try { await ctx!.tracing.stop(); } catch { /* sin trace */ } tracing = false; }
        current = await loginAs(who);
        // Estado limpio de la UI entre tests: sin modales abiertos.
        await current.evaluate(() => document.querySelectorAll(".cliov.show").forEach((m) => m.classList.remove("show"))).catch(() => {});
        await startTrace(current);
        return current;
      },
      page: () => { if (!current) throw new Error("app.as() no fue llamado"); return current; },
    };
    await use(app);
    const failed = testInfo.status !== testInfo.expectedStatus;
    const shot = (await currentShell().catch(() => undefined)) || current;
    if (failed && shot && !shot.isClosed()) {
      try {
        const png = testInfo.outputPath("pantalla.png");
        await shot.screenshot({ path: png, fullPage: false, timeout: 10_000 });
        await testInfo.attach("pantalla", { path: png, contentType: "image/png" });
      } catch { /* página cerrada */ }
    }
    if (tracing && ctx) {
      try {
        const zip = testInfo.outputPath("trace.zip");
        if (failed) { await (ctx as BrowserContext).tracing.stop({ path: zip }); await testInfo.attach("trace", { path: zip, contentType: "application/zip" }); }
        else await (ctx as BrowserContext).tracing.stop();
      } catch { /* sin trace */ }
    }
  },
});

export { expect } from "@playwright/test";

/** Adjunta una consulta SQL como evidencia del test. */
export async function attachSql(name: string, query: string): Promise<any[]> {
  const rows = sql(query);
  await base.info().attach(name, { body: JSON.stringify(rows, null, 2), contentType: "application/json" });
  return rows;
}
export async function attachFile(name: string, file: string, contentType = "application/pdf"): Promise<void> {
  if (fs.existsSync(file)) await base.info().attach(name, { path: file, contentType });
}
