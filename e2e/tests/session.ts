import { Page } from "@playwright/test";
import { CDP_URL, USERS, browser, closeMsgBox, currentShell, disconnect, findPage, loadRunState, saveRunState, sqlOne, waitFor } from "./helpers";

export type UserKey = keyof typeof USERS;
export const sessionLog: string[] = [];

async function loggedUser(shell: Page): Promise<string> {
  return ((await shell.locator("#uname").textContent()) || "").trim();
}

async function targets(kind: "login" | "shell"): Promise<string[]> {
  const t: any[] = await fetch(CDP_URL + "/json/list").then((r) => r.json()).catch(() => []);
  return t.filter((x) => String(x.url).endsWith(`/Dashboard/${kind}.html`)).map((x) => String(x.id));
}

/** Página de Playwright que corresponde a un target CDP concreto (para no tomar un login.html viejo y oculto). */
async function pageByTarget(id: string, timeoutMs = 120_000): Promise<Page> {
  let found: Page | undefined;
  await waitFor(async () => {
    const b = await browser();
    for (const p of b.contexts().flatMap((c) => c.pages())) {
      try {
        const s = await p.context().newCDPSession(p);
        const info: any = await Promise.race([s.send("Target.getTargetInfo"), new Promise((r) => setTimeout(() => r(null), 3000))]);
        await s.detach().catch(() => {});
        if (info && info.targetInfo && info.targetInfo.targetId === id) { found = p; return true; }
      } catch { /* página cerrándose */ }
    }
    return false;
  }, timeoutMs, "página del target " + id, 1000);
  return found!;
}

function contarIngreso(user: string): void {
  const st = loadRunState();
  const logins = (st.logins || []) as any[];
  logins.push({ user, at: new Date().toISOString() });
  saveRunState({ logins });
}

/**
 * Deja la app con `who` logueado y devuelve shell.html. Si ya está ese usuario, NO re-ingresa.
 * Maneja los MessageBox nativos del ingreso ("Corrección de intereses", "Revisión de intereses").
 */
export async function loginAs(who: UserKey, opts: { firstOfDay?: boolean } = {}): Promise<Page> {
  const u = USERS[who];
  let shell = await currentShell();
  if (!shell && (await targets("shell")).length) {
    // Un ingreso en curso o una reconexión: esperar el shell que ya existe.
    shell = await findPage("shell", 600_000);
  }
  let loginId: string | undefined;
  if (shell) {
    if ((await loggedUser(shell)) === u.user) return shell;
    loginId = await cerrarSesion(shell);
  } else {
    const ids = await targets("login");
    loginId = ids[ids.length - 1];
  }
  const login = await pageByTarget(loginId!);
  // v2.5.29: el barrido de intereses ya no corre detrás del splash; se marca la Bitácora antes de ingresar
  // para reconocer después la fila con que el barrido en segundo plano informa que terminó.
  const bitAntes = Number(sqlOne("SELECT ISNULL(MAX(BitacoraId),0) m FROM Bitacoras").m);
  await login.getByPlaceholder("Tu usuario").fill(u.user);
  await login.getByPlaceholder("Tu contraseña").fill(u.pass);
  await login.getByRole("button", { name: "Ingresar" }).click();
  contarIngreso(u.user);
  // v2.5.29: el ingreso solo corre la reparación (una vez por base); el barrido va en segundo plano.
  // Sin sesión CDP mientras nace el shell (con CDP conectado queda colgado en about:blank): se vigila por HTTP.
  const t0 = Date.now();
  const limit = opts.firstOfDay ? 1_200_000 : 900_000;
  await disconnect();
  shell = undefined;
  while (Date.now() - t0 < limit) {
    const ids = await targets("shell");
    if (ids.length) { shell = await pageByTarget(ids[ids.length - 1]); break; }
    const mb = await closeMsgBox(1_500);
    if (mb.ok) sessionLog.push(`[${new Date().toISOString()}] MessageBox "${mb.title}": ${([] as string[]).concat(mb.texts || []).join(" | ")}`);
  }
  if (!shell) throw new Error("No apareció el shell tras ingresar como " + u.user);
  await shell.waitForLoadState("domcontentloaded");
  await waitFor(async () => (await loggedUser(shell!)) === u.user, 60_000, "nombre de usuario en el shell");
  saveRunState({ ultimoIngresoSeg: Math.round((Date.now() - t0) / 1000) });
  if (opts.firstOfDay) {
    // Las pruebas parten de la cartera al día (antes lo garantizaba el splash): se espera la fila de Bitácora
    // con que el barrido en segundo plano termina (resumen o error), con el dashboard ya abierto.
    const tb = Date.now();
    await waitFor(() => Number(sqlOne(`SELECT COUNT(*) n FROM Bitacoras WHERE BitacoraId > ${bitAntes}
        AND Valor LIKE '%Revisar Empe%' AND (Valor LIKE '%revisados:%' OR Valor LIKE '%Error en%')`).n) > 0,
      1_200_000, "fin del barrido de intereses en segundo plano", 5000);
    saveRunState({ barridoSegundoPlanoSeg: Math.round((Date.now() - tb) / 1000) });
  }
  return shell;
}

/** Cerrar sesión SIN CDP conectado mientras nace el login nuevo; devuelve el id de ese target. */
async function cerrarSesion(shell: Page): Promise<string> {
  const antes = await targets("login");
  // El login nuevo nace al instante: si CDP sigue conectado en ese momento queda pausado en about:blank.
  // Se agenda el clic dentro de la página y se desconecta ANTES de que ocurra.
  await shell.evaluate(() => { setTimeout(() => (document.getElementById("logout") as HTMLElement).click(), 2500); });
  await disconnect();
  let nuevo: string | undefined;
  await waitFor(async () => {
    nuevo = (await targets("login")).find((id) => !antes.includes(id));
    return !!nuevo;
  }, 120_000, "login nuevo tras cerrar sesión", 1000);
  return nuevo!;
}

export async function logout(shell: Page): Promise<Page> {
  return pageByTarget(await cerrarSesion(shell));
}
