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
}
