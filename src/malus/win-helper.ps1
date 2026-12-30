$ErrorActionPreference = 'Stop'
try {
  Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'win-helper.cs')))
  [PainHelper]::Run()
} catch {
  [Console]::Out.WriteLine('error ' + $_.Exception.Message)
  exit 1
}
