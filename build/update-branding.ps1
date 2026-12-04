[CmdletBinding()]
param(
    [string]$Source = (Join-Path $PSScriptRoot 'branding/schema-map.png')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

# Keep the full-resolution map outside public/. Ship only the sizes each surface uses.
function ConvertTo-BrandingPng {
    param(
        [System.Drawing.Image]$Image,
        [int]$Size,
        [int]$TargetHeight = $Size
    )

    $bitmap = [System.Drawing.Bitmap]::new(
        $Size, $TargetHeight, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
    )
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.Clear([System.Drawing.Color]::Transparent)
        $graphics.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
        $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $scale = [Math]::Min($Size / [double]$Image.Width, $TargetHeight / [double]$Image.Height)
        $width = [single]($Image.Width * $scale)
        $height = [single]($Image.Height * $scale)
        $x = [single](($Size - $width) / 2)
        $y = [single](($TargetHeight - $height) / 2)
        $graphics.DrawImage($Image, $x, $y, $width, $height)
        $memory = [System.IO.MemoryStream]::new()
        try {
            $bitmap.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
            return ,$memory.ToArray()
        } finally {
            $memory.Dispose()
        }
    } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
    }
}

$image = [System.Drawing.Image]::FromFile((Resolve-Path -LiteralPath $Source).Path)
try {
    $sizes = @(16, 24, 32, 48, 64, 128, 256, 512, 1024)
    $frames = @{}
    foreach ($size in $sizes) {
        $frames[$size] = ConvertTo-BrandingPng -Image $image -Size $size
    }

    [System.IO.File]::WriteAllBytes(
        (Join-Path $PSScriptRoot 'appicon.png'),
        $frames[1024]
    )
    [System.IO.File]::WriteAllBytes(
        (Join-Path $PSScriptRoot '../frontend/public/branding/schema-map.png'),
        $frames[256]
    )
    [System.IO.File]::WriteAllBytes(
        (Join-Path $PSScriptRoot '../frontend/public/branding/schema-map-32.png'),
        $frames[32]
    )
    [System.IO.File]::WriteAllBytes((Join-Path $PSScriptRoot '../src-tauri/icons/32x32.png'), $frames[32])
    [System.IO.File]::WriteAllBytes((Join-Path $PSScriptRoot '../src-tauri/icons/128x128.png'), $frames[128])
    [System.IO.File]::WriteAllBytes((Join-Path $PSScriptRoot '../src-tauri/icons/128x128@2x.png'), $frames[256])

    $icnsFrames = [ordered]@{ icp4 = 16; icp5 = 32; icp6 = 64; ic07 = 128; ic08 = 256; ic09 = 512; ic10 = 1024 }
    $icnsLength = 8
    foreach ($size in $icnsFrames.Values) { $icnsLength += 8 + $frames[$size].Length }
    $icns = [System.IO.BinaryWriter]::new([System.IO.File]::Create((Join-Path $PSScriptRoot '../src-tauri/icons/icon.icns')))
    try {
        $icns.Write([Text.Encoding]::ASCII.GetBytes('icns'))
        $icns.Write([Net.IPAddress]::HostToNetworkOrder([int]$icnsLength))
        foreach ($frame in $icnsFrames.GetEnumerator()) {
            $png = $frames[$frame.Value]
            $icns.Write([Text.Encoding]::ASCII.GetBytes($frame.Key))
            $icns.Write([Net.IPAddress]::HostToNetworkOrder([int](8 + $png.Length)))
            $icns.Write([byte[]]$png)
        }
    } finally {
        $icns.Dispose()
    }

    $sizes = @(16, 24, 32, 48, 64, 128, 256)
    $stream = [System.IO.MemoryStream]::new()
    $writer = [System.IO.BinaryWriter]::new($stream)
    try {
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]$sizes.Count)
        $offset = 6 + 16 * $sizes.Count
        foreach ($size in $sizes) {
            $dimension = if ($size -eq 256) { 0 } else { $size }
            $writer.Write([byte]$dimension)
            $writer.Write([byte]$dimension)
            $writer.Write([byte]0)
            $writer.Write([byte]0)
            $writer.Write([uint16]1)
            $writer.Write([uint16]32)
            $writer.Write([uint32]$frames[$size].Length)
            $writer.Write([uint32]$offset)
            $offset += $frames[$size].Length
        }
        foreach ($size in $sizes) {
            $writer.Write([byte[]]$frames[$size])
        }
        $writer.Flush()
        [System.IO.File]::WriteAllBytes(
            (Join-Path $PSScriptRoot 'windows/icon.ico'), $stream.ToArray()
        )
    } finally {
        $writer.Dispose()
        $stream.Dispose()
    }
} finally {
    $image.Dispose()
}

Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'appicon.png') -Destination (Join-Path $PSScriptRoot '../src-tauri/icons/icon.png') -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'windows/icon.ico') -Destination (Join-Path $PSScriptRoot '../src-tauri/icons/icon.ico') -Force
[System.IO.File]::WriteAllBytes((Join-Path $PSScriptRoot 'branding/schema-tray.png'), $frames[64])
[System.IO.File]::WriteAllBytes((Join-Path $PSScriptRoot '../src-tauri/icons/tray.png'), $frames[64])
Write-Output 'Updated launcher, website, executable and tray icons from the same map.'
