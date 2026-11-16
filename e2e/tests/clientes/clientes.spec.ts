import { test, expect, attachSql } from "../fixtures";
import { ClientesPage } from "./clientes-page";

import { USERS, enterPin, sqlOne } from "../helpers";

test.describe("Clientes", () => {
  test("C3: un empleado (Yendry) corrige el nombre de un cliente sin PIN y la Bitácora lo registra a su nombre",
    { tag: ["@critical", "@e2e", "@grupoA", "@clientes", "@C3-E2E-001"] },
    async ({ app }) => {
      // App recién abierta: sin un PIN previo de otro usuario en la sesión (así arranca el día en el local).
      const page = await app.as("yendry", { fresh: true });
      const c = new ClientesPage(page);
      const maxBit = sqlOne("SELECT ISNULL(MAX(BitacoraId),0) m FROM Bitacoras").m;
      await c.open();
      await c.find("E2E NOMBRE MAL ESCRITO");
      await c.select("E2E NOMBRE MAL ESCRITO");
      let pinPedido = false;
      page.on("dialog", (d) => { pinPedido = true; d.dismiss(); });
      await c.editarNombre("E2E NOMBRE CORREGIDO");
      await c.expectModalClosed("ceov", 30_000);
      expect(pinPedido).toBe(false);
      await c.find("E2E NOMBRE CORREGIDO");   // la lista recargada muestra el nombre nuevo

      const cli = sqlOne("SELECT Nombre FROM Clientes WHERE Identificacion='909990002'");
      expect(cli.Nombre).toBe("E2E NOMBRE CORREGIDO");
      const bit = await attachSql("bitacora-editar-cliente",
        `SELECT BitacoraId, Usuario, EmpleadoId, Valor FROM Bitacoras WHERE BitacoraId > ${maxBit} AND Valor LIKE '%Editar%' AND Valor LIKE '%Cliente%'`);
      expect(bit.length).toBe(1);
      expect(bit[0].EmpleadoId).toBe(USERS.yendry.empleadoId);
      expect(bit[0].Usuario).toBe("Yendry");

      // La Bitácora (PIN de administrador) muestra la edición a nombre de Yendry.

      await page.locator("#nav a", { hasText: "Bitácora" }).click();
      await enterPin(USERS.admin.pin);
      await expect(page.locator("#crumbtxt")).toHaveText("Bitácora");
      await page.getByPlaceholder("Buscar en mensaje o detalle… (ej. 3943)").fill("E2E NOMBRE CORREGIDO");
      await page.locator("#bit-ver").click();
      const fila = page.locator("#bit-rows tr", { hasText: "Editar" }).first();
      await expect(fila).toBeVisible({ timeout: 30_000 });
      await expect(fila).toContainText("Yendry");


    });
});
