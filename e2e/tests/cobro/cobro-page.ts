import { Page, Locator, expect } from "@playwright/test";
import { BasePage } from "../base-page";
import { money } from "../helpers";

/** Modal "Cobrar / Abonar" (#cobv). */
export class CobroPage extends BasePage {
  readonly root: Locator;
  readonly interes: Locator;
  readonly capital: Locator;
  readonly total: Locator;
  readonly error: Locator;
  readonly cuotas: Locator;

  constructor(page: Page) {
    super(page);
    this.root = page.locator("#cobv");
    this.interes = page.getByLabel("Interés a pagar");
    this.capital = page.getByLabel("Abono a capital");
    this.total = page.locator("#cob-total");
    this.error = page.locator("#cob-err");
    this.cuotas = page.locator("#cob-cuotas label");
  }

  async waitLoaded(): Promise<void> {
    await this.expectModalOpen("cobv");
    await expect(this.page.locator("#cob-kpis .kpi").first()).toBeVisible({ timeout: 60_000 });
  }

  /** KPI "Interés pendiente" (montoMinimo: lo que hay que cubrir para abonar). */
  async interesPendiente(): Promise<number> {
    return money(await this.page.locator("#cob-kpis .kpi").nth(1).locator(".val .num").innerText());
  }
  async capitalPendiente(): Promise<number> {
    return money(await this.page.locator("#cob-kpis .kpi").nth(0).locator(".val .num").innerText());
  }
  async cuotaTexts(): Promise<string[]> { return this.cuotas.allInnerTexts(); }

  async setInteres(v: number): Promise<void> { await this.interes.fill(String(v)); }
  async setCapital(v: number): Promise<void> { await this.capital.fill(String(v)); }

  /** Botón "Cancelar" del pie que arma la cancelación total (interés pendiente + capital completo). */
  async armarCancelacion(): Promise<void> { await this.page.locator("#cobSacar").click(); }

  async submit(): Promise<void> { await this.page.locator("#cobSave").click(); }
}
