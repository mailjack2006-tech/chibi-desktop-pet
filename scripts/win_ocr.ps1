param(
  [Parameter(Mandatory=$true)][string]$ImagePath
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

try {
  if (-not (Test-Path -LiteralPath $ImagePath)) {
    Write-Output '{"ok":false,"error":"image_not_found"}'
    exit 0
  }

  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  [void][Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
  [void][Windows.Storage.FileAccessMode, Windows.Storage, ContentType=WindowsRuntime]
  [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  [void][Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
  [void][Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime]
  [void][Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]

  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

  function Await-WinRT($op, $resultType) {
    $m = $asTaskGeneric.MakeGenericMethod($resultType)
    $t = $m.Invoke($null, @($op))
    $t.Wait()
    return $t.Result
  }

  $file = Await-WinRT ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImagePath)) ([Windows.Storage.StorageFile])
  $stream = Await-WinRT ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  } finally {
    $stream.Dispose()
  }

  $avail = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages)
  if ($avail.Count -eq 0) {
    Write-Output '{"ok":false,"error":"no_ocr_language_pack"}'
    exit 0
  }

  function Run-OcrEngine($eng, $bmp) {
    if ($null -eq $eng) { return '' }
    $res = Await-WinRT ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    if ($null -eq $res) { return '' }
    $lines = @()
    foreach ($ln in $res.Lines) {
      $t = ($ln.Text -replace '\s+', ' ').Trim()
      if ($t) { $lines += $t }
    }
    return ($lines -join "`n").Trim()
  }

  # Primary pass: user profile language (e.g. zh-Hant / zh-Hans / ja / en)
  $primaryEng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $primaryEng) {
    $primaryEng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($avail[0])
  }
  $bestText = Run-OcrEngine $primaryEng $bitmap
  $bestLang = if ($primaryEng -and $primaryEng.RecognizerLanguage) { $primaryEng.RecognizerLanguage.LanguageTag } else { '' }

  # Secondary smart pass: if an English pack is installed and differs from primary, compare for Latin/code clarity
  $enLang = $avail | Where-Object { $_.LanguageTag -like 'en-*' } | Select-Object -First 1
  if ($enLang -and $bestLang -notlike 'en-*') {
    $cjkCount = ([regex]::Matches($bestText, '[\u4e00-\u9fff\u3040-\u30ff]')).Count
    if ($cjkCount -lt 3) {
      $enEng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($enLang)
      $enText = Run-OcrEngine $enEng $bitmap
      if ($enText.Length -ge [Math]::Max(2, [int]($bestText.Length * 0.75))) {
        $bestText = $enText
        $bestLang = $enLang.LanguageTag
      }
    }
  }

  # Also check Japanese pack if installed and primary yielded little/no CJK
  $jaLang = $avail | Where-Object { $_.LanguageTag -like 'ja*' } | Select-Object -First 1
  if ($jaLang -and $bestLang -notlike 'ja*') {
    $jaEng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($jaLang)
    $jaText = Run-OcrEngine $jaEng $bitmap
    $jaKana = ([regex]::Matches($jaText, '[\u3040-\u30ff]')).Count
    if ($jaKana -ge 2) {
      $bestText = $jaText
      $bestLang = $jaLang.LanguageTag
    }
  }

  if ($bitmap) { $bitmap.Dispose() }
  $out = @{ ok = $true; text = $bestText; lang = $bestLang } | ConvertTo-Json -Compress
  Write-Output $out
} catch {
  $errOut = @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
  Write-Output $errOut
}
