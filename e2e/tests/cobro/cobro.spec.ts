import { test, expect, attachSql, attachFile } from "../fixtures";
import { EmpenosPage } from "../empenos/empenos-page";
import { CobroPage } from "./cobro-page";
import { USERS, addMonths, ddmmyyyy, enterPin, iso, isoDate, prints, sql, sqlOne, today, waitPrints } from "../helpers";

const T = today();
const F1 = addMonths(T, -1);                 // empeño con corte HOY
const F5 = addMonths(T, -2);                 // empeño de dos meses (cuota residuo)

async function abrirCobro(e: EmpenosPage, c: CobroPage, id: number): Promise<void> {
  await e.openEmpeno(id);
  await e.clickCobrar();
  await c.waitLoaded();
}

/** Cobrar con PIN; espera que el modal cierre (cobro OK) y devuelve las impresiones generadas. */
async function confirmarCobro(c: CobroPage, nPrints: number) {
  const before = prints().length;
  await c.submit();
  await enterPin(USERS.admin.pin);
  await c.expectModalClosed("cobv", 180_000);
  return waitPrints(before, nPrints);
}

test.describe("Cobro e interés", () => {
  test("D1/C4 + D5: corte HOY acepta interés + abono a capital sin exigir el mes siguiente; sin Paga con/Vuelto",
    { tag: ["@critical", "@e2e", "@grupoA", "@cobro", "@D1-E2E-001", "@D5-E2E-001"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const e = new EmpenosPage(page);
      const c = new CobroPage(page);
      await e.open();
      await abrirCobro(e, c, 990001);

      // D5: los campos "Paga con" y "Vuelto" no se ven.
      await expect(page.getByLabel("Paga con")).toBeHidden();
      await expect(page.getByLabel("Vuelto")).toBeHidden();

      // D1: solo se exige la cuota que vence HOY (₡4.510 interés + ₡3.800 bodegaje + ₡1.690 avalúo).
      expect(await c.interesPendiente()).toBe(10000);
      await expect(c.interes).toHaveValue("10000");
      await c.setCapital(10000);
      await expect(c.total).toHaveText(/20\s?000/);
      const pdfs = await confirmarCobro(c, 2);           // comprobante de interés + comprobante de abono
      await expect(c.error).not.toHaveClass(/show/);
      for (const p of pdfs) await attachFile("comprobante-" + p.n, p.file);

      const emp = sqlOne("SELECT MontoPendiente, Estado, FechaVencimiento FROM Empenoes WHERE EmpenoId=990001");
      expect(emp.MontoPendiente).toBe(90000);
      const pagos = await attachSql("pagos-990001", "SELECT TipoPago, Monto, MontoAvaluo, MontoBodega FROM Pagoes WHERE EmpenoId=990001 ORDER BY PagoId");
      expect(pagos.map((p) => p.TipoPago).sort()).toEqual([0, 1]);
      expect(pagos.find((p) => p.TipoPago === 1)!.Monto).toBe(10000);
      // El mes siguiente NO se cobró hoy: ninguna cuota que vence después de hoy recibió plata.
      const futuras = sql(`SELECT COUNT(*) n FROM Intereses WHERE EmpenoId=990001 AND FechaVencimiento > '${iso(T)}' AND Pagado > 0`);
      expect(futuras[0].n).toBe(0);
    });

  test("D1: corte AYER sigue exigiendo la cuota del mes siguiente para abonar",
    { tag: ["@critical", "@e2e", "@grupoA", "@cobro", "@D1-E2E-002"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const e = new EmpenosPage(page);
      const c = new CobroPage(page);
      await e.open();
      await abrirCobro(e, c, 990002);
      const pend = await c.interesPendiente();
      expect(pend).toBeGreaterThan(10000);                // ya corre la 2ª cuota
      await expect(c.cuotas).toHaveCount(2);
      await expect(c.interes).toHaveValue("10000");       // solo la 1ª marcada
      await c.setCapital(10000);
      await c.submit();
      await expect(c.error).toHaveClass(/show/);
      await expect(c.error).toContainText("tenés que cubrir TODO el interés pendiente");
      await page.locator("#cobCancel").click();
      const n = sqlOne("SELECT COUNT(*) n FROM Pagoes WHERE EmpenoId=990002");
      expect(n.n).toBe(0);
    });

  test("C1: pagar un mes corre Vence +1 mes en el día ancla; anular el pago lo devuelve",
    { tag: ["@critical", "@e2e", "@grupoA", "@cobro", "@C1-E2E-001"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const e = new EmpenosPage(page);
      const c = new CobroPage(page);
      const venceOriginal = addMonths(F1, 3);
      const venceNuevo = addMonths(F1, 4);
      await e.open();
      await abrirCobro(e, c, 990003);
      await expect(c.interes).toHaveValue("10000");
      await confirmarCobro(c, 1);
      await e.openEmpeno(990003);
      expect(await e.vence()).toBe(ddmmyyyy(venceNuevo));
      expect(isoDate(sqlOne("SELECT FechaVencimiento f FROM Empenoes WHERE EmpenoId=990003").f)).toBe(iso(venceNuevo));

      // Anular el pago de interés (PIN de administrador) → Vence vuelve.
      await e.subtab("Pagos");
      const dlg = await e.acceptNextDialog();
      await e.detail.getByRole("button", { name: /Anular/ }).first().click();
      expect(await dlg()).toContain("Anular este pago");
      await enterPin(USERS.admin.pin);
      await expect.poll(() => isoDate(sqlOne("SELECT FechaVencimiento f FROM Empenoes WHERE EmpenoId=990003").f), { timeout: 60_000 })
        .toBe(iso(venceOriginal));
      await e.openEmpeno(990003);
      expect(await e.vence()).toBe(ddmmyyyy(venceOriginal));
      await attachSql("empeno-990003", "SELECT FechaVencimiento, MontoPendiente, Estado FROM Empenoes WHERE EmpenoId=990003");
    });

  test("C2: con Vence editado a mano, el cobro avanza desde la fecha editada",
    { tag: ["@critical", "@e2e", "@grupoA", "@cobro", "@C2-E2E-001"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const e = new EmpenosPage(page);
      const c = new CobroPage(page);
      const editado = new Date(addMonths(F1, 3)); editado.setDate(editado.getDate() + 7);
      await e.open();
      await e.openEmpeno(990004);
      expect(await e.vence()).toBe(ddmmyyyy(editado));
      await e.clickCobrar();
      await c.waitLoaded();
      await confirmarCobro(c, 1);
      const esperado = addMonths(editado, 1);
      expect(isoDate(sqlOne("SELECT FechaVencimiento f FROM Empenoes WHERE EmpenoId=990004").f)).toBe(iso(esperado));
      await e.openEmpeno(990004);
      expect(await e.vence()).toBe(ddmmyyyy(esperado));
    });

  test("C2: una cuota con residuo de céntimos no suma meses al pagar la siguiente",
    { tag: ["@critical", "@e2e", "@grupoA", "@cobro", "@C2-E2E-002"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const e = new EmpenosPage(page);
      const c = new CobroPage(page);
      await e.open();
      await abrirCobro(e, c, 990005);
      const textos = await c.cuotaTexts();
      await test.info().attach("cuotas-990005", { body: textos.join("\n"), contentType: "text/plain" });
      // Marcar hasta la cuota que vence hoy (la selección es contigua desde la más vieja).
      const idxHoy = textos.findIndex((t) => t.includes(ddmmyyyy(T)));
      expect(idxHoy).toBeGreaterThanOrEqual(0);
      await c.cuotas.nth(idxHoy).locator("input").check();
      const pi = parseFloat(await c.interes.inputValue());
      // Cuota de hoy = ₡4.510 interés + ₡3.800 bodegaje (el avalúo es solo de la 1ª) + el residuo de céntimos.
      expect(pi).toBeGreaterThanOrEqual(8310);
      expect(pi).toBeLessThan(8311);
      await confirmarCobro(c, 1);
      const esperado = addMonths(F5, 4);                  // ancla F5+3 → +1 mes (no +2)
      expect(isoDate(sqlOne("SELECT FechaVencimiento f FROM Empenoes WHERE EmpenoId=990005").f)).toBe(iso(esperado));
      await attachSql("intereses-990005", "SELECT FechaVencimiento, Monto+ISNULL(MontoBodega,0)+ISNULL(MontoAvaluo,0) total, Pagado FROM Intereses WHERE EmpenoId=990005 ORDER BY FechaVencimiento");
    });
});
