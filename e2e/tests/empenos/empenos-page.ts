import { Page, Locator, expect } from "@playwright/test";
import { BasePage } from "../base-page";
import { money } from "../helpers";

/** Vista Empeños del shell: lista, búsqueda, chips, ficha y sus acciones. */
export class EmpenosPage extends BasePage {
  readonly search: Locator;
  readonly list: Locator;
  readonly detail: Locator;
  readonly count: Locator;

  constructor(page: Page) {
    super(page);
    this.search = page.getByPlaceholder("Buscar cédula, nombre, prenda o N°…");
    this.list = page.locator("#elist");
    this.detail = page.locator("#edetail");
    this.count = page.locator("#ecnt");
  }

  async open(): Promise<void> {
    await this.nav("Empeños");
  }

  async filter(chip: "Activos" | "Vencidos" | "Perdidos" | "Anulados" | "Todo"): Promise<void> {
    await this.page.locator("#echips .chip", { hasText: chip }).click();
  }

  /** Escribe en el buscador y espera la respuesta del servidor (searchEmpenos). */
  async searchFor(q: string): Promise<void> {
    await this.search.fill("");
    await this.search.fill(q);
    await expect(this.count).toContainText("encontrado", { timeout: 30_000 });
    await this.page.waitForTimeout(1200); // debounce 250 ms + ida y vuelta al C#
  }

  rows(): Locator { return this.list.locator(".erow"); }
  row(id: number): Locator { return this.list.locator(`.erow[data-id="${id}"]`); }

  async listedIds(): Promise<number[]> {
    return (await this.rows().evaluateAll((els) => els.map((e) => +(e as HTMLElement).dataset.id!)));
  }

  /** Busca por número y abre la ficha del empeño. */
  async openEmpeno(id: number, chip: "Activos" | "Todo" = "Activos"): Promise<void> {
    await this.filter(chip);
    await this.searchFor(String(id));
    // Tras un cobro/cancelación la lista se repinta sola (y deselecciona): reintentar la selección.
    await expect(async () => {
      await this.row(id).click({ timeout: 5_000 });
      await expect(this.detail.locator(".fhead .big")).toContainText(`#${id}`, { timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    // La ficha termina de cargar cuando llegan las cuotas (empenoDet).
    await expect(this.detail.getByText("Cargando…")).toHaveCount(0, { timeout: 60_000 });
  }

  async vence(): Promise<string> {
    return ((await this.detail.locator(".fhead .meta b").first().textContent()) || "").trim();
  }

  async estadoBadge(): Promise<string> {
    return ((await this.detail.locator(".fhead .badge").textContent()) || "").trim();
  }

  /** Mini-contadores del día del toolbar (#emp-dia): "Prestado hoy" y su "N empeños nuevos hoy". */
  async diaResumen(): Promise<{ prestado: number; nEmp: number }> {
    const st = this.page.locator("#emp-dia .mstat").first();
    await expect(st).toBeVisible({ timeout: 60_000 });
    return {
      prestado: money(await st.locator(".v").innerText()),
      nEmp: parseInt(((await st.getAttribute("title")) || "").replace(/\D/g, "") || "0", 10),
    };
  }

  async clickCobrar(): Promise<void> { await this.detail.getByRole("button", { name: "Cobrar" }).click(); }
  async clickEstado(): Promise<void> { await this.detail.getByRole("button", { name: /Estado/ }).click(); }
  async clickReimprimir(): Promise<void> { await this.detail.getByRole("button", { name: "Reimprimir" }).last().click(); }
  async subtab(name: "Cuotas" | "Pagos"): Promise<void> { await this.detail.locator(".subtabs button", { hasText: name }).click(); }

  /** Chooser "Cambiar estado": elige el estado y confirma (el PIN lo pone el test por UIA). */
  async chooseEstado(nombre: string): Promise<void> {
    await this.expectModalOpen("cst");
    const dlg = await this.acceptNextDialog();
    await this.page.locator("#cst-btns button", { hasText: nombre }).click();
    await dlg();
  }

  /** Chooser Reimprimir → Comprobante. */
  async reprintComprobante(): Promise<void> {
    await this.clickReimprimir();
    await this.expectModalOpen("rip");
    await this.page.locator("#rip-comp").click();
  }
}
