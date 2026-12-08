import { Page, expect } from "@playwright/test";
import { BasePage } from "../base-page";
import { money } from "../helpers";

/** Vista Caja + modal de cierre (vista previa). */
export class CajaPage extends BasePage {
  constructor(page: Page) { super(page); }

  async open(): Promise<void> { await this.nav("Caja"); }

  /** Abre "Realizar cierre de caja" y devuelve las líneas de la vista previa { concepto: valor }. */
  async cierrePreview(): Promise<Record<string, number>> {
    await this.page.getByRole("button", { name: "Realizar cierre de caja" }).click();
    await this.expectModalOpen("cierrev");
    const rows = this.page.locator("#cie-lineas tr");
    await expect(rows.first()).not.toContainText("Sin datos", { timeout: 60_000 });
    const out: Record<string, number> = {};
    for (const r of await rows.all()) {
      const tds = await r.locator("td").allInnerTexts();
      if (tds.length >= 2) out[tds[0].trim()] = money(tds[1]);
    }
    return out;
  }

  async cerrarPreview(): Promise<void> {
    await this.page.locator("#cieCancel").click();
    await this.expectModalClosed("cierrev", 10_000);
  }

  /**
   * KPIs y movimientos del día de la vista Caja. La vista solo pide "loadCaja" la 1ª vez que se entra, así que se
   * vuelve a pedir el mismo mensaje del shell (limpiando antes para esperar el repintado).
   */
  async resumen(): Promise<{ prestado: number; nEmp: number; movimientos: number; operaciones: number; ids: number[] }> {
    await this.page.evaluate(() => {
      document.getElementById("cajakpis")!.innerHTML = "";
      document.getElementById("caja-movn")!.textContent = "";
      (window as any).chrome.webview.postMessage(JSON.stringify({ type: "loadCaja" }));
    });
    const kpis = this.page.locator("#cajakpis .kpi");
    await expect(kpis).toHaveCount(4, { timeout: 60_000 });
    await expect(this.page.locator("#caja-movn")).toContainText("operaciones", { timeout: 60_000 });
    const n = (s: string) => parseInt(s.replace(/\D/g, "") || "0", 10);
    const prest = kpis.nth(1);
    return {
      prestado: money(await prest.locator(".val .num").innerText()),
      nEmp: n(await prest.locator(".meta").innerText()),
      movimientos: n(await kpis.nth(3).locator(".val .num").innerText()),
      operaciones: n(await this.page.locator("#caja-movn").innerText()),
      ids: (await this.page.locator("#caja-mov tr td:nth-child(3)").allInnerTexts()).map((t) => n(t)),
    };
  }
}
