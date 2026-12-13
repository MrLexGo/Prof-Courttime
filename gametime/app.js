$code = Get-Clipboard -Raw

$old = @'
const games = await rpc(
      'get_viewer_team_games',
      { p_team_id: m.team_id }
    );
'@

$new = @'
const games = await rpc(
      'get_coach_team_games',
      {
        p_team_id: m.team_id,
        p_include_simulations: true
      }
    );
'@

$code = $code.Replace("`r`n", "`n")
$old = $old.Replace("`r`n", "`n")
$new = $new.Replace("`r`n", "`n")

if (-not $code.Contains($old)) {
    throw "Current app.js not recognized. No changes made."
}

$code = $code.Replace($old, $new)

$code = $code.Replace(
    "g.opponent + ' · ' + state",
    "(g.is_simulation ? '[PRACTICE] ' : '[OFFICIAL] ') + g.opponent + ' · ' + state"
)

$code = $code.Replace(
    "Phase 11D.2 · Live Game Day",
    "Phase 11D.5D · Practice Game Access"
)

Set-Clipboard -Value $code

Write-Host "Complete updated app.js copied to clipboard."
