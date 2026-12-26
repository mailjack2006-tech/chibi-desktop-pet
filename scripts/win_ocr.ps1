param(
  [Parameter(Mandatory=$true)][string]$ImagePath,
  [Parameter(Mandatory=$false)][string]$AppLocale = ''
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

try {
  if ([string]::IsNullOrWhiteSpace($ImagePath) -or -not (Test-Path -LiteralPath $ImagePath -PathType Leaf)) {
    Write-Output '{"ok":false,"error":"image_not_found"}'
    exit 0
  }

  $resolvedPath = @(Resolve-Path -LiteralPath $ImagePath)[0].ProviderPath
  $effectiveAppLocale = if (-not [string]::IsNullOrWhiteSpace($AppLocale)) {
    $AppLocale.Trim()
  } elseif (-not [string]::IsNullOrWhiteSpace($env:CHIBI_APP_LOCALE)) {
    $env:CHIBI_APP_LOCALE.Trim()
  } else {
    ''
  }

  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  [void][Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
  [void][Windows.Storage.FileAccessMode, Windows.Storage, ContentType=WindowsRuntime]
  [void][Windows.Storage.Streams.Buffer, Windows.Storage.Streams, ContentType=WindowsRuntime]
  [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  [void][Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  [void][Windows.Graphics.Imaging.BitmapTransform, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  [void][Windows.Graphics.Imaging.BitmapPixelFormat, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  [void][Windows.Graphics.Imaging.BitmapAlphaMode, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  [void][Windows.Graphics.Imaging.BitmapInterpolationMode, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  [void][Windows.Graphics.Imaging.ExifOrientationMode, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  [void][Windows.Graphics.Imaging.ColorManagementMode, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
  [void][Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime]
  [void][Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]

  $avail = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages)
  if ($avail.Count -eq 0) {
    Write-Output '{"ok":false,"error":"no_ocr_language_pack"}'
    exit 0
  }

  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

  function Await-WinRT($op, $resultType) {
    $m = $asTaskGeneric.MakeGenericMethod($resultType)
    $t = $m.Invoke($null, @($op))
    $t.Wait()
    return $t.Result
  }

  function Pad-SoftwareBitmap($bmp, [int]$pad) {
    if ($null -eq $bmp -or $pad -le 0) { return $bmp }
    $bw = [int]$bmp.PixelWidth
    $bh = [int]$bmp.PixelHeight
    if ($bw -le 0 -or $bh -le 0) { return $bmp }
    $srcStride = $bw * 4
    $srcBuf = New-Object Windows.Storage.Streams.Buffer ([uint32]($srcStride * $bh))
    $bmp.CopyToBuffer($srcBuf)
    $srcBytes = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::ToArray($srcBuf)

    $b0 = $srcBytes[0]; $g0 = $srcBytes[1]; $r0 = $srcBytes[2]; $a0 = $srcBytes[3]
    if ($a0 -lt 16) { $b0 = 255; $g0 = 255; $r0 = 255; $a0 = 255 }

    $outW = $bw + ($pad * 2)
    $outH = $bh + ($pad * 2)
    $dstStride = $outW * 4
    $dstBytes = New-Object byte[] ($dstStride * $outH)

    $fillRow = New-Object byte[] $dstStride
    $fillRow[0] = $b0; $fillRow[1] = $g0; $fillRow[2] = $r0; $fillRow[3] = $a0
    $copied = 4
    while ($copied -lt $dstStride) {
      $chunk = [Math]::Min($copied, $dstStride - $copied)
      [System.Buffer]::BlockCopy($fillRow, 0, $fillRow, $copied, $chunk)
      $copied += $chunk
    }
    for ($y = 0; $y -lt $outH; $y++) {
      [System.Buffer]::BlockCopy($fillRow, 0, $dstBytes, $y * $dstStride, $dstStride)
    }
    $padBytes = $pad * 4
    for ($y = 0; $y -lt $bh; $y++) {
      [System.Buffer]::BlockCopy($srcBytes, $y * $srcStride, $dstBytes, (($y + $pad) * $dstStride) + $padBytes, $srcStride)
    }
    $ibuf = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($dstBytes)
    return [Windows.Graphics.Imaging.SoftwareBitmap]::CreateCopyFromBuffer(
      $ibuf,
      [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
      $outW,
      $outH,
      [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied
    )
  }

  function Decode-OcrBitmap($path, [int]$limitDim, [double]$forceUpScale, [int]$padPx) {
    $f = Await-WinRT ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])
    $st = Await-WinRT ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $rawBmp = $null
    try {
      $dec = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($st)) ([Windows.Graphics.Imaging.BitmapDecoder])
      $pw = [int]$dec.PixelWidth
      $ph = [int]$dec.PixelHeight
      $tr = New-Object Windows.Graphics.Imaging.BitmapTransform
      $appliedPad = 0
      $wasUpscaled = $false

      if ($pw -gt $limitDim -or $ph -gt $limitDim) {
        $scale = [Math]::Min($limitDim / [double]$pw, $limitDim / [double]$ph)
        $tr.ScaledWidth = [uint32][Math]::Max(1, [Math]::Floor($pw * $scale))
        $tr.ScaledHeight = [uint32][Math]::Max(1, [Math]::Floor($ph * $scale))
        $tr.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
      } elseif ($forceUpScale -gt 1.0) {
        $maxSafe = [Math]::Max(1, $limitDim - ($padPx * 2))
        $scale = [Math]::Min($forceUpScale, [Math]::Min($maxSafe / [double][Math]::Max(1, $pw), $maxSafe / [double][Math]::Max(1, $ph)))
        if ($scale -gt 1.05) {
          $tr.ScaledWidth = [uint32][Math]::Max(1, [Math]::Round($pw * $scale))
          $tr.ScaledHeight = [uint32][Math]::Max(1, [Math]::Round($ph * $scale))
          $tr.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Linear
          $appliedPad = $padPx
          $wasUpscaled = $true
        }
      } elseif ($ph -lt 80 -or $pw -lt 260) {
        # Small/single-line crops fall below WinRT OcrEngine's line-height threshold unless upscaled & padded
        $targetScale = if ($ph -lt 28 -or $pw -lt 80) { 3.0 } else { 2.0 }
        $pad = 20
        $maxSafe = [Math]::Max(1, $limitDim - ($pad * 2))
        $scale = [Math]::Min($targetScale, [Math]::Min($maxSafe / [double][Math]::Max(1, $pw), $maxSafe / [double][Math]::Max(1, $ph)))
        if ($scale -gt 1.05) {
          $tr.ScaledWidth = [uint32][Math]::Max(1, [Math]::Round($pw * $scale))
          $tr.ScaledHeight = [uint32][Math]::Max(1, [Math]::Round($ph * $scale))
          $tr.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Linear
          $appliedPad = $pad
          $wasUpscaled = $true
        }
      }

      $rawBmp = Await-WinRT (
        $dec.GetSoftwareBitmapAsync(
          [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
          [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied,
          $tr,
          [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,
          [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage
        )
      ) ([Windows.Graphics.Imaging.SoftwareBitmap])

      $finalBmp = $rawBmp
      if ($appliedPad -gt 0) {
        $finalBmp = Pad-SoftwareBitmap $rawBmp $appliedPad
        if ($null -ne $finalBmp -and -not [object]::ReferenceEquals($finalBmp, $rawBmp)) {
          try { $rawBmp.Dispose() } catch {}
        }
      }
      return [PSCustomObject]@{
        Bitmap      = $finalBmp
        Width       = $pw
        Height      = $ph
        WasUpscaled = $wasUpscaled
      }
    } finally {
      if ($null -ne $st) {
        try { $st.Dispose() } catch {}
      }
    }
  }

  $maxDim = [int][Windows.Media.Ocr.OcrEngine]::MaxImageDimension
  if ($maxDim -le 0) { $maxDim = 2600 }

  $decoded = Decode-OcrBitmap $resolvedPath $maxDim 0.0 0
  $bitmap = $decoded.Bitmap

  $cjkCharClass = '[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]'
  $cjkGapRegex = "(?<=$cjkCharClass)\s+(?=$cjkCharClass)"

  function Run-OcrEngine($eng, $bmp) {
    if ($null -eq $eng -or $null -eq $bmp) { return '' }
    $res = Await-WinRT ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    if ($null -eq $res) { return '' }
    $lines = @()
    foreach ($ln in $res.Lines) {
      $t = ($ln.Text -replace '\s+', ' ').Trim()
      if ($t) {
        $t = [regex]::Replace($t, $cjkGapRegex, '')
        if ($t) { $lines += $t }
      }
    }
    return ($lines -join "`n").Trim()
  }

  function Get-OcrStats($text) {
    $raw = if ($null -eq $text) { '' } else { [string]$text }
    $clean = ($raw -replace '\s+', '')
    $len = $clean.Length
    if ($len -eq 0) {
      return [PSCustomObject]@{
        Len            = 0
        Hanzi          = 0
        Hira           = 0
        Kata           = 0
        ConfKata       = 0
        StrongKana     = 0
        Kana           = 0
        Cjk            = 0
        Latin          = 0
        Digits         = 0
        Alnum          = 0
        Meaningful     = 0
        WordLetters    = 0
        Word2Letters   = 0
        DiacriticLatin = 0
        WeirdCase      = 0
      }
    }
    $hanzi = ([regex]::Matches($clean, '[\u4e00-\u9fff]')).Count
    # Exclude prolonged sound mark (\u30fc) & middle dot (\u30fb) to prevent dash/punctuation false positives
    $hira = ([regex]::Matches($clean, '[\u3041-\u3096]')).Count
    $kata = ([regex]::Matches($clean, '[\u30a1-\u30fa]')).Count
    # Katakana lookalikes easily confused with Hanzi strokes (U+30A8,30AB,30BF,30C8,30CB,30CE,30CF,30D2,30D8,30E1,30ED)
    $confKata = ([regex]::Matches($clean, '[\u30a8\u30ab\u30bf\u30c8\u30cb\u30ce\u30cf\u30d2\u30d8\u30e1\u30ed]')).Count
    $strongKana = $hira + ($kata - $confKata)
    $kana = $hira + $kata
    $cjk = $hanzi + $kana
    $latin = ([regex]::Matches($clean, '[A-Za-z]')).Count
    $digits = ([regex]::Matches($clean, '[0-9]')).Count
    $alnum = $latin + $digits
    $meaningful = $cjk + $alnum
    $wordLetters = 0
    foreach ($wm in [regex]::Matches($raw, '\b[A-Za-z]{3,}\b')) {
      $wordLetters += $wm.Length
    }
    $word2Letters = 0
    foreach ($wm2 in [regex]::Matches($raw, '\b[A-Za-z]{2,}\b')) {
      $word2Letters += $wm2.Length
    }
    $diacriticLatin = ([regex]::Matches($clean, '[\u00c0-\u024f]')).Count
    $weirdCase = ([regex]::Matches($raw, '\b[a-z][A-Z]\b')).Count
    return [PSCustomObject]@{
      Len            = $len
      Hanzi          = $hanzi
      Hira           = $hira
      Kata           = $kata
      ConfKata       = $confKata
      StrongKana     = $strongKana
      Kana           = $kana
      Cjk            = $cjk
      Latin          = $latin
      Digits         = $digits
      Alnum          = $alnum
      Meaningful     = $meaningful
      WordLetters    = $wordLetters
      Word2Letters   = $word2Letters
      DiacriticLatin = $diacriticLatin
      WeirdCase      = $weirdCase
    }
  }

  function Pick-PreferredZhLang($availLangs, $appLoc) {
    $zhList = @($availLangs | Where-Object { $_.LanguageTag -match '^zh(?:-|$)' })
    if ($zhList.Count -eq 0) { return $null }
    $loc = [string]$appLoc
    if ($loc -match '^zh-(?:cn|sg|hans)(?:-|$)') {
      $hit = $zhList | Where-Object { $_.LanguageTag -match '^zh-(?:hans|cn|sg)(?:-|$)' } | Select-Object -First 1
      if ($hit) { return $hit }
    } elseif ($loc -match '^zh-(?:hk|tw|mo|hant)(?:-|$)') {
      $hit = $zhList | Where-Object { $_.LanguageTag -match '^zh-(?:hant|tw|hk|mo)(?:-|$)' } | Select-Object -First 1
      if ($hit) { return $hit }
    }
    return $zhList[0]
  }

  function Invoke-OcrPipeline($bmp) {
    # Primary pass: user profile language (e.g. zh-Hant / zh-Hans / ja / en)
    $primaryEng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if ($null -eq $primaryEng) {
      $primaryEng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($avail[0])
    }
    $primaryText = Run-OcrEngine $primaryEng $bmp
    $primaryLang = if ($primaryEng -and $primaryEng.RecognizerLanguage) { [string]$primaryEng.RecognizerLanguage.LanguageTag } else { '' }
    $bestText = $primaryText
    $bestLang = $primaryLang
    $bestStats = Get-OcrStats $bestText

    $triedEn = ($primaryLang -match '^en(?:-|$)')
    $triedZh = ($primaryLang -match '^zh(?:-|$)')
    $triedJa = ($primaryLang -match '^ja(?:-|$)')

    $enLang = $avail | Where-Object { $_.LanguageTag -eq 'en-US' } | Select-Object -First 1
    if ($null -eq $enLang) {
      $enLang = $avail | Where-Object { $_.LanguageTag -match '^en(?:-|$)' } | Select-Object -First 1
    }
    $zhLang = Pick-PreferredZhLang $avail $effectiveAppLocale
    $jaLang = $avail | Where-Object { $_.LanguageTag -match '^ja(?:-|$)' } | Select-Object -First 1

    # Secondary English pass:
    # (A) Zero CJK detected (protects 1-2 char Chinese from ever running English), OR
    # (B) Overwhelmingly English UI where 1-2 icons were misread as stray CJK noise
    $bestLatinRatio0 = if ($bestStats.Len -gt 0) { $bestStats.Latin / [double]$bestStats.Len } else { 0.0 }
    $isEnDominantWithIconCjk = ($bestStats.Cjk -ge 1) -and ($bestStats.Cjk -le 2) -and ($bestStats.WordLetters -ge 10) -and ($bestLatinRatio0 -ge 0.65)
    if ($enLang -and (-not $triedEn) -and ($bestLang -notmatch '^en(?:-|$)') -and (($bestStats.Cjk -eq 0) -or $isEnDominantWithIconCjk)) {
      $triedEn = $true
      $enEng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($enLang)
      $enText = Run-OcrEngine $enEng $bmp
      $enStats = Get-OcrStats $enText
      if ($enStats.Len -gt 0) {
        $enLatinRatio = $enStats.Latin / [double]$enStats.Len
        $enAlnumRatio = $enStats.Alnum / [double]$enStats.Len
        $useEn = $false
        if ($bestStats.Len -eq 0) {
          $useEn = ($enStats.Latin -ge 2 -and $enLatinRatio -ge 0.45) -or ($enStats.Word2Letters -ge 2 -and $enAlnumRatio -ge 0.50)
        } elseif ($bestStats.Cjk -eq 0) {
          $minLen = [Math]::Max(2, [int]($bestStats.Len * 0.75))
          $useEn = ($enStats.Latin -ge 2) `
            -and ($enLatinRatio -ge 0.45) `
            -and ($enStats.Len -ge $minLen) `
            -and (($enStats.Latin -ge $bestStats.Latin) -or ($enStats.WordLetters -gt $bestStats.WordLetters))
        } else {
          # Only replace English-dominant text with 1-2 CJK when English pass objectively improves English accuracy
          $useEn = ($enStats.Latin -ge $bestStats.Latin) `
            -and ($enStats.WordLetters -ge $bestStats.WordLetters) `
            -and ($enLatinRatio -ge 0.65) `
            -and (
              ($enStats.WordLetters -gt $bestStats.WordLetters) `
              -or ($enStats.Latin -gt $bestStats.Latin) `
              -or ($bestStats.DiacriticLatin -gt $enStats.DiacriticLatin) `
              -or ($bestStats.WeirdCase -gt $enStats.WeirdCase)
            )
        }
        if ($useEn) {
          $bestText = $enText
          $bestLang = $enLang.LanguageTag
          $bestStats = $enStats
        }
      }
    }

    # Chinese fallback pass: cover English (or non-CJK) Windows when a zh-* OCR pack is installed
    $appPrefersZh = ($effectiveAppLocale -match '^zh(?:-|$)')
    $shouldTryZh = ($null -ne $zhLang) -and (-not $triedZh) -and (
      ($bestLang -match '^en(?:-|$)') -or ($bestStats.Len -eq 0) -or ($appPrefersZh -and ($bestLang -notmatch '^(?:zh|ja)(?:-|$)'))
    )
    if ($shouldTryZh) {
      $triedZh = $true
      $zhEng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($zhLang)
      $zhText = Run-OcrEngine $zhEng $bmp
      $zhStats = Get-OcrStats $zhText
      if ($zhStats.Len -gt 0 -and $zhStats.Hanzi -ge 1) {
        $zhHanziRatio = $zhStats.Hanzi / [double]$zhStats.Len
        $bestLatinRatio = if ($bestStats.Len -gt 0) { $bestStats.Latin / [double]$bestStats.Len } else { 0.0 }
        $isStrongEnglish = ($bestStats.WordLetters -ge 6) -and ($bestLatinRatio -ge 0.55)

        $useZh = $false
        if ($bestStats.Len -eq 0) {
          $useZh = ($zhStats.Hanzi -ge 2) -or ($zhHanziRatio -ge 0.40)
        } elseif (-not $isStrongEnglish) {
          if ($bestStats.Word2Letters -eq 0) {
            $useZh = ($zhStats.Hanzi -ge 2) -or ($zhHanziRatio -ge 0.35)
          } else {
            $useZh = ($zhStats.Hanzi -ge 2 -and $zhHanziRatio -ge 0.25) `
              -or ($appPrefersZh -and $zhStats.Hanzi -ge 1 -and $zhHanziRatio -ge 0.35 -and $zhStats.Meaningful -gt $bestStats.Meaningful)
          }
        } else {
          $useZh = ($zhStats.Hanzi -ge 4 -and $zhHanziRatio -ge 0.15 -and $zhStats.Meaningful -ge [int]($bestStats.Meaningful * 0.90)) `
            -or ($zhStats.Hanzi -ge 2 -and $zhStats.Latin -ge [int]($bestStats.Latin * 0.75) -and $zhStats.Meaningful -ge ($bestStats.Meaningful + 2))
        }

        if ($useZh) {
          $bestText = $zhText
          $bestLang = $zhLang.LanguageTag
          $bestStats = $zhStats
        }
      }
    }

    # Auxiliary Japanese pass: score Kana evidence and total text quality without cutting off Kanji-rich Japanese sentences
    if ($jaLang -and (-not $triedJa) -and ($bestLang -notmatch '^ja(?:-|$)')) {
      $triedJa = $true
      $jaEng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($jaLang)
      $jaText = Run-OcrEngine $jaEng $bmp
      $jaStats = Get-OcrStats $jaText
      if ($jaStats.Len -gt 0) {
        $jaScript = $jaStats.Hanzi + $jaStats.Kana
        $jaKanaRatio = $jaStats.Kana / [double]$jaStats.Len
        $jaScriptRatio = $jaScript / [double]$jaStats.Len
        $bestLatinRatio = if ($bestStats.Len -gt 0) { $bestStats.Latin / [double]$bestStats.Len } else { 0.0 }

        $useJa = $false
        if ($bestStats.Len -eq 0) {
          $useJa = (($jaStats.Kana -ge 2) -or ($jaScript -ge 2)) -and ($jaScriptRatio -ge 0.50)
        } elseif ($bestStats.Hanzi -ge 1) {
          $jaNoise = $jaStats.Len - $jaStats.Meaningful
          $bestNoise = $bestStats.Len - $bestStats.Meaningful
          $jaNonConfKata = $jaStats.Kata - $jaStats.ConfKata
          $jaQuality = ($jaStats.Hira * 3.5) + ($jaNonConfKata * 2.4) + ($jaStats.ConfKata * 0.6) + ($jaStats.Hanzi * 1.0) + ($jaStats.Latin * 0.5) - ($jaNoise * 0.8)
          $bestQuality = ($bestStats.Hanzi * 1.35) + ($bestStats.Kana * 2.0) + ($bestStats.Latin * 0.5) - ($bestNoise * 0.8)

          $hasStrongKanaEvidence = if ($bestStats.Hanzi -ge 4) {
            (($jaStats.Hira -ge 3) -and ($jaKanaRatio -ge 0.14)) `
              -or (($jaStats.Hira -ge 2) -and ($jaKanaRatio -ge 0.25)) `
              -or (($jaStats.StrongKana -ge 4) -and ($jaKanaRatio -ge 0.22))
          } else {
            (($jaStats.Hira -ge 2) -and ($jaKanaRatio -ge 0.20)) `
              -or (($jaStats.StrongKana -ge 3) -and ($jaKanaRatio -ge 0.25))
          }

          $useJa = ($jaStats.StrongKana -ge 2) `
            -and ($jaScriptRatio -ge 0.50) `
            -and $hasStrongKanaEvidence `
            -and ($jaQuality -gt ($bestQuality + 1.0))
        } elseif ($bestStats.WordLetters -ge 6 -and $bestLatinRatio -ge 0.50) {
          $useJa = (($jaStats.Hira -ge 3) -or ($jaStats.StrongKana -ge 5 -and $jaKanaRatio -ge 0.35)) `
            -and ($jaKanaRatio -ge 0.25) `
            -and ($jaScriptRatio -ge 0.55) `
            -and ($jaScript -ge [Math]::Max(4, [int]($bestStats.Len * 0.35)))
        } else {
          $useJa = (($jaStats.Hira -ge 2) -or ($jaStats.StrongKana -ge 3) -or ($jaStats.Kana -ge 4)) `
            -and ($jaKanaRatio -ge 0.25) `
            -and ($jaScriptRatio -ge 0.50)
        }

        if ($useJa) {
          $bestText = $jaText
          $bestLang = $jaLang.LanguageTag
          $bestStats = $jaStats
        }
      }
    }

    return [PSCustomObject]@{ text = $bestText; lang = $bestLang }
  }

  $retryBitmap = $null
  try {
    $result = Invoke-OcrPipeline $bitmap
    if ([string]::IsNullOrWhiteSpace($result.text) -and (-not $decoded.WasUpscaled)) {
      if ((($decoded.Width * 2) + 40) -le $maxDim -and (($decoded.Height * 2) + 40) -le $maxDim) {
        $retryDecoded = Decode-OcrBitmap $resolvedPath $maxDim 2.0 20
        $retryBitmap = $retryDecoded.Bitmap
        if ($null -ne $retryBitmap) {
          $retryRes = Invoke-OcrPipeline $retryBitmap
          if (-not [string]::IsNullOrWhiteSpace($retryRes.text)) {
            $result = $retryRes
          }
        }
      }
    }

    $out = @{ ok = $true; text = $result.text; lang = $result.lang } | ConvertTo-Json -Compress
    Write-Output $out
  } finally {
    if ($null -ne $retryBitmap) {
      try { $retryBitmap.Dispose() } catch {}
    }
    if ($null -ne $bitmap) {
      try { $bitmap.Dispose() } catch {}
    }
  }
} catch {
  $msgs = @()
  $curEx = $_.Exception
  while ($null -ne $curEx) {
    if ($curEx -is [System.AggregateException]) {
      foreach ($inner in $curEx.Flatten().InnerExceptions) {
        if ($inner -and $inner.Message -and ($msgs -notcontains $inner.Message)) {
          $msgs += $inner.Message
        }
      }
      break
    }
    if ($curEx.Message -and ($msgs -notcontains $curEx.Message)) {
      $msgs += $curEx.Message
    }
    $curEx = $curEx.InnerException
  }
  $errMsg = if ($msgs.Count -gt 0) { ($msgs -join ' | ') } else { [string]$_.Exception }
  $errOut = @{ ok = $false; error = $errMsg } | ConvertTo-Json -Compress
  Write-Output $errOut
}
