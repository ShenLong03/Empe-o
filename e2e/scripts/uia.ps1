# Windows UI Automation para las ventanas NATIVAS de Empeños Nueva (MessageBox, frmPIN) y para el
# diálogo "Guardar salida de impresión como" de Microsoft Print to PDF. Lo llama helpers.ts.
# Salida: una línea JSON.
#   -Action list                         -> ventanas de nivel superior visibles (pid, clase, título, textos)
#   -Action pin    -Value 1973           -> escribe el PIN en frmPIN y pulsa Aceptar
#   -Action pinCancel                    -> pulsa Cancelar en frmPIN
#   -Action msgbox [-Button Aceptar]     -> lee el texto del primer MessageBox (#32770) del proceso y lo cierra
#   -Action saveas -Value C:\ruta.pdf    -> completa el diálogo Guardar de Print to PDF y pulsa Guardar
#   -Action wait   -Title "texto"        -> espera una ventana cuyo título contenga el texto
param(
  [Parameter(Mandatory = $true)][string]$Action,
  [string]$Value,
  [string]$Button,
  [string]$Title,
  [int]$ProcessId = 0,
  [int]$TimeoutMs = 15000
)
$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$AE = [System.Windows.Automation.AutomationElement]
$TS = [System.Windows.Automation.TreeScope]
$PC = [System.Windows.Automation.PropertyCondition]

function Out-Json($o) { ConvertTo-Json -InputObject $o -Depth 5 -Compress }

function Top-Windows {
  # UIA cuelga las ventanas "owned" (MessageBox, diálogos modales) DEBAJO de su dueña, no del escritorio:
  # se recorren las ventanas hijas (solo ControlType.Window, sin bajar al árbol del WebView) hasta 3 niveles.
  $root = $AE::RootElement
  $winCond = New-Object $PC($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::Window)
  $res = @()
  $level = @($root.FindAll($TS::Children, [System.Windows.Automation.Condition]::TrueCondition))
  for ($d = 0; $d -lt 3 -and $level.Count -gt 0; $d++) {
    $next = @()
    foreach ($w in $level) {
      try {
        if ($ProcessId -gt 0 -and $w.Current.ProcessId -ne $ProcessId) { continue }
        $res += $w
        $next += @($w.FindAll($TS::Children, $winCond))
      } catch { }
    }
    $level = $next
  }
  return $res
}

function Texts($w) {
  $t = @()
  try {
    $items = $w.FindAll($TS::Descendants, (New-Object $PC($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::Text)))
    foreach ($i in $items) { if ($i.Current.Name) { $t += $i.Current.Name } }
  } catch { }
  return $t
}

function Find-ByAutomationId($w, $id) {
  return $w.FindFirst($TS::Descendants, (New-Object $PC($AE::AutomationIdProperty, $id)))
}

Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public static class W32 {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, string l);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
}
"@

# WinForms aquí solo expone Panes (sin ValuePattern/InvokePattern): se trabaja con el HWND (WM_SETTEXT / BM_CLICK).
function Find-ByClass($w, $fragment, $name) {
  foreach ($e in $w.FindAll($TS::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) {
    if ($e.Current.ClassName -like "*$fragment*" -and (-not $name -or $e.Current.Name -eq $name)) { return $e }
  }
  return $null
}
function Hwnd($e) { return [IntPtr]$e.Current.NativeWindowHandle }

function Find-Button($w, $name) {
  $c = New-Object System.Windows.Automation.AndCondition(
    (New-Object $PC($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)),
    (New-Object $PC($AE::NameProperty, $name)))
  return $w.FindFirst($TS::Descendants, $c)
}

function Invoke-El($el) {
  $p = $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  $p.Invoke()
}

function Set-Value($el, $v) {
  $p = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
  $p.SetValue($v)
}

function Wait-For([scriptblock]$finder) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt $TimeoutMs) {
    $r = & $finder
    if ($r) { return $r }
    Start-Sleep -Milliseconds 250
  }
  return $null
}

function Find-Pin {
  foreach ($w in (Top-Windows)) {
    try {
      # WinForms no expone AutomationId aquí: frmPIN se reconoce por su título (Text = "frmPIN").
      if ($w.Current.Name -eq "frmPIN" -or $w.Current.AutomationId -eq "frmPIN") { return $w }
    } catch { }
  }
  return $null
}

function Find-MsgBox {
  foreach ($w in (Top-Windows)) {
    try {
      if ($w.Current.ClassName -eq "#32770") {
        # Excluir el diálogo Guardar (tiene caja de nombre de archivo).
        $fn = Find-ByAutomationId $w "1001"
        if (-not $fn) { return $w }
      }
    } catch { }
  }
  return $null
}

function Find-SaveDialog {
  foreach ($w in (Top-Windows)) {
    try {
      if ($w.Current.ClassName -eq "#32770") {
        $fn = Find-ByAutomationId $w "1001"
        if ($fn) { return $w }
      }
    } catch { }
  }
  return $null
}

switch ($Action) {
  "list" {
    $o = @()
    foreach ($w in (Top-Windows)) {
      try {
        if ($w.Current.IsOffscreen) { continue }
        $o += [pscustomobject]@{ pid = $w.Current.ProcessId; cls = $w.Current.ClassName; name = $w.Current.Name; aid = $w.Current.AutomationId }
      } catch { }
    }
    Out-Json @{ ok = $true; windows = $o }
  }
  "pin" {
    $w = Wait-For { Find-Pin }
    if (-not $w) { Out-Json @{ ok = $false; error = "frmPIN no apareció" }; break }
    $txt = Find-ByClass $w "EDIT" $null
    $btn = Find-ByClass $w "BUTTON" "Aceptar"
    if (-not $txt -or -not $btn) {
      $d = @(); foreach ($e in $w.FindAll($TS::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) { $d += ($e.Current.ControlType.ProgrammaticName + '|' + $e.Current.Name + '|' + $e.Current.ClassName) }
      Out-Json @{ ok = $false; error = 'sin caja/botón de PIN'; win = $w.Current.Name; dump = $d }; break
    }
    [void][W32]::SendMessage((Hwnd $txt), 0x000C, [IntPtr]::Zero, $Value)               # WM_SETTEXT
    Start-Sleep -Milliseconds 150
    [void][W32]::PostMessage((Hwnd $btn), 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)      # BM_CLICK (Aceptar() es async)
    # Aceptar() cierra frmPIN al terminar; si el PIN no tiene acceso antes muestra un MessageBox "Alerta".
    $sw = [Diagnostics.Stopwatch]::StartNew(); $mbTexts = $null
    while ($sw.ElapsedMilliseconds -lt $TimeoutMs) {
      $mb = Find-MsgBox
      if ($mb) { $mbTexts = Texts $mb; break }
      if (-not (Find-Pin)) { break }
      Start-Sleep -Milliseconds 200
    }
    Out-Json @{ ok = $true; closed = (-not (Find-Pin)); msgbox = $mbTexts }
  }
  "pinCancel" {
    $w = Wait-For { Find-Pin }
    if (-not $w) { Out-Json @{ ok = $false; error = "frmPIN no apareció" }; break }
    $bc = Find-ByClass $w "BUTTON" "Cancelar"
    [void][W32]::PostMessage((Hwnd $bc), 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
    Out-Json @{ ok = $true }
  }
  "msgbox" {
    $w = Wait-For { Find-MsgBox }
    if (-not $w) { Out-Json @{ ok = $false; error = "MessageBox no apareció" }; break }
    $title = $w.Current.Name
    $texts = Texts $w
    $btns = @($w.FindAll($TS::Descendants, (New-Object $PC($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button))))
    $target = $null
    if ($Button) { foreach ($b in $btns) { if ($b.Current.Name -eq $Button) { $target = $b; break } } }
    # Botones del cuerpo del MessageBox: AutomationId 1 (Aceptar/OK), 2 (Cancelar/OK único), 6 (Sí), 7 (No).
    if (-not $target) { foreach ($id in @('2','1','6')) { foreach ($b in $btns) { if ($b.Current.AutomationId -eq $id) { $target = $b; break } }; if ($target) { break } } }
    if (-not $target) { foreach ($b in $btns) { if ($b.Current.Name -in @('Aceptar','OK','Sí')) { $target = $b; break } } }
    $clicked = $null
    if ($target) { $clicked = $target.Current.Name; try { Invoke-El $target } catch { } }
    Start-Sleep -Milliseconds 300
    try { if ($w.Current.ProcessId) { $wp = $w.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern); $wp.Close(); $clicked = "$clicked+close" } } catch { }
    $texts = ($texts -join ' | ')
    Out-Json @{ ok = $true; title = $title; texts = $texts; clicked = $clicked }
  }
  "saveas" {
    $w = Wait-For { Find-SaveDialog }
    if (-not $w) { Out-Json @{ ok = $false; error = "Diálogo Guardar no apareció" }; break }
    $fn = Find-ByAutomationId $w "1001"
    Set-Value $fn $Value
    Start-Sleep -Milliseconds 200
    $save = Find-ByAutomationId $w "1"
    Invoke-El $save
    Start-Sleep -Milliseconds 500
    # Si el archivo existe aparece "¿Desea reemplazarlo?": confirmar con Sí.
    $conf = Find-MsgBox
    if ($conf) {
      $yes = Find-ByAutomationId $conf "CommandButton_6"
      if (-not $yes) { $yes = $conf.FindFirst($TS::Descendants, (New-Object $PC($AE::NameProperty, "Sí"))) }
      if ($yes) { Invoke-El $yes }
    }
    Out-Json @{ ok = $true; title = $w.Current.Name; pid = $w.Current.ProcessId }
  }
  "wait" {
    $w = Wait-For { foreach ($x in (Top-Windows)) { try { if ($x.Current.Name -like "*$Title*") { return $x } } catch { } } }
    if ($w) { Out-Json @{ ok = $true; name = $w.Current.Name; cls = $w.Current.ClassName } } else { Out-Json @{ ok = $false } }
  }
  default { Out-Json @{ ok = $false; error = "acción desconocida $Action" } }
}
