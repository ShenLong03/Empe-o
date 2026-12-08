# Empenos (Tico Manager) - application icon generator, candidate A "Diamante" (white faceted gem).
# Draws the icon with System.Drawing (anti-aliased, high quality) and writes a multi-size .ico
# (16/24/32/48/64/128 as 32-bit BMP + 256 as PNG) plus <name>-<size>.png previews.
# Same conventions as build-star-ico.ps1: output to an ASCII folder, then copy the .ico
# into the project. Files are written with System.IO (not GDI+ Save), so any path works.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File build-diamante-ico.ps1 [-OutDir <dir>]
param(
    [string]$OutDir = 'C:\Temp\empeno-icons',
    [string]$IconName = 'empenos-diamante'
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

# ---------------------------------------------------------------------------
# Palette, taken from Dashboard/shell.html + login.html (light-theme tokens are
# used for the tile because they keep a white glyph readable):
#   --violet #7c3aed   --fusia #d63ab0   --pink #e0559b   --amber #ffb44d / #c9820f
# ---------------------------------------------------------------------------
$script:TileStops = @('7c3aed', 'b13dc9', 'e0559b')
$script:GoldStops = @('ffe7a3', 'ffb44d', 'd98a12')
$script:GoldStopsSmall = @('ffe9a8', 'ffc24f', 'f0a21c')   # flatter/brighter: keeps contrast on the pink end at 16-32 px
$script:Ink = '2a0f5c'          # deep violet used for marks and shadows

function Col([string]$hex, [int]$a = -1) {
    $h = $hex.TrimStart('#')
    $alpha = 255
    if ($h.Length -eq 8) { $alpha = [Convert]::ToInt32($h.Substring(0, 2), 16); $h = $h.Substring(2) }
    if ($a -ge 0) { $alpha = $a }
    return [System.Drawing.Color]::FromArgb($alpha,
        [Convert]::ToInt32($h.Substring(0, 2), 16),
        [Convert]::ToInt32($h.Substring(2, 2), 16),
        [Convert]::ToInt32($h.Substring(4, 2), 16))
}

# Glyphs are authored on a 0..100 grid that is mapped onto the tile ("frame").
# Small sizes switch the frame to (0,0,100) so coordinates are plain pixels.
$script:FX = 0.0; $script:FY = 0.0; $script:FS = 100.0
function Set-Frame([double]$x, [double]$y, [double]$s) { $script:FX = $x; $script:FY = $y; $script:FS = $s }
function MapX([double]$u) { return $script:FX + $u * $script:FS / 100.0 }
function MapY([double]$v) { return $script:FY + $v * $script:FS / 100.0 }
function MapL([double]$l) { return $l * $script:FS / 100.0 }

function Pts([double[]]$c) {
    $n = [int]($c.Length / 2)
    $arr = New-Object 'System.Drawing.PointF[]' $n
    for ($i = 0; $i -lt $n; $i++) {
        $arr[$i] = New-Object System.Drawing.PointF([single](MapX $c[2 * $i]), [single](MapY $c[2 * $i + 1]))
    }
    return , $arr
}
function RectF([double]$x, [double]$y, [double]$w, [double]$h) {
    return New-Object System.Drawing.RectangleF([single](MapX $x), [single](MapY $y), [single](MapL $w), [single](MapL $h))
}
function PolyPath([double[]]$c) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $p.AddPolygon((Pts $c))
    return $p
}
function CirclePath([double]$cx, [double]$cy, [double]$r) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $p.AddEllipse((RectF ($cx - $r) ($cy - $r) (2 * $r) (2 * $r)))
    return $p
}
function RingPath([double]$cx, [double]$cy, [double]$r1, [double]$r2) {
    # Alternate fill mode: outer minus inner = annulus
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $p.AddEllipse((RectF ($cx - $r1) ($cy - $r1) (2 * $r1) (2 * $r1)))
    $p.AddEllipse((RectF ($cx - $r2) ($cy - $r2) (2 * $r2) (2 * $r2)))
    return $p
}
function RectsPath([double[][]]$rects) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $p.FillMode = [System.Drawing.Drawing2D.FillMode]::Winding
    foreach ($r in $rects) { $p.AddRectangle((RectF $r[0] $r[1] $r[2] $r[3])) }
    return $p
}

# Multi-stop linear gradient over a rectangle (angle in degrees, 0 = left->right, 90 = top->bottom).
function New-Grad([System.Drawing.RectangleF]$r, [string[]]$hex, [single[]]$pos, [single]$angle) {
    $rr = New-Object System.Drawing.RectangleF(($r.X - 1), ($r.Y - 1), ($r.Width + 2), ($r.Height + 2))
    $b = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rr, (Col $hex[0]), (Col $hex[-1]), $angle, $true)
    $cb = New-Object System.Drawing.Drawing2D.ColorBlend($hex.Length)
    $cols = New-Object 'System.Drawing.Color[]' $hex.Length
    for ($i = 0; $i -lt $hex.Length; $i++) { $cols[$i] = Col $hex[$i] }
    $cb.Colors = $cols
    $cb.Positions = $pos
    $b.InterpolationColors = $cb
    $b.WrapMode = [System.Drawing.Drawing2D.WrapMode]::TileFlipXY
    return $b
}
function Fill-Path($g, $path, [string]$hex) {
    $b = New-Object System.Drawing.SolidBrush((Col $hex))
    $g.FillPath($b, $path); $b.Dispose()
}
function Fill-Poly($g, [string]$hex, [double[]]$c) {
    $b = New-Object System.Drawing.SolidBrush((Col $hex))
    $g.FillPolygon($b, (Pts $c)); $b.Dispose()
}

# Superellipse ("squircle"), exponent 5 ~ modern app-icon corner.
function New-SquirclePath([double]$x, [double]$y, [double]$w, [double]$n = 5.0, [int]$steps = 240) {
    $cx = $x + $w / 2.0; $cy = $y + $w / 2.0; $a = $w / 2.0
    $pts = New-Object 'System.Drawing.PointF[]' $steps
    for ($i = 0; $i -lt $steps; $i++) {
        $t = 2.0 * [Math]::PI * $i / $steps
        $c = [Math]::Cos($t); $s = [Math]::Sin($t)
        $px = $cx + $a * [Math]::Sign($c) * [Math]::Pow([Math]::Abs($c), 2.0 / $n)
        $py = $cy + $a * [Math]::Sign($s) * [Math]::Pow([Math]::Abs($s), 2.0 / $n)
        $pts[$i] = New-Object System.Drawing.PointF([single]$px, [single]$py)
    }
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddPolygon($pts)
    return $path
}

# Shadow of a set of paths (union), offset by (dx,dy) px and blurred by rendering at 1/k scale
# and upscaling bicubic. k = 1 gives a crisp offset shadow for the small sizes.
function Draw-Shadow($g, [int]$size, $paths, [double]$dx, [double]$dy, [string]$hex, [int]$alpha, [int]$k) {
    $sw = [int][Math]::Ceiling($size / [double]$k) + 2
    $small = New-Object System.Drawing.Bitmap($sw, $sw, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $sg = [System.Drawing.Graphics]::FromImage($small)
    $sg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $sg.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $sg.Clear([System.Drawing.Color]::Transparent)
    $sg.TranslateTransform([single]1, [single]1)
    $sg.ScaleTransform([single](1.0 / $k), [single](1.0 / $k))
    $black = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::Black)
    foreach ($p in $paths) { $sg.FillPath($black, $p) }
    $black.Dispose(); $sg.Dispose()

    $c = Col $hex
    $cm = New-Object System.Drawing.Imaging.ColorMatrix
    $cm.Matrix40 = [single]($c.R / 255.0); $cm.Matrix41 = [single]($c.G / 255.0); $cm.Matrix42 = [single]($c.B / 255.0)
    $cm.Matrix33 = [single]($alpha / 255.0)
    $ia = New-Object System.Drawing.Imaging.ImageAttributes
    $ia.SetColorMatrix($cm)
    $ia.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
    $x0 = $dx - $k; $y0 = $dy - $k; $span = $sw * $k
    $dest = New-Object 'System.Drawing.PointF[]' 3
    $dest[0] = New-Object System.Drawing.PointF([single]$x0, [single]$y0)
    $dest[1] = New-Object System.Drawing.PointF([single]($x0 + $span), [single]$y0)
    $dest[2] = New-Object System.Drawing.PointF([single]$x0, [single]($y0 + $span))
    $src = New-Object System.Drawing.RectangleF(0, 0, $sw, $sw)
    $g.DrawImage($small, $dest, $src, [System.Drawing.GraphicsUnit]::Pixel, $ia)
    $ia.Dispose(); $small.Dispose()
}

# Brand tile: squircle with the violet -> fuchsia -> pink gradient (135deg like the in-app mark).
function Draw-Tile($g, [int]$size) {
    $x = $script:FX; $y = $script:FY; $w = $script:FS
    $path = New-SquirclePath $x $y $w
    if ($size -ge 64) {
        Draw-Shadow $g $size @($path) 0 ($size * 0.022) '1b0b3f' 105 ([int][Math]::Max(2, [Math]::Round($size / 28.0)))
    }
    $rect = New-Object System.Drawing.RectangleF([single]$x, [single]$y, [single]$w, [single]$w)
    $br = New-Grad $rect $script:TileStops @(0.0, 0.55, 1.0) 45
    $g.FillPath($br, $path); $br.Dispose()
    if ($size -ge 32) {
        # gentle top sheen, fades out before the middle
        $sb = New-Grad $rect @('30ffffff', '00ffffff', '00ffffff') @(0.0, 0.55, 1.0) 90
        $g.FillPath($sb, $path); $sb.Dispose()
    }
}

# Brilliant-cut gem in side view. Returns the key points (relative to the current frame units).
function Get-GemPoints([double]$cx, [double]$top, [double]$w, [double]$h) {
    $gy = $top + 0.30 * $h
    return @{
        T1 = @(($cx - 0.26 * $w), $top); T2 = @(($cx + 0.26 * $w), $top)
        G0 = @(($cx - 0.5 * $w), $gy); G3 = @(($cx + 0.5 * $w), $gy)
        A = @(($cx - 0.20 * $w), $gy); B = @(($cx + 0.20 * $w), $gy)
        C = @($cx, ($top + $h))
    }
}
function Get-GemPath($p) { return PolyPath ($p.T1 + $p.T2 + $p.G3 + $p.C + $p.G0) }
# detail: 'solid' (silhouette), 'two' (one shaded facet), 'full' (six facets, light from top-left)
function Draw-Gem($g, $p, [string]$detail) {
    Fill-Poly $g 'ffffff' ($p.T1 + $p.T2 + $p.G3 + $p.C + $p.G0)
    if ($detail -eq 'solid') { return }
    if ($detail -eq 'two') {
        Fill-Poly $g 'dcc8ff' ($p.T2 + $p.G3 + $p.C + $p.B)
        return
    }
    Fill-Poly $g 'f2eaff' ($p.T1 + $p.G0 + $p.A)        # crown left
    Fill-Poly $g 'dac6ff' ($p.T2 + $p.G3 + $p.B)        # crown right
    Fill-Poly $g 'e8daff' ($p.G0 + $p.A + $p.C)         # pavilion left
    Fill-Poly $g 'f9f5ff' ($p.A + $p.B + $p.C)          # pavilion centre
    Fill-Poly $g 'c4a5f6' ($p.B + $p.G3 + $p.C)         # pavilion right (shade)
}

# Four-point sparkle with concave sides.
function Get-SparklePath([double]$cx, [double]$cy, [double]$r) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $tips = @(@($cx, ($cy - $r)), @(($cx + $r), $cy), @($cx, ($cy + $r)), @(($cx - $r), $cy))
    $q = 0.13 * $r
    $ctrl = @(@(($cx + $q), ($cy - $q)), @(($cx + $q), ($cy + $q)), @(($cx - $q), ($cy + $q)), @(($cx - $q), ($cy - $q)))
    for ($i = 0; $i -lt 4; $i++) {
        $pp = Pts ($tips[$i] + $ctrl[$i] + $ctrl[$i] + $tips[($i + 1) % 4])
        $path.AddBezier($pp[0], $pp[1], $pp[2], $pp[3])
    }
    $path.CloseFigure()
    return $path
}

# ---------------------------------------------------------------------------
# Candidate A - "Diamante": white brilliant-cut gem (valuables / jewellery) on the brand tile.
# ---------------------------------------------------------------------------
function Draw-Glyph($g, [int]$size) {
    if ($size -le 16) {
        Set-Frame 0 0 100                                  # pixel coordinates from here on
        $p = Get-GemPoints 8 3 12 10
        Draw-Shadow $g $size @((Get-GemPath $p)) 0 1 $script:Ink 90 1
        Draw-Gem $g $p 'two'
        return
    }
    if ($size -le 32) {
        $p = Get-GemPoints 50 23 70 56
        Draw-Shadow $g $size @((Get-GemPath $p)) 0 1 $script:Ink 90 1
        Draw-Gem $g $p 'two'
        return
    }
    $p = Get-GemPoints 50 25 66 53
    Draw-Shadow $g $size @((Get-GemPath $p)) 0 ($size * 0.03) $script:Ink 110 ([int][Math]::Max(2, [Math]::Round($size / 36.0)))
    Draw-Gem $g $p 'full'
    if ($size -ge 64) { Fill-Path $g (Get-SparklePath 82 21 9) 'ffffff' }
}

# ---------------------------------------------------------------------------
# Render every frame, save PNG previews and write the multi-size .ico
# (16..128 as 32-bit BMP/DIB with AND mask for maximum compatibility, 256 as PNG).
# ---------------------------------------------------------------------------
$sizes = @(16, 24, 32, 48, 64, 128, 256)
$margins = @{ 16 = 0; 24 = 1; 32 = 1; 48 = 2; 64 = 3; 128 = 6; 256 = 12 }

function New-IconBitmap([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)
    $m = $margins[$size]
    $w = $size - 2 * $m
    $ty = if ($size -ge 64) { [Math]::Round($m * 0.6) } else { $m }   # leave room for the tile shadow
    Set-Frame $m $ty $w
    $null = Draw-Tile $g $size
    Set-Frame $m $ty $w
    $null = Draw-Glyph $g $size
    $g.Dispose()
    return $bmp
}

function Get-PngBytes($bmp) {
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $b = $ms.ToArray(); $ms.Dispose()
    return , $b
}

function Get-DibBytes($bmp) {
    $w = $bmp.Width; $h = $bmp.Height
    $rect = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
    $data = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $stride = $data.Stride
    $raw = New-Object byte[] ($stride * $h)
    [System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $raw, 0, $raw.Length)
    $bmp.UnlockBits($data)
    $maskStride = [int]([Math]::Floor(($w + 31) / 32) * 4)
    $mask = New-Object byte[] ($maskStride * $h)
    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)
    # BITMAPINFOHEADER; height is doubled because the AND mask follows the colour data
    $bw.Write([UInt32]40); $bw.Write([Int32]$w); $bw.Write([Int32]($h * 2))
    $bw.Write([UInt16]1); $bw.Write([UInt16]32); $bw.Write([UInt32]0)
    $bw.Write([UInt32]($w * $h * 4 + $maskStride * $h))
    $bw.Write([Int32]0); $bw.Write([Int32]0); $bw.Write([UInt32]0); $bw.Write([UInt32]0)
    for ($y = $h - 1; $y -ge 0; $y--) {
        $bw.Write($raw, $y * $stride, $w * 4)        # BGRA, bottom-up
        $row = $h - 1 - $y
        for ($x = 0; $x -lt $w; $x++) {
            if ($raw[$y * $stride + $x * 4 + 3] -eq 0) {
                $idx = $row * $maskStride + [int][Math]::Floor($x / 8)
                $mask[$idx] = [byte]($mask[$idx] -bor (0x80 -shr ($x % 8)))
            }
        }
    }
    $bw.Write($mask)
    $bw.Flush()
    $bytes = $ms.ToArray()
    $bw.Dispose(); $ms.Dispose()
    return , $bytes
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$frames = New-Object 'System.Collections.Generic.List[byte[]]'
foreach ($sz in $sizes) {
    $bmp = New-IconBitmap $sz
    $png = Get-PngBytes $bmp
    [System.IO.File]::WriteAllBytes((Join-Path $OutDir ('{0}-{1}.png' -f $IconName, $sz)), $png)
    if ($sz -ge 256) { $frames.Add($png) } else { $frames.Add((Get-DibBytes $bmp)) }
    $bmp.Dispose()
}

$icoPath = Join-Path $OutDir ('{0}.ico' -f $IconName)
$fs = [System.IO.File]::Create($icoPath)
$bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$sizes.Count)   # ICONDIR
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
    $dim = if ($sizes[$i] -ge 256) { 0 } else { $sizes[$i] }
    $bw.Write([byte]$dim); $bw.Write([byte]$dim); $bw.Write([byte]0); $bw.Write([byte]0)
    $bw.Write([UInt16]1); $bw.Write([UInt16]32)
    $bw.Write([UInt32]$frames[$i].Length); $bw.Write([UInt32]$offset)
    $offset += $frames[$i].Length
}
foreach ($f in $frames) { $bw.Write($f) }
$bw.Close(); $fs.Close()

Write-Output ('ICO: {0}  ({1} bytes, {2} frames)' -f $icoPath, (Get-Item $icoPath).Length, $sizes.Count)
Write-Output ('PNG: {0}\{1}-<size>.png' -f $OutDir, $IconName)
