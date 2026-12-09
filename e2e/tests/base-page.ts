import { Page, Locator, expect } from "@playwright/test";

/** Base de todas las páginas del shell (shell.html dentro del WebView2). */
export class BasePage {
  constructor(protected page: Page) {}

  /** Navega por el menú lateral (Tablero, Empeños, Clientes, Caja, Reportes, Configuración, Bitácora). */
  async nav(label: string): Promise<void> {
    await this.page.locator("#nav a", { hasText: label }).click();
    await expect(this.page.locator("#crumbtxt")).toHaveText(label);
  }

  /** Overlays modales del shell (.cliov) — visibles con la clase show. */
  modal(id: string): Locator {
    return this.page.locator(`#${id}`);
  }

  async expectModalOpen(id: string): Promise<void> {
    await expect(this.modal(id)).toHaveClass(/show/);
  }

  async expectModalClosed(id: string, timeout = 120_000): Promise<void> {
    await expect(this.modal(id)).not.toHaveClass(/show/, { timeout });
  }

  /**
   * Acepta el próximo confirm() del WebView y devuelve su texto. El evento "dialog" de CDP no es fiable en
   * WebView2 ("No dialog is showing"), así que se reemplaza confirm() SOLO para la siguiente llamada, desde el test.
   */
  async acceptNextDialog(): Promise<() => Promise<string>> {
    await this.page.evaluate(() => {
      const w = window as any;
      const orig = w.__origConfirm || window.confirm;
      w.__origConfirm = orig;
      w.__lastConfirm = null;
      window.confirm = (msg?: string) => { w.__lastConfirm = String(msg); window.confirm = orig; return true; };
    });
    return async () => {
      await expect.poll(() => this.page.evaluate(() => (window as any).__lastConfirm), { timeout: 10_000 }).not.toBeNull();
      return this.page.evaluate(() => (window as any).__lastConfirm as string);
    };
  }

  async userName(): Promise<string> {
    return ((await this.page.locator("#uname").textContent()) || "").trim();
  }
}
