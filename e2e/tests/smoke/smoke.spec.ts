import { test, expect } from "../fixtures";
import { EmpenosPage } from "../empenos/empenos-page";
import { NuevoEmpenoPage } from "../empenos/nuevo-empeno-page";
import { ClientesPage } from "../clientes/clientes-page";
import { CajaPage } from "../caja/caja-page";
import { VencidosPage } from "../vencidos/vencidos-page";
import { USERS, enterPin, prints, sqlOne, waitPrints } from "../helpers";
import { logout } from "../session";

test.describe("Smoke de toda la app", () => {
  test("Administrador: sesión activa y Tablero con indicadores",
    { tag: ["@high", "@e2e", "@grupoB", "@smoke", "@SMOKE-E2E-001"] },
    async ({ app }) => {
      const page = await app.as("admin");
      await expect(page.locator("#uname")).toHaveText("Admin");
      await new EmpenosPage(page).nav("Tablero");    // la sesión viene de otra vista
      await expect(page.locator("#kpis .kpi").first()).toBeVisible({ timeout: 30_000 });
    });

  // Corre en el proyecto "empleado" (después de todo lo de Admin) y es lo ÚLTIMO de la corrida: cierra sesión.
  test("Empleada: sesión de Yendry con lista de empeños; cerrar sesión vuelve al ingreso",
    { tag: ["@high", "@e2e", "@grupoB", "@smoke", "@empleado", "@SMOKE-E2E-008"] },
    async ({ app }) => {
      const page = await app.as("yendry");
      await expect(page.locator("#uname")).toHaveText("Yendry");
      const e = new EmpenosPage(page);
      await e.open();
      await e.filter("Activos");
      await expect.poll(async () => parseInt((await page.locator("#n-act").innerText()).replace(/\D/g, "") || "0", 10), { timeout: 60_000 })
        .toBeGreaterThan(0);
      const login = await logout(page);
      await expect(login.getByRole("button", { name: "Ingresar" })).toBeVisible();
      await expect(login.getByPlaceholder("Tu usuario")).toBeVisible();
    });

  test("Empeños: lista por chips y búsqueda por cédula",
    { tag: ["@high", "@e2e", "@grupoB", "@smoke", "@SMOKE-E2E-002"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const e = new EmpenosPage(page);
      await e.open();
      await e.search.fill("");   // la sesión compartida conserva la búsqueda del test anterior
      await e.filter("Activos");
      // El conteo llega con la respuesta de loadEmpenos: esperar a que se pinte.
      await expect.poll(async () => parseInt((await page.locator("#n-act").innerText()).replace(/\D/g, "") || "0", 10), { timeout: 60_000 })
        .toBeGreaterThan(0);
      await e.searchFor("909990001");
      // La búsqueda por cédula se resuelve en el servidor: esperar la respuesta.
      await expect.poll(() => e.listedIds(), { timeout: 60_000 }).not.toHaveLength(0);
      const ids = await e.listedIds();
      expect(ids.every((id) => id >= 990000)).toBe(true);
    });

  test("Crear empeño: el plan se elige solo según el monto y queda guardado",
    { tag: ["@high", "@e2e", "@grupoB", "@smoke", "@SMOKE-E2E-003"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const e = new EmpenosPage(page);
      await e.open();
      const nev = new NuevoEmpenoPage(page);
      for (const monto of [700000, 40000]) {
        await nev.open();
        await nev.elegirCliente("E2E CLIENTE PRUEBA");
        await nev.monto.fill(String(monto));
        // Regla del front (autoPlan): plan activo de mayor id cuyo "Mayor" <= monto.
        const esperado = sqlOne(`SELECT MAX(InteresId) id FROM Interes WHERE Activo=1 AND Mayor <= ${monto}`).id;
        await expect(nev.plan).toHaveValue(String(esperado));
        // El plan queda bloqueado: solo lo fija el monto, ningún perfil lo puede cambiar.
        await expect(nev.plan).toBeDisabled();
        const before = prints().length;
        const r = await nev.crear(`E2E smoke empeño ${monto}`, monto);
        await waitPrints(before, 1);
        const db = sqlOne(`SELECT Monto, MontoPendiente, InteresId, Estado FROM Empenoes WHERE EmpenoId=${r.id}`);
        expect(db.Monto).toBe(monto);
        expect(db.InteresId).toBe(esperado);
        expect(db.Estado).toBe(0);
      }
    });

  test("Clientes: lista y alta de un cliente nuevo",
    { tag: ["@high", "@e2e", "@grupoB", "@smoke", "@SMOKE-E2E-004"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const c = new ClientesPage(page);
      await c.open();
      await c.filter("Todos");
      expect(await c.list.locator(".erow").count()).toBeGreaterThan(0);
      await page.locator("#btnNuevoCli").click();
      await c.expectModalOpen("cliov");
      const ced = "9" + String(Date.now()).slice(-8);
      await page.locator("#cli-ced").fill(ced);
      await page.locator("#cli-nom").fill("E2E SMOKE CLIENTE NUEVO");
      await page.locator("#cli-tel").fill("88889999");
      await page.locator("#cliSave").click();
      await c.expectModalClosed("cliov", 30_000);
      expect(sqlOne(`SELECT Nombre FROM Clientes WHERE Identificacion='${ced}'`).Nombre).toBe("E2E SMOKE CLIENTE NUEVO");
    });

  test("Caja: vista previa del cierre con todas las líneas",
    { tag: ["@high", "@e2e", "@grupoB", "@smoke", "@SMOKE-E2E-005"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const caja = new CajaPage(page);
      await caja.open();
      const l = await caja.cierrePreview();
      for (const k of ["Monto Empeños", "Intereses Cobrados", "Abonos Recibidos", "Monto Vencimientos", "Monto Cancelados", "Total Acumulado"]) {
        expect(l[k], k).not.toBeUndefined();
      }
      await caja.cerrarPreview();
    });

  test("Reportes: las cuatro pestañas cargan",
    { tag: ["@high", "@e2e", "@grupoB", "@smoke", "@SMOKE-E2E-006"] },
    async ({ app }) => {
      const page = await app.as("admin");
      const v = new VencidosPage(page);
      await v.nav("Reportes");
      await page.locator("#rtabs .chip", { hasText: "Ingresos vs. Egresos" }).click();
      await expect(page.locator("#rpi-kpis .kpi").first()).toBeVisible({ timeout: 60_000 });
      await page.locator("#rtabs .chip", { hasText: "Reporte de empeños" }).click();
      await expect(page.locator("#rpe-kpis .kpi").first()).toBeVisible({ timeout: 60_000 });
      await v.open();
      expect((await v.ids()).length).toBeGreaterThan(0);
      await page.locator("#rtabs .chip", { hasText: "Arqueo" }).click();
      await expect(page.locator("#arq-rows tr").first()).not.toContainText("Cargando", { timeout: 60_000 });
      expect(await page.locator("#arq-rows tr").count()).toBeGreaterThan(0);
    });

  test("Bitácora con PIN de administrador muestra registros",
    { tag: ["@high", "@e2e", "@grupoB", "@smoke", "@SMOKE-E2E-007"] },
    async ({ app }) => {
      const page = await app.as("admin");
      await page.locator("#nav a", { hasText: "Bitácora" }).click();
      await enterPin(USERS.admin.pin);
      await expect(page.locator("#crumbtxt")).toHaveText("Bitácora");
      await expect(page.locator("#bit-rows tr").first()).not.toContainText("Cargando", { timeout: 60_000 });
      await expect(page.locator("#bit-rows tr").first()).not.toContainText("Sin registros");
    });
});
