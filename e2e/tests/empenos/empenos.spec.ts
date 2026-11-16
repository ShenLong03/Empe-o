import { test, expect, attachFile } from "../fixtures";
import { EmpenosPage } from "./empenos-page";
import { CobroPage } from "../cobro/cobro-page";
import { USERS, enterPin, pdfText, prints, sqlOne, waitPrints } from "../helpers";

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
});
