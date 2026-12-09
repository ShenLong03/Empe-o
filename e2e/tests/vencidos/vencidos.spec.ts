import { test, expect, attachSql, attachFile } from "../fixtures";
import { VencidosPage } from "./vencidos-page";
import { EmpenosPage } from "../empenos/empenos-page";
import { CobroPage } from "../cobro/cobro-page";
import { USERS, addMonths, ddmmyyyy, enterPin, iso, isoDate, prints, sqlOne, today, waitPrints } from "../helpers";

const T = today();

test.describe("Cartera vencida", () => {
  test("D4: la lista de vencidos excluye retirados, cancelados y saldo cero; muestra el vencido real",
    { tag: ["@critical", "@e2e", "@grupoA", "@vencidos", "@D4-E2E-001"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const v = new VencidosPage(page);
      await v.open();
      const ids = await v.ids();
      await test.info().attach("ids-vencidos", { body: ids.join(","), contentType: "text/plain" });
      expect(ids).toContain(990014);
      expect(ids).not.toContain(990011);   // retirado
      expect(ids).not.toContain(990012);   // cancelado
      expect(ids).not.toContain(990013);   // saldo cero
      // Ninguno de los listados tiene saldo cero ni está cancelado/retirado en la base.
      const malos = sqlOne(`SELECT COUNT(*) n FROM Empenoes WHERE EmpenoId IN (${ids.join(",")}) AND (Estado IN (3,4,5) OR Retirado=1 OR MontoPendiente<=0)`);
      expect(malos.n).toBe(0);
    });

  test("C5: el buscador de Vencidos filtra por número (exacto primero), nombre y cédula; 'Sin coincidencias' si no hay",
    { tag: ["@high", "@e2e", "@grupoA", "@vencidos", "@C5-E2E-001"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const v = new VencidosPage(page);
      await v.open();
      await v.filtrar("990014");
      expect((await v.ids())[0]).toBe(990014);
      await v.filtrar("vencido busqueda");
      expect(await v.ids()).toEqual([990014]);
      await v.filtrar("909990003");
      expect(await v.ids()).toEqual([990014]);
      // Número real de la cartera con otros que EMPIEZAN igual: el exacto va primero y luego los "empieza con".
      await v.filtrar("");
      const todos = await v.ids();
      const base = todos.find((id) => todos.some((o) => o !== id && String(o).startsWith(String(id))));
      test.info().annotations.push({ type: "C5 número con prefijo", description: String(base ?? "sin caso en la cartera") });
      if (base) {
        await v.filtrar(String(base));
        const r = await v.ids();
        expect(r[0]).toBe(base);
        const prefijo = r.filter((id) => String(id).startsWith(String(base)));
        expect(r.slice(0, prefijo.length)).toEqual(prefijo);
      }
      await v.filtrar("zzzz-no-existe");
      await expect(v.rows.first()).toContainText("Sin coincidencias");
    });

  test("D2: sacar un vencido y reintegrarlo con Cambiar estado lo devuelve a Activos con su Vence original y se puede cobrar",
    { tag: ["@critical", "@e2e", "@grupoA", "@vencidos", "@D2-E2E-001"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const v = new VencidosPage(page);
      const vence = addMonths(addMonths(T, -4), 3);
      await v.open();
      expect(await v.ids()).toContain(990021);
      const before = prints().length;
      expect(await v.sacar(990021)).toContain("Sacar el empeño #990021");
      const pdf = await waitPrints(before, 1);
      await attachFile("comprobante-vencimiento", pdf[0].file);
      await expect.poll(() => sqlOne("SELECT Estado FROM Empenoes WHERE EmpenoId=990021").Estado, { timeout: 60_000 }).toBe(5);
      await expect(v.row(990021)).toHaveCount(0, { timeout: 30_000 });

      // Reintegro: Empeños → Todo → #990021 → Estado → Vencido (PIN admin/supervisor).
      const e = new EmpenosPage(page);
      await e.open();
      await e.openEmpeno(990021, "Todo");
      await e.clickEstado();
      await e.chooseEstado("Vencido");
      await enterPin(USERS.admin.pin);
      await expect.poll(() => sqlOne("SELECT Estado FROM Empenoes WHERE EmpenoId=990021").Estado, { timeout: 60_000 }).toBe(2);
      const db = await attachSql("empeno-990021", "SELECT Estado, Retirado, RetiradoAdministrador, FechaRetiro, FechaVencimiento, MontoPendiente FROM Empenoes WHERE EmpenoId=990021");
      expect(db[0].Retirado).toBe(false);
      expect(isoDate(db[0].FechaVencimiento)).toBe(iso(vence));

      // Aparece en Activos con el Vence original y se puede cobrar.
      await e.openEmpeno(990021, "Activos");
      expect(await e.vence()).toBe(ddmmyyyy(vence));
      await e.clickCobrar();
      const c = new CobroPage(page);
      await c.waitLoaded();
      const b2 = prints().length;
      await c.submit();
      await enterPin(USERS.admin.pin);
      await c.expectModalClosed("cobv", 180_000);
      await waitPrints(b2, 1);
      const pagos = sqlOne("SELECT COUNT(*) n FROM Pagoes WHERE EmpenoId=990021 AND Fecha >= CAST(GETDATE() AS date)");
      expect(pagos.n).toBeGreaterThanOrEqual(1);
    });
});
