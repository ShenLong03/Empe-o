import { Page, Locator, expect } from "@playwright/test";
import { BasePage } from "../base-page";
import { USERS, enterPin, sqlOne } from "../helpers";

/** Modal "Nuevo empeño" de la vista Empeños. */
export class NuevoEmpenoPage extends BasePage {
  readonly cliente: Locator;
  readonly desc: Locator;
  readonly monto: Locator;
  readonly plan: Locator;
  readonly save: Locator;
  readonly error: Locator;

  constructor(page: Page) {
    super(page);
    this.cliente = page.locator("#nev-cliq");
    this.desc = page.locator("#nev-desc");
    this.monto = page.locator("#nev-monto");
    this.plan = page.locator("#nev-plan");
    this.save = page.locator("#nevSave");
    this.error = page.locator("#nev-err");
  }

  async open(): Promise<void> {
    await this.page.getByRole("button", { name: "Nuevo empeño" }).click();
    await expect(this.cliente).toBeVisible();
  }

  async elegirCliente(nombre: string): Promise<void> {
    await this.cliente.fill(nombre);
    await this.page.locator("#nev-clist .nevrow", { hasText: nombre }).first().click();
    await expect(this.page.locator("#nev-clisel")).toContainText(nombre);
  }

  /** Crea el empeño (solo comprobante, sin contrato) con PIN y devuelve el número creado. */
  async crear(desc: string, monto: number): Promise<{ id: number; planId: number }> {
    await this.desc.fill(desc);
    await this.monto.fill(String(monto));
    const planId = +(await this.plan.inputValue());
    // "¿Imprimir también el CONTRATO?" → Cancelar = solo comprobante (confirm() stub de una sola vez, desde el test).
    await this.page.evaluate(() => { const o = window.confirm; window.confirm = () => { window.confirm = o; return false; }; });
    await this.save.click();
    await enterPin(USERS.admin.pin);
    await expect(this.cliente).toBeHidden({ timeout: 180_000 });
    const row = sqlOne(`SELECT TOP 1 EmpenoId, InteresId FROM Empenoes WHERE Descripcion='${desc.replace(/'/g, "''")}' ORDER BY EmpenoId DESC`);
    return { id: row.EmpenoId, planId };
  }
}
