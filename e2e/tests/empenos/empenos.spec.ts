import { test, expect, attachFile } from "../fixtures";
import { EmpenosPage } from "./empenos-page";
import { NuevoEmpenoPage } from "./nuevo-empeno-page";
import { CobroPage } from "../cobro/cobro-page";
import { USERS, addMonths, ddmmyyyy, enterPin, pdfText, prints, sqlOne, waitPrints } from "../helpers";

/** Montos con formato N2 (₡ en el comprobante) que aparecen en el texto del PDF. */
function montos(t: string): string[] {
  return (t.match(/\d{1,3}(?:[.,\s ]\d{3})*[.,]\d{2}/g) || []).sort();
}

test.describe("Empeños", () => {
  test("D9: búsqueda numérica trae el exacto primero, luego los que EMPIEZAN con el número; nunca 'contiene'",
    { tag: ["@high", "@e2e", "@grupoA", "@empenos", "@D9-E2E-001"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const e = new EmpenosPage(page);
      await e.open();
      await e.filter("Todo");
      await e.searchFor("175");
      // La búsqueda en "Todo" va al servidor (≈4.300 empeños): esperar a que llegue la respuesta.
      await expect.poll(() => e.listedIds(), { timeout: 60_000 }).toContain(175);
      const ids = await e.listedIds();
      await test.info().attach("ids-175", { body: ids.join(","), contentType: "text/plain" });
      expect(ids[0]).toBe(175);
      // Los números que solo CONTIENEN 175 no deben salir (1175, 2175, 3175, 4175).
      for (const n of [1175, 2175, 3175, 4175]) expect(ids).not.toContain(n);
      // Bloque por número: exacto + los que empiezan con 175, antes de cualquier coincidencia por cédula/nombre.
      const porNumero = ids.filter((id) => String(id).startsWith("175"));
      expect(ids.slice(0, porNumero.length)).toEqual(porNumero);
    });

  for (const caso of [
    { id: 990006, titulo: "con interés", interes: 10000, cap: 100000, tag: "@D8-E2E-001" },
    { id: 990007, titulo: "sin interés pendiente", interes: 0, cap: 60000, tag: "@D8-E2E-002" },
  ]) {
    test(`D8: cancelar un empeño (${caso.titulo}) y reimprimir: el interés del recibo es el mismo del original`,
      { tag: ["@critical", "@e2e", "@grupoA", "@empenos", caso.tag] },
      async ({ app }) => {
        const page = await app.as("admin");
        const e = new EmpenosPage(page);
        const c = new CobroPage(page);
        await e.open();
        await e.openEmpeno(caso.id);
        await e.clickCobrar();
        await c.waitLoaded();
        await c.armarCancelacion();
        await expect(c.capital).toHaveValue(String(caso.cap));
        expect(parseFloat(await c.interes.inputValue())).toBe(caso.interes);
        let before = prints().length;
        await c.submit();
        await enterPin(USERS.admin.pin);
        await c.expectModalClosed("cobv", 180_000);
        const [orig] = await waitPrints(before, 1);
        await attachFile("recibo-original", orig.file);
        expect(sqlOne(`SELECT Estado FROM Empenoes WHERE EmpenoId=${caso.id}`).Estado).toBe(4);

        // Reimprimir el comprobante desde la ficha (empeño ya cancelado).
        await e.openEmpeno(caso.id, "Todo");
        before = prints().length;
        await e.reprintComprobante();
        const [re] = await waitPrints(before, 1);
        await attachFile("recibo-reimpreso", re.file);
        const t1 = await pdfText(orig.file);
        const t2 = await pdfText(re.file);
        await test.info().attach("textos", { body: `ORIGINAL\n${t1}\n\nREIMPRESO\n${t2}`, contentType: "text/plain" });
        expect(montos(t2)).toEqual(montos(t1));
        if (caso.interes === 0) {
          // Antes de D8 la reimpresión mostraba la suma histórica de intereses (₡2.706 de la cuota ya pagada).
          expect(t2).not.toMatch(/2[.,\s ]?706[.,]00/);
        } else {
          expect(t2).toMatch(/10[.,\s ]?000[.,]00/);
        }
      });
  }

  test("Plan bloqueado: en el alta el plan no se puede cambiar y el servidor rechaza un plan que no corresponde al monto",
    { tag: ["@critical", "@e2e", "@grupoA", "@empenos", "@PLAN-E2E-001"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const e = new EmpenosPage(page);
      await e.open();
      const monto = 40000;
      const esperado = sqlOne(`SELECT MAX(InteresId) id FROM Interes WHERE Activo=1 AND Mayor <= ${monto}`).id;

      // UI: el plan lo pone el monto y el select está deshabilitado.
      const nev = new NuevoEmpenoPage(page);
      await nev.open();
      await nev.elegirCliente("E2E CLIENTE PRUEBA");
      await nev.monto.fill(String(monto));
      await expect(nev.plan).toHaveValue(String(esperado));
      await expect(nev.plan).toBeDisabled();
      await test.info().attach("modal-nuevo-empeno", { body: await page.locator("#nev .clicard").screenshot(), contentType: "image/png" });
      const dlg = await nev.acceptNextDialog();   // "¿Salir sin crear el empeño?"
      await page.locator("#nevX").click();
      await dlg();
      await nev.expectModalClosed("nev", 10_000);

      // Servidor: el mismo mensaje del shell con OTRO plan activo (como si alguien forzara el select) se rechaza.
      const otro = sqlOne(`SELECT MIN(InteresId) id FROM Interes WHERE Activo=1 AND InteresId <> ${esperado}`).id;
      expect(otro).toBeTruthy();
      const cli = sqlOne(`SELECT TOP 1 ClienteId id FROM Clientes WHERE Nombre='E2E CLIENTE PRUEBA'`).id;
      const desc = "E2E plan que no corresponde al monto";
      const hoy = new Date();
      const before = prints().length;
      await page.evaluate((m) => {
        const w = window as any;
        const orig = w.empenoCreado;
        w.__crearResp = undefined;
        w.empenoCreado = (r: any) => { w.empenoCreado = orig; w.__crearResp = r; };
        w.chrome.webview.postMessage(JSON.stringify(m));
      }, { type: "crearEmpeno", clienteId: cli, desc, com: "", monto, avaluo: 0, bodegaje: 0, oro: true, planId: otro,
        fecha: ddmmyyyy(hoy), vence: ddmmyyyy(addMonths(hoy, 3)), imprimirContrato: false });
      await enterPin(USERS.admin.pin);
      await expect.poll(() => page.evaluate(() => (window as any).__crearResp), { timeout: 60_000 }).toBeTruthy();
      const r = await page.evaluate(() => (window as any).__crearResp);
      await test.info().attach("respuesta", { body: JSON.stringify({ esperado, enviado: otro, r }, null, 2), contentType: "application/json" });
      expect(r.ok).toBe(false);
      expect(r.error).toContain("no corresponde al monto");
      expect(sqlOne(`SELECT COUNT(*) n FROM Empenoes WHERE Descripcion='${desc}'`).n).toBe(0);
      expect(prints().length).toBe(before);
    });
});
