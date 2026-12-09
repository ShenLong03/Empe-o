import { test, expect, attachSql } from "../fixtures";
import { CajaPage } from "./caja-page";
import { EmpenosPage } from "../empenos/empenos-page";
import { NuevoEmpenoPage } from "../empenos/nuevo-empeno-page";
import { CobroPage } from "../cobro/cobro-page";
import { USERS, enterPin, prints, sqlOne, waitPrints } from "../helpers";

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
});
