# Run from the constructor checkout with dependencies installed, using Node 24.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$Cache,
    [string]$Node = "node.exe",
    [string]$Destination = (Join-Path $env:LOCALAPPDATA "GKTSOllamaAssistant\college"),
    [switch]$PublishOnly
)
$ErrorActionPreference = "Stop"
$Cache = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Cache)
$Destination = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
if ($Cache.TrimEnd('\') -eq $Destination.TrimEnd('\')) { throw "Cache must be separate from the active index" }
$source = Join-Path $Cache "library.sqlite"
$active = Join-Path $Destination "library.sqlite"
$next = Join-Path $Destination ("candidate-" + [guid]::NewGuid() + ".sqlite")
Push-Location (Split-Path $PSScriptRoot)
try {
    if (-not $PublishOnly) {
        foreach ($stage in @("catalog", "files", "ocr", "build")) {
            & $Node "scripts/college-$stage.mjs" $Cache
            if ($LASTEXITCODE -ne 0) { throw "Failed at $stage" }
        }
    }
    $coverage = Get-Content -LiteralPath (Join-Path $Cache "coverage.json") -Raw | ConvertFrom-Json
    if ($coverage.indexed -lt 220 -or $coverage.read -lt 35000 -or $coverage.indexed -lt (0.90 * $coverage.listed)) {
        throw "Incomplete library. Check source availability before publishing."
    }
    [void][IO.Directory]::CreateDirectory($Destination)
    if ((Test-Path -LiteralPath $active) -and (Get-FileHash -LiteralPath $source).Hash -eq (Get-FileHash -LiteralPath $active).Hash) {
        Write-Output "Current library is up to date."
        return
    }
    [IO.File]::Copy($source, $next)
    $verify = @'
import {DatabaseSync} from 'node:sqlite';
import {searchCollege} from './ops/windows-assistant/college-library.mjs';
const path = process.argv[1], db = new DatabaseSync(path, {readOnly:true});
if(db.prepare('PRAGMA quick_check').get().quick_check !== 'ok' ||
   db.prepare('SELECT count(*) AS n FROM passages').get().n !== Number(process.argv[2])) throw Error('Invalid library');
db.close();
const sample = searchCollege({query:'\u0440\u0435\u0436\u0438\u043c \u0437\u0430\u043d\u044f\u0442\u0438\u0439'}, path);
if(!sample?.sources[0]?.excerpts.length) throw Error('Missing expected reference');
'@
    & $Node --input-type=module -e $verify $next $coverage.passages
    if ($LASTEXITCODE -ne 0) { throw "Library verification failed" }
    if (Test-Path -LiteralPath $active) {
        [IO.File]::Replace($next, $active, (Join-Path $Destination "library.previous.sqlite"))
    } else {
        [IO.File]::Move($next, $active)
    }
    Write-Output "Installed $($coverage.indexed) searchable documents."
} finally {
    if (Test-Path -LiteralPath $next) { Remove-Item -LiteralPath $next }
    Pop-Location
}
