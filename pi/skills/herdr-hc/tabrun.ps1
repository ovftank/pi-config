# Runs inside the tab that tabrun.js opens: runs one line, reports how it ended
# (OSC 7501, which hc and Herdr read), then stays open as a shell.
param([string]$Name, [string]$Line64, [long]$NoteAfter)

function tabrunReport([string]$state, [string]$message) {
  $pairs = "state=${state}:app=$Name"
  if ($message) { $pairs += ':msg=' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($message)) }
  [Console]::Write("$([char]27)]7501;$pairs$([char]27)\")
}

$line = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Line64))
tabrunReport working
Write-Host "> $line" -ForegroundColor DarkGray

# A child pwsh, so a line that calls `exit` ends only itself. Its code is the last statement's, as in a shell.
$script = "$line`nif (-not `$?) { if (`$LASTEXITCODE) { exit `$LASTEXITCODE }; exit 1 }"
pwsh -NoLogo -NoProfile -EncodedCommand ([Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($script)))
$code = $LASTEXITCODE

$tail = @(hc read $env:HC_TERMINAL_ID 2>$null |
  ForEach-Object { $_.TrimEnd() } |
  Where-Object { $_ -and -not $_.StartsWith('[hc] ') -and $_ -ne "> $line" } |
  Select-Object -Last 8 |
  ForEach-Object { if ($_.Length -gt 160) { $_.Substring(0, 160) } else { $_ } })
Write-Host "[tabrun] exit $code"
tabrunReport ($code -eq 0 ? 'done' : 'error') "exit $code"

# tabrun.js has stopped waiting by then, so tell the parent how it ended.
if ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge $NoteAfter) {
  $parent = (hc get $env:HC_TERMINAL_ID --json 2>$null | ConvertFrom-Json).parent
  if ($parent) { hc send $parent "exit $code. Last lines:`n$($tail -join "`n")" *> $null }
}
