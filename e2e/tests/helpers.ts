import { execFile, execFileSync, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { chromium, Browser, Page, expect } from "@playwright/test";

/* ---------- Rutas y constantes del entorno ---------- */
export const WORKTREE = path.resolve(__dirname, "..", "..");
export const BUILD_DIR = path.join(WORKTREE, "Empeño.WindowsForms", "bin", "Debug");
export const WORK_DIR = "C:\\tmp\\empenos-wa";
export const APP_DIR = path.join(WORK_DIR, "e2e-app");
export const DB_DIR = path.join(WORK_DIR, "e2e-db");
export const PRINTS_DIR = path.join(WORK_DIR, "e2e-prints");
export const EXE_NAME = "Empeño.WindowsForms.Nueva.exe";
export const DB = "EmpenoE2E";
export const BACKUP = "C:\\Backup\\empeno.bak";
export const CDP_PORT = 9222;
export const CDP_URL = `http://127.0.0.1:${CDP_PORT}`;
const SCRIPTS = path.resolve(__dirname, "..", "scripts");
const STATE_FILE = path.join(WORK_DIR, "e2e-run.json");

export const USERS = {
  admin: { user: "Admin", pass: "AdminAdmin2020", pin: "1973", empleadoId: 1 },
  yendry: { user: "Yendry", pass: "3456", pin: "3456", empleadoId: 5 },
};

/* ---------- PowerShell ---------- */
function ps(script: string, args: string[], timeoutMs = 120_000): string {
  return execFileSync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(SCRIPTS, script), ...args],
    { encoding: "utf8", timeout: timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
}

/* ---------- SQL (System.Data.SqlClient vía sql.ps1) ---------- */
export type Row = Record<string, any>;
export function sqlSets(query: string, db = DB): Row[][] {
  const out = ps("sql.ps1", ["-Db", db, "-Query", query], 600_000);
  const json = JSON.parse(out.slice(out.indexOf("{")));
  return (json.sets || []).map((s: any) => (Array.isArray(s.rows) ? s.rows : s.rows ? [s.rows] : []));
}
export function sql(query: string, db = DB): Row[] {
  const sets = sqlSets(query, db);
  return sets.length ? sets[sets.length - 1] : [];
}
export function sqlFile(file: string, db = DB): Row[][] {
  const out = ps("sql.ps1", ["-Db", db, "-File", file], 600_000);
  const json = JSON.parse(out.slice(out.indexOf("{")));
  return (json.sets || []).map((s: any) => (Array.isArray(s.rows) ? s.rows : s.rows ? [s.rows] : []));
}
export function sqlOne(query: string, db = DB): Row {
  const r = sql(query, db);
  if (!r.length) throw new Error("Sin filas: " + query);
  return r[0];
}

/* ---------- UI Automation (ventanas nativas) ---------- */
// ASÍNCRONO a propósito: un execFileSync bloquea el event loop de Node y Playwright no puede reanudar
// las páginas nuevas del WebView2 (quedan en about:blank esperando al depurador).
export function uia(action: string, extra: Record<string, string | number> = {}): Promise<any> {
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(SCRIPTS, "uia.ps1"), "-Action", action];
  for (const [k, v] of Object.entries(extra)) args.push("-" + k, String(v));
  return new Promise((resolve) => {
    execFile("powershell.exe", args, { encoding: "utf8", timeout: 180_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const so = String(stdout || "");
      if (so.includes("{")) { try { resolve(JSON.parse(so.slice(so.indexOf("{")))); return; } catch { /* sigue */ } }
      resolve({ ok: false, error: "uia.ps1 falló: " + String(stderr || err?.message || so).slice(0, 600) });
    });
  });
}
/** Escribe el PIN en frmPIN (WinForms) y pulsa Aceptar. Devuelve el texto del MessageBox si lo rechazó. */
export async function enterPin(pin: string, timeoutMs = 20_000): Promise<any> {
  const r = await uia("pin", { Value: pin, ProcessId: appPid(), TimeoutMs: timeoutMs });
  if (!r.ok) throw new Error("PIN: " + r.error + (r.dump ? " :: " + r.win + " :: " + [].concat(r.dump).join(" ; ") : ""));
  return r;
}
/** Lee y cierra el primer MessageBox nativo de la app. */
export async function closeMsgBox(timeoutMs = 10_000, button?: string): Promise<any> {
  const extra: Record<string, string | number> = { ProcessId: appPid(), TimeoutMs: timeoutMs };
  if (button) extra.Button = button;
  return uia("msgbox", extra);
}

/* ---------- Proceso de la app ---------- */
/** PowerShell inline que nunca falla por códigos de salida de errores no terminales. */
export function psCmd(command: string): string {
  return execFileSync("powershell.exe", ["-NoProfile", "-Command", `$ErrorActionPreference='SilentlyContinue'; ${command}; exit 0`],
    { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim();
}
const APP_PROCS = `Get-Process -Name 'Empe*' | Where-Object { $_.Path -and $_.Path.StartsWith('${APP_DIR}') }`;
export function appPids(): number[] {
  const out = psCmd(`${APP_PROCS} | ForEach-Object { $_.Id }`);
  return out ? out.split(/\s+/).filter(Boolean).map(Number) : [];
}
export function appPid(): number {
  const p = appPids();
  if (!p.length) throw new Error("La app e2e no está corriendo");
  return p[0];
}
export function killApp(): void {
  // Solo la COPIA de prueba (C:\tmp\empenos-wa\e2e-app); nunca otra instancia instalada.
  psCmd(`${APP_PROCS} | Stop-Process -Force`);
}
export function killStrayExcel(since: Date): void {
  const p = (n: number) => String(n).padStart(2, "0");
  const loc = `${since.getFullYear()}-${p(since.getMonth() + 1)}-${p(since.getDate())} ${p(since.getHours())}:${p(since.getMinutes())}:${p(since.getSeconds())}`;
  // Excel abierto por la app para imprimir que haya quedado colgado (solo los iniciados durante la corrida).
  psCmd(`Get-Process EXCEL | Where-Object { $_.StartTime -ge [datetime]'${loc}' } | Stop-Process -Force`);
}

/** Procesos WebView2 que abrió la suite (carpeta EmpenoWebView2 + puerto de depuración): se pueden cerrar sin riesgo. */
export function killE2eWebViews(): void {
  psCmd(`Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -like '*EmpenoWebView2*' -and $_.CommandLine -like '*remote-debugging-port=${CDP_PORT}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`);
}
function portBusy(): boolean {
  const n = parseInt(psCmd(`@(Get-NetTCPConnection -State Listen -LocalPort ${CDP_PORT}).Count`).replace(/\D/g, "") || "0", 10);
  return n > 0;
}

export async function launchApp(): Promise<void> {
  saveRunState({ launches: (loadRunState().launches || 0) + 1 });
  for (let intento = 1; intento <= 3; intento++) {
    killApp();
    killE2eWebViews();
    // El navegador WebView2 anterior tarda en soltar el puerto: si se relanza antes, el nuevo arranca sin CDP.
    await waitFor(() => !portBusy(), 30_000, "puerto " + CDP_PORT + " libre", 1000);
    const child = spawn(path.join(APP_DIR, EXE_NAME), [], {
      cwd: APP_DIR,
      detached: true,
      stdio: "ignore",
      env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP_PORT}` },
    });
    child.unref();
    try {
      await waitFor(async () => {
        try { const r = await fetch(CDP_URL + "/json/list"); return r.ok; } catch { return false; }
      }, 60_000, "CDP de WebView2");
      return;
    } catch (e) {
      if (intento === 3) throw e;
    }
  }
}

export async function waitFor(fn: () => Promise<boolean> | boolean, timeoutMs: number, what: string, everyMs = 300): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, everyMs));
  }
  throw new Error("Tiempo agotado esperando " + what);
}

/* ---------- CDP: páginas de la app ---------- */
let _browser: Browser | null = null;
export async function browser(): Promise<Browser> {
  if (_browser && _browser.isConnected()) return _browser;
  _browser = await chromium.connectOverCDP(CDP_URL);
  return _browser;
}
export async function disconnect(): Promise<void> {
  // connectOverCDP: close() solo corta la conexión, no cierra la app.
  if (_browser) { try { await _browser.close(); } catch { /* ignorar */ } }
  _browser = null;
}
async function pages(): Promise<Page[]> {
  const b = await browser();
  return b.contexts().flatMap((c) => c.pages());
}
/** Página visible: shell.html si existe, si no login.html. */
/** login.html cuya ventana ya ingresó y quedó OCULTA (frmLoginWeb.Hide): no sirve para volver a ingresar. */
export const usedLogins = new WeakSet<Page>();
export async function findPage(kind: "shell" | "login", timeoutMs = 30_000): Promise<Page> {
  let found: Page | undefined;
  await waitFor(async () => {
    const all = (await pages()).filter((p) => p.url().endsWith(`/Dashboard/${kind}.html`) && !p.isClosed() && !usedLogins.has(p));
    // Tras cerrar sesión puede quedar el login.html original (ventana oculta): preferir la página visible.
    for (const p of all.reverse()) {
      // Un login ya usado quedó con el splash "BIENVENIDO" a la vista (ventana oculta): se descarta.
      // evaluate() sobre una ventana OCULTA del WebView2 puede no responder nunca: se corta a los 3 s.
      const st = await Promise.race([
        p.evaluate(() => ({ vis: document.visibilityState, usado: !!document.querySelector("#splash.show") })),
        new Promise<{ vis: string; usado: boolean }>((r) => setTimeout(() => r({ vis: "hidden", usado: true }), 3000)),
      ]).catch(() => ({ vis: "hidden", usado: true }));
      if (st.vis === "visible" && !(st.usado && p.url().endsWith("/login.html"))) { found = p; return true; }
    }
    found = all[0];
    return !!found && kind === "shell";
  }, timeoutMs, `página ${kind}.html`);
  return found!;
}
export async function currentShell(): Promise<Page | undefined> {
  return (await pages()).find((p) => p.url().endsWith("/Dashboard/shell.html") && !p.isClosed());
}

/* ---------- Impresiones (PDF del vigía) ---------- */
export type PrintEntry = { n: number; file: string; at: string; title: string };
export function prints(): PrintEntry[] {
  const log = path.join(PRINTS_DIR, "prints.log");
  if (!fs.existsSync(log)) return [];
  return fs.readFileSync(log, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l.replace(/^\uFEFF/, "")));
}
/** Espera `count` impresiones nuevas desde `before` y que cada PDF ya esté escrito. */
export async function waitPrints(before: number, count: number, timeoutMs = 180_000): Promise<PrintEntry[]> {
  await waitFor(() => prints().length >= before + count, timeoutMs, `${count} impresión(es)`);
  const nuevas = prints().slice(before, before + count);
  // A veces el diálogo de Print to PDF guarda el nombre correcto pero en la carpeta de arriba
  // (C:\tmp\empenos-wa): se busca ahí también y se mueve a e2e-prints.
  const listo = (p: PrintEntry) => {
    if (fs.existsSync(p.file) && fs.statSync(p.file).size > 0) return true;
    const alt = path.join(WORK_DIR, path.basename(p.file));
    if (fs.existsSync(alt) && fs.statSync(alt).size > 0) { try { fs.renameSync(alt, p.file); return true; } catch { return false; } }
    return false;
  };
  for (const p of nuevas) await waitFor(() => listo(p), 150_000, "PDF " + p.file);   // Print to PDF puede tardar con la máquina cargada
  return nuevas;
}
/** Texto plano del PDF (pdf-parse). */
export async function pdfText(file: string): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pdf = require("pdf-parse/lib/pdf-parse.js");
  const data = await pdf(fs.readFileSync(file));
  return data.text as string;
}

/* ---------- Fechas y montos ---------- */
export function ddmmyyyy(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}
export function today(): Date { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
/** Igual que .NET DateTime.AddMonths: si el día no existe en el mes destino, queda en el último día. */
export function addMonths(d: Date, n: number): Date {
  const r = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
  r.setDate(Math.min(d.getDate(), last));
  return r;
}
export function isoDate(v: string): string { return v.slice(0, 10); }
export function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** "₡26 978 000" / "₡1.234,50" → número. */
export function money(s: string): number {
  const t = s.replace(/[^\d,.\-]/g, "");
  // fmt() del shell usa espacio/punto de miles; si hay coma decimal la respetamos.
  if (/,\d{1,2}$/.test(t)) return parseFloat(t.replace(/\./g, "").replace(",", "."));
  return parseFloat(t.replace(/[.,](?=\d{3}(\D|$))/g, ""));
}

/* ---------- Estado de corrida (para teardown) ---------- */
export function saveRunState(s: Record<string, any>): void {
  const prev = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) : {};
  fs.writeFileSync(STATE_FILE, JSON.stringify({ ...prev, ...s }, null, 2));
}
export function loadRunState(): Record<string, any> {
  return fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) : {};
}

/* ---------- Aserciones compartidas ---------- */
export async function expectNoError(page: Page, selector: string): Promise<void> {
  await expect(page.locator(selector)).not.toHaveClass(/show/);
}
