import { Page, Locator, expect } from "@playwright/test";
import { BasePage } from "../base-page";

/** Vista Clientes del shell + modales Nuevo / Editar cliente. */
export class ClientesPage extends BasePage {
  readonly search: Locator;
  readonly list: Locator;
  readonly detail: Locator;

  constructor(page: Page) {
    super(page);
    this.search = page.getByPlaceholder("Cédula o nombre del cliente…");
    this.list = page.locator("#clist");
    this.detail = page.locator("#cdetail");
  }

  async open(): Promise<void> { await this.nav("Clientes"); }

  async filter(chip: "Con empeños activos" | "Sin activos" | "Todos"): Promise<void> {
    await this.page.locator("#cchips .chip", { hasText: chip }).click();
  }

  row(text: string): Locator { return this.list.locator(".erow", { hasText: text }); }

  async find(q: string): Promise<void> {
    await this.filter("Todos");
    await this.search.fill(q);
    await expect(this.row(q).first()).toBeVisible({ timeout: 30_000 });
  }

  async select(text: string): Promise<void> {
    await this.row(text).first().click();
    await expect(this.detail.getByRole("button", { name: "Editar" })).toBeVisible();
  }

  async editarNombre(nuevo: string): Promise<void> {
    await this.detail.getByRole("button", { name: "Editar" }).click();
    await this.expectModalOpen("ceov");
    await this.modal("ceov").getByLabel("Nombre completo").fill(nuevo);
    await this.page.locator("#ceSave").click();
  }
}
