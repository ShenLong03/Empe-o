import { Page } from "@playwright/test";
import { CDP_URL, USERS, closeMsgBox, currentShell, disconnect, findPage, launchApp, usedLogins, waitFor } from "./helpers";

export type UserKey = keyof typeof USERS;
export const sessionLog: string[] = [];

async function loggedUser(shell: Page): Promise<string> {
  return ((await shell.locator("#uname").textContent()) || "").trim();
}

/**
 * Deja la app con `who` logueado y devuelve la página shell.html.
 * Maneja los MessageBox nativos del ingreso ("Corrección de intereses", "Revisión de intereses").
 */
export async function loginAs(who: UserKey, opts: { firstOfDay?: boolean; fresh?: boolean } = {}): Promise<Page> {
  const u = USERS[who];
  if (opts.fresh) { await disconnect(); await launchApp(); }
  let shell = await currentShell();
  if (!shell && !opts.fresh) {
    // Un ingreso anterior puede seguir corriendo el barrido: esperar su shell antes de buscar un login libre.
    try { await findPage("login", 5_000); } catch {
      await waitFor(async () => !!(await currentShell()), 600_000, "shell de un ingreso en curso", 2000);
      shell = await currentShell();
    }
  }
  if (shell && !opts.fresh) {
    if ((await loggedUser(shell)) === u.user) return shell;
    await shell.locator("#logout").click();
    await waitFor(async () => !(await currentShell()), 20_000, "cierre del shell");
  }
  const login = await findPage("login", 120_000);
  await login.getByPlaceholder("Tu usuario").fill(u.user);
  await login.getByPlaceholder("Tu contraseña").fill(u.pass);
  await login.getByRole("button", { name: "Ingresar" }).click();
  // El ingreso corre la reparación + el barrido (puede tardar). Mientras tanto se cierran los avisos nativos.
  const t0 = Date.now();
  // Cada ingreso corre el barrido de intereses de toda la cartera (~3 min en esta máquina; el 1º del día ~8 min).
  const limit = opts.firstOfDay ? 900_000 : 600_000;
  // Sin sesión CDP mientras se crea el shell nuevo (con CDP conectado a veces queda colgado en about:blank):
  // se vigila por HTTP (/json/list) y se reconecta cuando el shell ya cargó.
  await disconnect();
  shell = undefined;
  while (Date.now() - t0 < limit) {
    const targets: any[] = await fetch(CDP_URL + "/json/list").then((r) => r.json()).catch(() => []);
    if (targets.some((t) => String(t.url).endsWith("/Dashboard/shell.html"))) { shell = await findPage("shell", 60_000); break; }
    const mb = await closeMsgBox(1_500);
    if (mb.ok) sessionLog.push(`[${new Date().toISOString()}] MessageBox "${mb.title}": ${([] as string[]).concat(mb.texts || []).join(" | ")}`);
  }
  if (!shell) throw new Error("No apareció el shell tras ingresar como " + u.user);
  await shell.waitForLoadState("domcontentloaded");
  await waitFor(async () => (await loggedUser(shell!)) === u.user, 30_000, "nombre de usuario en el shell");
  return shell;
}

export async function logout(shell: Page): Promise<Page> {
  await shell.locator("#logout").click();
  await waitFor(async () => !(await currentShell()), 20_000, "cierre del shell");
  return findPage("login", 120_000);   // el login nuevo tarda en crear su WebView2 con la máquina cargada
}
