---
name: rex
description: Drive Rex terminals with the rex CLI. Use to delegate work to another coding agent, run interactive commands that need a TTY (login/publish/2FA, gh, scaffold wizards, TUIs), run slow or long-lived commands (servers, builds, installs) without blocking yourself, open a visible or Reqable-proxied tab in the user's window, or send multi-line text into a terminal.
---

# rex

`rex` manages sessions, tabs (windows) and panes (blocks) in the user's Rex
window. This page is all you need: do not run `rex skill show` or read the Rex
docs unless a command here fails (`rex <command> --help`). Examples are
PowerShell.

- `$env:REX_BLOCK` is your own pane. Leave out `-s` to work in your session and
  pass `-b "$REX_BLOCK"` to target your own pane. Never send input to your own
  pane; only touch panes you started (`rex ls` lists the user's too). Never stop
  or restart Rex processes.
- Rex names: a tab is a window (`rex window new NAME`), a pane is a block,
  `rex run` opens a new tab in your session. `--json` returns `.block_ids[0]`
  for the new pane and `.window_id` when a tab was created.
- The Rex server resolves a program against its own `PATH`, which goes stale
  when tools are installed after it started ("executable file not found in
  %PATH%"). Run commands through `$pwsh` below instead: its profile has the
  current `PATH`.
- `rex wait <block> --for 30s` returns the child's exit status. Status 3 means
  the target is gone, 1 that it closed early.

## Slow or long-lived commands

Your shell tool blocks you until a command ends. Run anything that is not
certainly done in a few seconds (builds, tests, installs, deploys) in a tab that
stays open after it ends, so the user can read it:

```powershell
$pwsh = (Get-Process -Id $PID).Path
$b = (rex run --label build --keep-open --focus=false --json -- $pwsh -NoLogo -Command 'npm run build' | ConvertFrom-Json).block_ids[0]
rex wait $b --for 60s
rex capture -b $b --trim --unwrap | Select-Object -Last 40
```

- Still running after 60 s: `rex block call -b $b process` reports `running`
  and `last_exit`. Do not start a second copy. Keep working, or wait again with
  `rex wait $b --for 5m`; end your turn and the user can tell you when it is
  done.
- Servers and watchers: open a shell tab, then start it there so Ctrl+C returns
  to a prompt:

  ```powershell
  $s = (rex window new dev -c C:\path\to\repo --focus=false --json | ConvertFrom-Json).block_ids[0]
  rex send --submit -b $s 'npm run dev'
  rex capture -b $s --trim | Select-Object -Last 20
  rex send-key -b $s ctrl+c
  ```

- Pass `-c DIR` for another folder. Inside `-Command`, quote shell syntax:
  `'$env:CI=1; npm test'`.
- Output: `rex capture -b $b --trim --unwrap` (whole scrollback; pipe to
  `Select-Object -Last N`). Stop it: `rex send-key -b $b ctrl+c`. Close a
  finished pane with `rex block close $b`, a tab with `rex window close ID`.
- Leave finished tabs for the user; check `rex ls` before reusing a label.

## Delegate to another coding agent

Write the brief to a file with the write tool, then:

```powershell
$pwsh = (Get-Process -Id $PID).Path
$w = (rex run --label worker -c C:\path\to\repo --json -- $pwsh -NoLogo -Command 'pi' | ConvertFrom-Json).block_ids[0]
Start-Sleep 3
rex capture -b $w --trim | Select-Object -Last 10
rex send --submit -b $w (Get-Content -Raw C:\path\to\brief.txt)
```

- Capture before sending: a send to an agent that has not booted can be
  dropped. When it works, it is quiet until the turn ends.
- Steer with another `rex send --submit -b $w '...'`; stop a turn with
  `rex send-key -b $w esc`. `rex capture -b $w --trim` shows its screen. For the
  exact last answer, read the last assistant message in its session file under
  `~/.pi/agent/sessions/<slug>/<id>.jsonl`.
- When its work is accepted: `rex block close $w`.

## Interactive commands: login, publish, 2FA, TUIs

Open a tab with a shell, type into it, and capture the text you need:

```powershell
$t = (rex window new npm-login -c C:\path\to\pkg --json | ConvertFrom-Json).block_ids[0]
rex send --submit -b $t 'npm publish'
rex capture -b $t --trim | Select-Object -Last 8
```

- `rex send --submit` pastes the text and presses Enter as one input; plain
  `rex send` types without Enter. `rex send-key -b $t enter esc ctrl+c up`
  presses keys. Read once after launching a TUI: a shell prompt means it did
  not start. `ctrl+c` often needs pressing twice to quit.
- `--focus false` prepares a tab without moving the user. `rex window new NAME`
  creates the tab; `rex window close ID` closes it.
- Browser or OTP step: give the user the URL and code, then stop. Do not poll.
  When they say done, verify it yourself (`npm view <pkg> version`,
  `gh repo view`).
- For a tab whose HTTP(S) traffic Reqable captures, open a shell tab and start
  the shell through it: `rex send --submit -b $t 'rq.cmd pwsh -NoLogo'`.
  `curl` needs `-k` there. Prefix one command with `rq.cmd` to capture just it.
- In Git Bash only (not PowerShell), MSYS rewrites arguments that look like
  paths (`/login` becomes `C:/Program Files/Git/login`): prefix the command
  with `MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'`.
