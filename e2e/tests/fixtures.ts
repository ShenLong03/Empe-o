import { test as base, Page, BrowserContext } from "@playwright/test";
import * as fs from "fs";
import { browser, sql } from "./helpers";
import { loginAs, UserKey } from "./session";

/**
 * La app no la abre Playwright: se conecta por CDP al WebView2. Por eso las capturas/trace de fallo
 * no salen solas del fixture `page`; este fixture `app` las adjunta (screenshot + trace + desktop) al fallar.
 */
type App = {
  /** Entra como el usuario pedido (reusa la sesión si ya es ese) y devuelve shell.html. */
  as: (who: UserKey, opts?: { fresh?: boolean }) => Promise<Page>;
  page: () => Page;
};

export const test = base.extend<{ app: App }>({
  app: async ({}, use, testInfo) => {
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
      as: async (who, opts) => {
        // El trace con capturas sobre una página NUEVA del WebView2 (shell tras ingresar) la deja colgada:
        // se corta antes de cualquier ingreso y se reanuda sobre el shell que queda.
        if (tracing) { try { await ctx!.tracing.stop(); } catch { /* reinicio de la app */ } tracing = false; }
        current = await loginAs(who, opts);
        await startTrace(current);
        return current;
      },
      page: () => { if (!current) throw new Error("app.as() no fue llamado"); return current; },
    };
    await browser();
    await use(app);
    const failed = testInfo.status !== testInfo.expectedStatus;
    if (failed && current && !current.isClosed()) {
      try {
        const png = testInfo.outputPath("pantalla.png");
        await current.screenshot({ path: png, fullPage: false });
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
