param([Parameter(Mandatory=$true)][string]$File,[ValidateSet("png","jpeg","webp","pdf")][string]$Format)
$ErrorActionPreference="Stop"
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime]
$null=[Windows.Data.Pdf.PdfPageRenderOptions,Windows.Data.Pdf,ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq "AsTask" -and $_.IsGenericMethodDefinition -and $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation' + [char]96 + '1' } | Select-Object -First 1
$asAction = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq "AsTask" -and -not $_.IsGenericMethod -and $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq "IAsyncAction" } | Select-Object -First 1
function Wait-Result($Operation,[type]$ResultType) {
  $task=$asTask.MakeGenericMethod($ResultType).Invoke($null,@($Operation))
  $null=$task.GetAwaiter().GetResult()
  return $task.Result
}
function Wait-Action($Operation) {
  $task=$asAction.Invoke($null,@($Operation)); $null=$task.GetAwaiter().GetResult()
}
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (!$engine) { throw "OCR language unavailable" }
function Read-Stream($Stream) {
  $decoder=Wait-Result ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($Stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  if($decoder.PixelWidth -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension -or $decoder.PixelHeight -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension){throw "Image too large for local OCR"}
  $bitmap=Wait-Result ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  try {
    $result=Wait-Result ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    return (($result.Lines | ForEach-Object {$_.Text}) -join [Environment]::NewLine)
  } finally {$bitmap.Dispose()}
}
$source=Wait-Result ([Windows.Storage.StorageFile]::GetFileFromPathAsync($File)) ([Windows.Storage.StorageFile])
$pages=@()
$total=1
if($Format -eq "pdf"){
  $doc=Wait-Result ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($source)) ([Windows.Data.Pdf.PdfDocument])
  $total=[int]$doc.PageCount
  for($i=0;$i -lt [Math]::Min($total,4);$i++){
    $page=$doc.GetPage($i)
    $stream=New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    try {
      $options=New-Object Windows.Data.Pdf.PdfPageRenderOptions
      $scale=[Math]::Min(2.5,3000/[Math]::Max($page.Size.Width,$page.Size.Height))
      $options.DestinationWidth=[uint32][Math]::Max(1,[Math]::Round($page.Size.Width*$scale))
      $options.DestinationHeight=[uint32][Math]::Max(1,[Math]::Round($page.Size.Height*$scale))
      Wait-Action ($page.RenderToStreamAsync($stream,$options))
      $stream.Seek(0)
      $pages+=Read-Stream $stream
    } finally { $stream.Dispose();$page.Dispose() }
  }
}else{
  $stream=Wait-Result ($source.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
  try {$pages+=Read-Stream $stream} finally {$stream.Dispose()}
}
[pscustomobject]@{text=($pages -join [Environment]::NewLine);pagesRead=$pages.Count;totalPages=$total;engine="windows_ocr_local"} | ConvertTo-Json -Compress
