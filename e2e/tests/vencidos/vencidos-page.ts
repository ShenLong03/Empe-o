import { Page, Locator, expect } from "@playwright/test";
import { BasePage } from "../base-page";
import { USERS, appPid, uia } from "../helpers";

/** Reportes → pestaña "Cartera vencida" (pide PIN al abrir). */
export class VencidosPage extends BasePage {
  readonly search: Locator;
  readonly rows: Locator;

  constructor(page: Page) {
    super(page);
    this.search = page.getByPlaceholder("Buscar N° de empeño, cliente o cédula…");
    this.rows = page.locator("#rpv-rows tr");
  }

  async open(pin = USERS.admin.pin): Promise<void> {
    await this.nav("Reportes");
    await this.page.locator("#rtabs .chip", { hasText: "Cartera vencida" }).click();
    // El PIN se pide solo la primera vez que se abre la pestaña en la sesión del shell.
    const r = await uia("pin", { Value: pin, ProcessId: appPid(), TimeoutMs: 6000 });
    if (!r.ok) await this.reload();
    await expect(this.rows.first()).not.toContainText("Cargando", { timeout: 60_000 });
    await this.search.fill("");   // el buscador conserva el texto de la visita anterior
  }

  async reload(): Promise<void> {
    await this.page.locator("#rpv-ver").click();
    await expect(this.rows.first()).not.toContainText("Cargando", { timeout: 60_000 });
  }

  async ids(): Promise<number[]> {
    const firsts = await this.rows.locator("td:first-child").allInnerTexts();
    return firsts.map((t) => parseInt(t.replace("#", ""), 10)).filter((n) => !isNaN(n));
  }

  async filtrar(q: string): Promise<void> { await this.search.fill(q); }

  row(id: number): Locator { return this.rows.filter({ has: this.page.locator(`td:first-child`, { hasText: new RegExp(`^#${id}$`) }) }); }

  async sacar(id: number): Promise<string> {
    const dlg = await this.acceptNextDialog();
    await this.row(id).getByRole("button", { name: "Sacar" }).click();
    return dlg();
  }
}
