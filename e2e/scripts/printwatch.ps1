# Vigía de impresión: la app imprime los comprobantes con Excel (PrintOut) a la impresora predeterminada.
# Con "Microsoft Print to PDF" eso abre "Guardar impresión como" (diálogo #32770 que NO aparece en el árbol
# UIA del escritorio). Se busca con Win32 EnumWindows y se completa por HWND (WM_SETTEXT + BM_CLICK).
# Cada impresión queda como PDF en -OutDir (nunca papel) y se registra en <OutDir>\prints.log (JSON por línea).
param(
  [Parameter(Mandatory = $true)][string]$OutDir,
  [int]$PollMs = 300,
  [switch]$Once
)
$ErrorActionPreference = "Continue"
Add-Type @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class PW {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr h, int id);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, string l);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, int m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static string Cls(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  public static string Txt(IntPtr h) { var s = new StringBuilder(512); GetWindowText(h, s, 512); return s.ToString(); }
  // Diálogo Guardar: #32770 visible con un Edit de id 1001 (caja "Nombre") en algún nivel.
  public static IntPtr FindSaveDialog() {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || Cls(h) != "#32770") return true;
      if (FileNameEdit(h) != IntPtr.Zero) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static IntPtr FileNameEdit(IntPtr dlg) {
    IntPtr e = IntPtr.Zero;
    EnumChildWindows(dlg, (h, l) => {
      if (GetDlgCtrlID(h) == 1001 && Cls(h) == "Edit") { e = h; return false; }
      return true;
    }, IntPtr.Zero);
    return e;
  }
}
"@
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$log = Join-Path $OutDir "prints.log"
$n = 0
while ($true) {
  try {
    $dlg = [PW]::FindSaveDialog()
    if ($dlg -ne [IntPtr]::Zero) {
      $n++
      $file = Join-Path $OutDir ("print-{0:D3}-{1}.pdf" -f $n, (Get-Date -Format "HHmmss"))
      # El diálogo recién creado todavía pone su nombre por defecto: esperar a que termine de inicializar,
      # escribir la ruta, pulsar Guardar y reintentar si el diálogo sigue abierto.
      Start-Sleep -Milliseconds 900
      for ($try = 1; $try -le 4; $try++) {
        if (-not [PW]::IsWindowVisible($dlg)) { break }
        $edit = [PW]::FileNameEdit($dlg)
        [void][PW]::SendMessage($edit, 0x000C, [IntPtr]::Zero, $file)                     # WM_SETTEXT
        Start-Sleep -Milliseconds 400
        $save = [PW]::GetDlgItem($dlg, 1)                                                 # botón Guardar (IDOK)
        [void][PW]::PostMessage($save, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)            # BM_CLICK
        $sw = [Diagnostics.Stopwatch]::StartNew()
        while ($sw.ElapsedMilliseconds -lt 4000 -and [PW]::IsWindowVisible($dlg)) { Start-Sleep -Milliseconds 200 }
      }
      $procId = 0; [void][PW]::GetWindowThreadProcessId($dlg, [ref]$procId)
      $line = ConvertTo-Json -Compress -InputObject ([pscustomobject]@{ n = $n; file = $file; at = (Get-Date -Format "yyyy-MM-ddTHH:mm:ss.fff"); title = [PW]::Txt($dlg); pid = $procId })
      Add-Content -Path $log -Value $line -Encoding UTF8
      if ($Once) { break }
      Start-Sleep -Milliseconds 1500
    }
  } catch { }
  Start-Sleep -Milliseconds $PollMs
}
