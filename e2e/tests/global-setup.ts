import { execFileSync, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import {
  APP_DIR, BACKUP, BUILD_DIR, DB, DB_DIR, EXE_NAME, PRINTS_DIR, WORK_DIR,
  killApp, launchApp, saveRunState, sql, sqlFile,
} from "./helpers";
import { loginAs } from "./session";

/** Copia el build a e2e-app (si cambió) y apunta SU config a EmpenoE2E. Nunca toca bin\*\*.exe.config del repo. */
function prepareAppCopy(): void {
  const src = path.join(BUILD_DIR, EXE_NAME);
  const dst = path.join(APP_DIR, EXE_NAME);
  const stale = !fs.existsSync(dst) || fs.statSync(src).mtimeMs !== fs.statSync(dst).mtimeMs
    || fs.readFileSync(path.join(BUILD_DIR, "Dashboard", "shell.html")).compare(fs.readFileSync(path.join(APP_DIR, "Dashboard", "shell.html"))) !== 0;
  if (stale) {
    fs.rmSync(APP_DIR, { recursive: true, force: true });
    fs.cpSync(BUILD_DIR, APP_DIR, { recursive: true, preserveTimestamps: true });
  }
  const cfg = path.join(APP_DIR, EXE_NAME + ".config");
  const xml = fs.readFileSync(cfg, "utf8").replace(
    /connectionString="[^"]*"/,
    `connectionString="Data Source=(localdb)\\MSSQLLocalDB;Initial Catalog=${DB};Integrated Security=True;Connection Timeout=120"`,
  );
  fs.writeFileSync(cfg, xml);
  if (!/Initial Catalog=EmpenoE2E;/.test(fs.readFileSync(cfg, "utf8"))) throw new Error("La copia no quedó apuntando a EmpenoE2E");
}

function restoreDb(from: string): void {
  fs.mkdirSync(DB_DIR, { recursive: true });
  sql(`IF DB_ID('${DB}') IS NOT NULL BEGIN ALTER DATABASE ${DB} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ${DB}; END;
       RESTORE DATABASE ${DB} FROM DISK='${from}' WITH
         MOVE 'Empeno' TO '${DB_DIR}\\${DB}.mdf', MOVE 'Empeno_log' TO '${DB_DIR}\\${DB}_log.ldf', REPLACE, RECOVERY;
       ALTER DATABASE ${DB} SET RECOVERY SIMPLE;
       SELECT DB_ID('${DB}') id;`, "master");
  sql(`DBCC SHRINKFILE (Empeno_log, 64) WITH NO_INFOMSGS; SELECT 1 ok;`);
}

function startPrintWatcher(): number {
  fs.rmSync(PRINTS_DIR, { recursive: true, force: true });
  fs.mkdirSync(PRINTS_DIR, { recursive: true });
  const child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
    path.resolve(__dirname, "..", "scripts", "printwatch.ps1"), "-OutDir", PRINTS_DIR],
  { detached: false, stdio: "ignore", windowsHide: true });   // detached: PowerShell sin consola muere al arrancar
  child.unref();
  return child.pid!;
}

function defaultPrinter(): string {
  return execFileSync("powershell.exe", ["-NoProfile", "-Command",
    "(Get-CimInstance Win32_Printer | Where-Object Default).Name"], { encoding: "utf8", windowsHide: true }).trim();
}

export default async function globalSetup(): Promise<void> {
  fs.mkdirSync(WORK_DIR, { recursive: true });
  const printer = defaultPrinter();
  // Sin impresora PDF por defecto, un comprobante saldría en PAPEL: se aborta antes de tocar nada.
  if (printer !== "Microsoft Print to PDF") {
    throw new Error(`La impresora predeterminada es "${printer}". La suite solo corre con "Microsoft Print to PDF" para no imprimir en papel.`);
  }
  killApp();
  prepareAppCopy();
  // E2E_FAST=1 (solo para iterar): restaura la foto tomada tras el 1er ingreso DE HOY y se salta el barrido largo.
  // Una corrida completa (sin E2E_FAST) siempre parte de C:\Backup\empeno.bak.
  const snap = path.join(DB_DIR, "EmpenoE2E-postlogin.bak");
  const snapHoy = fs.existsSync(snap) && new Date(fs.statSync(snap).mtimeMs).toDateString() === new Date().toDateString();
  const fast = process.env.E2E_FAST === "1" && snapHoy;
  if (fast) restoreDb(snap); else {
    restoreDb(BACKUP);
    const seed = sqlFile(path.resolve(__dirname, "seed", "seed.sql"));
    fs.writeFileSync(path.join(WORK_DIR, "e2e-seed.json"), JSON.stringify(seed[seed.length - 1], null, 2));
  }
  const watcherPid = startPrintWatcher();
  saveRunState({ startedAt: new Date().toISOString(), watcherPid, printer, fast });
  await launchApp();
  // Primer ingreso del día: corre la reparación única + el barrido de intereses (genera las cuotas al día).
  await loginAs("admin", { firstOfDay: true });
  if (!fast) sql(`BACKUP DATABASE ${DB} TO DISK='${snap}' WITH INIT, COPY_ONLY; SELECT 1 ok;`, "master");
}
