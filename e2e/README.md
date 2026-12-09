# E2E — Empeños Nueva (Playwright sobre el WebView2 real)

Maneja la app de escritorio REAL (WinForms + WebView2): Playwright se conecta por CDP al WebView2 y las
ventanas nativas (PIN, MessageBox) se manejan con UI Automation / Win32 desde `scripts/uia.ps1`.

## Correr (un comando)

```bash
cd e2e && npm install && npx playwright test
```

- `npx playwright test --grep @grupoA` — cambios entregados · `--grep @grupoB` — smoke de toda la app.
- Reporte HTML: `npx playwright show-report playwright-report`.
- `E2E_FAST=1` (solo para iterar): parte de la foto tomada tras el 1er ingreso de HOY y se salta el barrido (~8 min).

## Qué hace la corrida

1. Copia `Empeño.WindowsForms\bin\Debug` a `C:\tmp\empenos-wa\e2e-app` y apunta SU `.exe.config` a `EmpenoE2E`
   (nunca toca el config del repo ni la base `Empeno`).
2. Restaura `EmpenoE2E` en `(localdb)\MSSQLLocalDB` desde `C:\Backup\empeno.bak` y siembra `tests/seed/seed.sql`
   (fechas relativas al día de la corrida; empeños 990001-990099).
3. Arranca el vigía de impresión (`scripts/printwatch.ps1`): cada comprobante (Excel → "Microsoft Print to PDF")
   se guarda como PDF en `C:\tmp\empenos-wa\e2e-prints\`. Si la impresora predeterminada no es
   "Microsoft Print to PDF" la suite se aborta (nada sale en papel). No cambia configuraciones del sistema.
4. Abre la app con `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` y entra como Admin
   (reparación + barrido de intereses del primer ingreso).
5. Al final cierra la app, el vigía y cualquier Excel abierto por la corrida.

Requisitos: Windows con LocalDB, Excel, impresora "Microsoft Print to PDF" predeterminada, build Debug al día.
