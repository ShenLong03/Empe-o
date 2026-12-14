# Ejecuta SQL contra LocalDB y devuelve las filas como JSON (una lista por cada result set).
# Uso: powershell -File sql.ps1 -Db EmpenoE2E -File consulta.sql   |   -Query "SELECT 1"
param(
  [string]$Db = "EmpenoE2E",
  [string]$Query,
  [string]$File,
  [string]$Server = "(localdb)\MSSQLLocalDB",
  [int]$Timeout = 600
)
$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
if ($File) { $Query = [System.IO.File]::ReadAllText($File, [System.Text.Encoding]::UTF8) }
$cn = New-Object System.Data.SqlClient.SqlConnection("Data Source=$Server;Initial Catalog=$Db;Integrated Security=True;Connection Timeout=60")
$cn.Open()
$sets = New-Object System.Collections.ArrayList
try {
  foreach ($batch in ($Query -split "(?m)^\s*GO\s*$")) {
    if (-not $batch.Trim()) { continue }
    $cmd = $cn.CreateCommand(); $cmd.CommandText = $batch; $cmd.CommandTimeout = $Timeout
    $rd = $cmd.ExecuteReader()
    do {
      if ($rd.FieldCount -gt 0) {
        $rows = New-Object System.Collections.ArrayList
        while ($rd.Read()) {
          $o = [ordered]@{}
          for ($i = 0; $i -lt $rd.FieldCount; $i++) {
            $v = $rd.GetValue($i)
            if ($v -is [DBNull]) { $v = $null }
            elseif ($v -is [DateTime]) { $v = $v.ToString("yyyy-MM-ddTHH:mm:ss") }
            $o[$rd.GetName($i)] = $v
          }
          [void]$rows.Add([pscustomobject]$o)
        }
        [void]$sets.Add([pscustomobject]@{ rows = $rows.ToArray() })
      }
    } while ($rd.NextResult())
    $rd.Close()
  }
} finally { $cn.Close() }
ConvertTo-Json -InputObject ([pscustomobject]@{ sets = $sets.ToArray() }) -Depth 6 -Compress
