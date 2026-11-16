import { Page } from "@playwright/test";
import { USERS, closeMsgBox, currentShell, disconnect, findPage, launchApp, waitFor } from "./helpers";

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
  if (shell && !opts.fresh) {
    if ((await loggedUser(shell)) === u.user) return shell;
    await shell.locator("#logout").click();
    await waitFor(async () => !(await currentShell()), 20_000, "cierre del shell");
  }
  const login = await findPage("login");
  await login.getByPlaceholder("Tu usuario").fill(u.user);
  await login.getByPlaceholder("Tu contraseña").fill(u.pass);
  await login.getByRole("button", { name: "Ingresar" }).click();
  // El ingreso corre la reparación + el barrido (puede tardar). Mientras tanto se cierran los avisos nativos.
  const t0 = Date.now();
  const limit = opts.firstOfDay ? 600_000 : 180_000;
  while (Date.now() - t0 < limit) {
    shell = await currentShell();
    if (shell) break;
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
  return findPage("login");
}
