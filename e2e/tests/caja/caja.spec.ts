import { test, expect, attachSql } from "../fixtures";
import { CajaPage } from "./caja-page";
import { EmpenosPage } from "../empenos/empenos-page";
import { NuevoEmpenoPage } from "../empenos/nuevo-empeno-page";
import { CobroPage } from "../cobro/cobro-page";
import { Page } from "@playwright/test";
import { USERS, ddmmyyyy, enterPin, prints, sqlOne, waitPrints } from "../helpers";

/** Pide un mensaje al C# del shell y devuelve los datos que llegan a su callback `cb` (no repinta la UI). */
async function hostData(page: Page, msg: Record<string, unknown>, cb: string): Promise<any> {
  await page.evaluate(({ msg, cb }) => {
    const w = window as any;
    const orig = w[cb];
    w.__hostData = undefined;
    w[cb] = (d: any) => { w[cb] = orig; w.__hostData = d; };
    w.chrome.webview.postMessage(JSON.stringify(msg));
  }, { msg, cb });
  await expect.poll(() => page.evaluate(() => (window as any).__hostData !== undefined), { timeout: 60_000 }).toBe(true);
  return page.evaluate(() => (window as any).__hostData);
}

/** Egresos de HOY en el reporte "Ingresos vs. Egresos" y en la serie del tablero (último punto = hoy). */
async function egresosHoy(page: Page): Promise<{ reporte: number; ids: number[]; serie: number }> {
  const hoy = ddmmyyyy(new Date());
  const rep = await hostData(page, { type: "loadRepIngresos", desde: hoy, hasta: hoy }, "renderRepIngresos");
  const ser = await hostData(page, { type: "range", index: 0 }, "updateSerie");
  return {
    reporte: rep.totalEgresos,
    ids: (rep.filas as any[]).filter((f) => f.egreso != null).map((f) => f.id),
    serie: ser.egresos[ser.egresos.length - 1],
  };
}

test.describe("Caja", () => {
  test("C6: empeño y retiro el mismo día aparece en Monto Empeños y en Cancelados; el acumulado no cambia",
    { tag: ["@critical", "@e2e", "@grupoA", "@caja", "@C6-E2E-001"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const caja = new CajaPage(page);
      await caja.open();
      const antes = await caja.cierrePreview();
      await test.info().attach("cierre-antes", { body: JSON.stringify(antes, null, 2), contentType: "application/json" });
      await caja.cerrarPreview();

      // Empeño nuevo HOY por la UI y retiro total el mismo día. La app exige cubrir la 1ª cuota (₡5.000 sobre ₡50.000)
      // para retirar: se usa el botón "Cancelar" del modal, que arma interés pendiente + capital completo.
      const e = new EmpenosPage(page);
      await e.open();
      const nev = new NuevoEmpenoPage(page);
      await nev.open();
      await nev.elegirCliente("E2E CLIENTE PRUEBA");
      let before = prints().length;
      const { id } = await nev.crear("E2E C6 empeño y retiro mismo día", 50000);
      await waitPrints(before, 1);
      await e.openEmpeno(id);
      await e.clickCobrar();
      const c = new CobroPage(page);
      await c.waitLoaded();
      await c.armarCancelacion();
      await expect(c.capital).toHaveValue("50000");
      const interes = parseFloat(await c.interes.inputValue());
      before = prints().length;
      await c.submit();
      await enterPin(USERS.admin.pin);
      await c.expectModalClosed("cobv", 180_000);
      await waitPrints(before, 1);
      await attachSql("empeno-c6", `SELECT EmpenoId, Estado, Monto, MontoPendiente, Fecha FROM Empenoes WHERE EmpenoId=${id}`);
      expect(sqlOne(`SELECT Estado FROM Empenoes WHERE EmpenoId=${id}`).Estado).toBe(4);

      await caja.open();
      const despues = await caja.cierrePreview();
      await test.info().attach("cierre-despues", { body: JSON.stringify(despues, null, 2), contentType: "application/json" });
      await caja.cerrarPreview();
      expect(despues["Monto Empeños"] - antes["Monto Empeños"]).toBeCloseTo(50000, 2);
      expect(despues["Monto Cancelados"] - antes["Monto Cancelados"]).toBeCloseTo(50000, 2);
      expect(despues["Intereses Cobrados"] - antes["Intereses Cobrados"]).toBeCloseTo(interes, 2);
      // "Total Acumulado" es capital en la calle: el capital salió y volvió el mismo día → no cambia.
      expect(despues["Total Acumulado"]).toBeCloseTo(antes["Total Acumulado"], 2);
    });

  test("Anulado: un empeño de hoy que se anula sale de Prestado hoy, del conteo, de los movimientos y de los egresos; el cierre no cambia",
    { tag: ["@critical", "@e2e", "@grupoA", "@caja", "@ANUL-E2E-001"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const monto = 35000;
      const caja = new CajaPage(page);
      const e = new EmpenosPage(page);

      // Antes de crear el empeño.
      await caja.open();
      const cierreAntes = await caja.cierrePreview();
      await caja.cerrarPreview();
      const cajaAntes = await caja.resumen();
      const egrAntes = await egresosHoy(page);
      await e.open();
      const diaAntes = await e.diaResumen();

      // Empeño nuevo HOY (vigente): suma en todos los contadores del día.
      const nev = new NuevoEmpenoPage(page);
      await nev.open();
      await nev.elegirCliente("E2E CLIENTE PRUEBA");
      const before = prints().length;
      const { id } = await nev.crear("E2E anulado mismo día", monto);
      await waitPrints(before, 1);
      await expect.poll(async () => (await e.diaResumen()).prestado, { timeout: 60_000 }).toBe(diaAntes.prestado + monto);
      const diaCon = await e.diaResumen();
      expect(diaCon.nEmp).toBe(diaAntes.nEmp + 1);
      await caja.open();
      const cajaCon = await caja.resumen();
      expect(cajaCon.prestado).toBe(cajaAntes.prestado + monto);
      expect(cajaCon.nEmp).toBe(cajaAntes.nEmp + 1);
      expect(cajaCon.operaciones).toBe(cajaAntes.operaciones + 1);
      expect(cajaCon.ids).toContain(id);
      const egrCon = await egresosHoy(page);
      expect(egrCon.reporte).toBe(egrAntes.reporte + monto);
      expect(egrCon.serie).toBe(egrAntes.serie + monto);
      expect(egrCon.ids).toContain(id);

      // Anular (Estado → Anulado con PIN de administrador).
      await e.open();
      await e.openEmpeno(id);
      await e.clickEstado();
      await e.chooseEstado("Anulado");
      await enterPin(USERS.admin.pin);
      await expect.poll(() => sqlOne(`SELECT Estado FROM Empenoes WHERE EmpenoId=${id}`).Estado, { timeout: 60_000 }).toBe(3);
      await attachSql("empeno-anulado", `SELECT EmpenoId, Estado, IsDelete, Monto, Fecha FROM Empenoes WHERE EmpenoId=${id}`);

      // Ya anulado: vuelve a los valores de antes en todos los contadores.
      await expect.poll(async () => (await e.diaResumen()).prestado, { timeout: 60_000 }).toBe(diaAntes.prestado);
      const diaDespues = await e.diaResumen();
      expect(diaDespues.nEmp).toBe(diaAntes.nEmp);
      await caja.open();
      const cajaDespues = await caja.resumen();
      expect(cajaDespues.prestado).toBe(cajaAntes.prestado);
      expect(cajaDespues.nEmp).toBe(cajaAntes.nEmp);
      expect(cajaDespues.movimientos).toBe(cajaAntes.movimientos);
      expect(cajaDespues.operaciones).toBe(cajaAntes.operaciones);
      expect(cajaDespues.ids).not.toContain(id);
      const egrDespues = await egresosHoy(page);
      expect(egrDespues.reporte).toBe(egrAntes.reporte);
      expect(egrDespues.serie).toBe(egrAntes.serie);
      expect(egrDespues.ids).not.toContain(id);

      // El cierre ya excluía los anulados: Monto Empeños y Total Acumulado quedan igual que antes de crearlo.
      const cierreDespues = await caja.cierrePreview();
      await caja.cerrarPreview();
      expect(cierreDespues["Monto Empeños"]).toBeCloseTo(cierreAntes["Monto Empeños"], 2);
      expect(cierreDespues["Total Acumulado"]).toBeCloseTo(cierreAntes["Total Acumulado"], 2);

      await test.info().attach("contadores", {
        body: JSON.stringify({ id, monto, dia: { antes: diaAntes, con: diaCon, despues: diaDespues },
          caja: { antes: cajaAntes, con: cajaCon, despues: cajaDespues },
          egresos: { antes: egrAntes, con: egrCon, despues: egrDespues },
          cierre: { antes: cierreAntes, despues: cierreDespues } }, null, 2),
        contentType: "application/json",
      });
    });
});
