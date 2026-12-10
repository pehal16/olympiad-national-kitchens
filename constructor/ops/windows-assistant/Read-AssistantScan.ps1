param(
    [Parameter(Mandatory)][string]$File,
    [Parameter(Mandatory)][string]$Pages
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
[void][Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime]
[void][Windows.Data.Pdf.PdfPageRenderOptions,Windows.Data.Pdf,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapTransform,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
[void][Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime]

$asyncMethods = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object Name -eq 'AsTask'
$operationMethod = $asyncMethods | Where-Object {
    $_.IsGenericMethod -and $_.GetParameters().Length -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
$actionMethod = $asyncMethods | Where-Object {
    !$_.IsGenericMethod -and $_.GetParameters().Length -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
} | Select-Object -First 1

function Wait-Operation($Operation, [type]$ResultType) {
    $task = $operationMethod.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
    $task.GetAwaiter().GetResult()
}

$language = [Windows.Globalization.Language]::new('ru')
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
if (!$engine) { throw 'Russian Windows OCR is unavailable' }

function Read-Image($Stream) {
    $decoder = Wait-Operation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($Stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $transform = [Windows.Graphics.Imaging.BitmapTransform]::new()
    $scale = [Math]::Min(1.0, 3200.0 / [Math]::Max($decoder.PixelWidth, $decoder.PixelHeight))
    $transform.ScaledWidth = [uint32][Math]::Max(1, $decoder.PixelWidth * $scale)
    $transform.ScaledHeight = [uint32][Math]::Max(1, $decoder.PixelHeight * $scale)
    $operation = $decoder.GetSoftwareBitmapAsync(
        [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
        [Windows.Graphics.Imaging.BitmapAlphaMode]::Ignore,
        $transform,
        [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,
        [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage
    )
    $bitmap = Wait-Operation $operation ([Windows.Graphics.Imaging.SoftwareBitmap])
    try {
        $result = Wait-Operation ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        ($result.Lines | ForEach-Object Text) -join "`n"
    } finally { $bitmap.Dispose() }
}

$source = Wait-Operation ([Windows.Storage.StorageFile]::GetFileFromPathAsync($File)) ([Windows.Storage.StorageFile])
$indices = @($Pages.Split(',') | ForEach-Object { [int]$_ })
if ($indices.Count -gt 16) { throw 'Too many scan pages' }
$response = @(
    if ($indices.Count -eq 1 -and $indices[0] -eq 0) {
        $stream = Wait-Operation ($source.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        try { @{ page = 0; text = (Read-Image $stream) } } finally { $stream.Dispose() }
    } else {
        $pdf = Wait-Operation ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($source)) ([Windows.Data.Pdf.PdfDocument])
        foreach ($index in $indices) {
            if ($index -lt 1 -or $index -gt $pdf.PageCount) { throw 'Invalid PDF page' }
            $page = $pdf.GetPage([uint32]($index - 1))
            $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
            try {
                $options = [Windows.Data.Pdf.PdfPageRenderOptions]::new()
                $options.DestinationWidth = [uint32](2300.0 * $page.Size.Width / [Math]::Max($page.Size.Width, $page.Size.Height))
                $task = $actionMethod.Invoke($null, @($page.RenderToStreamAsync($stream, $options)))
                $task.GetAwaiter().GetResult()
                $stream.Seek(0)
                @{ page = $index; text = (Read-Image $stream) }
            } finally { $stream.Dispose(); $page.Dispose() }
        }
    }
)
ConvertTo-Json -InputObject $response -Compress
