param([string]$PythonExecutable = 'python', [string]$OutputDirectory)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$destination = if ($OutputDirectory) { (Resolve-Path -LiteralPath $OutputDirectory).Path } else { Split-Path -Parent $project }
$scratch = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$stage = Join-Path $scratch ('forma-launcher-' + [Guid]::NewGuid().ToString('N'))
$site = Join-Path $stage 'site'
$windows = 'Forma 3D - Windows x64 - Graphite.exe'
$mac = 'Forma 3D - macOS (Apple Silicon + Intel).zip'
$csc = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
New-Item -ItemType Directory -Path $stage | Out-Null

Push-Location $project
try {
    node node_modules/vite/bin/vite.js build --base=./ --outDir $site
    if ($LASTEXITCODE -ne 0) { throw 'Editor build failed.' }

    $assets = Get-ChildItem -LiteralPath $site -File -Recurse | ForEach-Object {
        $key = 'site' + $_.FullName.Substring($site.Length).Replace('\', '/')
        "/resource:$($_.FullName),$key"
    }
    & $csc /nologo /target:exe /platform:x64 /optimize+ /codepage:65001 "/out:$(Join-Path $stage $windows)" $assets (Join-Path $PSScriptRoot 'Windows.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Windows launcher build failed.' }

    & $PythonExecutable (Join-Path $PSScriptRoot 'zip-macos.py') $stage $PSScriptRoot (Join-Path $stage $mac)
    if ($LASTEXITCODE -ne 0) { throw 'macOS archive creation failed.' }

    foreach ($name in @($windows, $mac)) {
        Copy-Item -LiteralPath (Join-Path $stage $name) -Destination (Join-Path $destination $name)
        Write-Output (Join-Path $destination $name)
    }
} finally {
    Pop-Location
    $resolved = (Resolve-Path -LiteralPath $stage).Path
    if ($resolved -eq $stage -and (Split-Path -Parent $resolved) -eq $scratch) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
