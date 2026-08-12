# 生成插件图标（红底白 @），运行：pwsh -File scripts/generate-icons.ps1
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot '..\icons'
New-Item -ItemType Directory -Path $outDir -Force | Out-Null

function New-Icon {
  param([int]$Size, [string]$Path)

  $bmp = New-Object System.Drawing.Bitmap($Size, $Size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $g.Clear([System.Drawing.Color]::Transparent)

  # 红色圆角方块背景
  $rect = New-Object System.Drawing.Rectangle(0, 0, $Size, $Size)
  $brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 234, 67, 53))
  $radius = [Math]::Max(2, [Math]::Round($Size * 0.22))
  $gPath = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $radius * 2
  $gPath.AddArc(0, 0, $d, $d, 180, 90)
  $gPath.AddArc($Size - $d, 0, $d, $d, 270, 90)
  $gPath.AddArc($Size - $d, $Size - $d, $d, $d, 0, 90)
  $gPath.AddArc(0, $Size - $d, $d, $d, 90, 90)
  $gPath.CloseFigure()
  $g.FillPath($brush, $gPath)

  # 白色 @ 符号
  $fontSize = [Math]::Round($Size * 0.52)
  $font = New-Object System.Drawing.Font('Segoe UI', $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $sf = New-Object System.Drawing.StringFormat
  $sf.Alignment = [System.Drawing.StringAlignment]::Center
  $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
  $yOffset = [float](-$Size * 0.04)
  $textRect = [System.Drawing.RectangleF]::new(0.0, $yOffset, [float]$Size, [float]$Size)
  $g.DrawString('@', $font, $white, $textRect, $sf)

  $g.Dispose()
  $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  Write-Host "生成 $Path"
}

foreach ($size in 16, 32, 48, 128) {
  New-Icon -Size $size -Path (Join-Path $outDir "icon$size.png")
}
