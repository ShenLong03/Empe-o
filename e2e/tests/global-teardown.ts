import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { WORK_DIR, appPids, disconnect, killApp, killE2eWebViews, killStrayExcel, loadRunState, saveRunState } from "./helpers";
import { sessionLog } from "./session";

export default async function globalTeardown(): Promise<void> {
  const st = loadRunState();
  await disconnect();
  killApp();
  killE2eWebViews();
  if (st.watcherPid) {
    try { execFileSync("taskkill", ["/PID", String(st.watcherPid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); } catch { /* ya terminó */ }
  }
  if (st.startedAt) killStrayExcel(new Date(st.startedAt));
  const printer = execFileSync("powershell.exe", ["-NoProfile", "-Command",
    "(Get-CimInstance Win32_Printer | Where-Object Default).Name"], { encoding: "utf8", windowsHide: true }).trim();
  const left = appPids();
  saveRunState({ finishedAt: new Date().toISOString(), printerAtEnd: printer, printerUnchanged: printer === st.printer, appProcessesLeft: left.length });
  if (sessionLog.length) fs.appendFileSync(path.join(WORK_DIR, "e2e-session.log"), sessionLog.join("\n") + "\n");
  if (left.length) throw new Error("Quedaron procesos de la app e2e: " + left.join(","));
}
