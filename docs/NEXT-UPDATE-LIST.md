# Nix Reactive: next update list

## Release rules
- Every release gets a new version number (Foundry won't offer the same number twice).
- Bump `version` and `download` (`https://github.com/NixNarrative/nix-reactive/releases/download/v<version>/module.zip`)
  in `module.json`.
- `releases/nix-reactive/v<version>/` (project folder; `releases/v*` belongs to Nix Fix): `module.json` + `module.zip`
  (contents of `nix-reactive/` at the zip root, forward-slash entry names, no `.git`). From 0.2.0 also
  `nix-reactive-relay.zip` (the extension). Build with `Claude outputs/build-nix-reactive-release.ps1 -Version x.y.z`.
- CHANGELOG entry ending with "**To do in the world:**".
- Commit, GitHub repo, release and upload only when Nix says so.
- Mark everything "built, not table-tested" until Nix confirms at the table.

## Open
- Table test 0.2.0 in the v13 world (README checklist, incl. the Discord section).
- v14: recheck everything in README "v14 checks" (incl. Token Config preview, client-setting storage, socket
  `{recipients}`), then table test in the v14 world.
- Extension: confirm against the live StreamKit page that the WebSocket hook (not only the console fallback)
  delivers events (popup "Last event" + debug log).
- v14: get read access to a v14 install (`resources/app`) and check the points in README "v14 checks";
  then table test in the v14 world.

## Built for 0.2.0
- Phase 2: Discord (StreamKit relay) source, GM-only page bridge, election (lowest GM id) + heartbeat,
  Link Discord users menu, mic fallback when the relay drops, `api.relay()`.
- Chrome extension `nix-reactive-relay/` (MV3; release asset `nix-reactive-relay.zip`, not in module.zip).

## Built for 0.1.2
- Detector hysteresis (stop = start - 6 dB), stall guard (1 s without levels while speaking -> stop).
- Keepalive every 2 s while speaking; receivers time out remote speakers after 5 s (relayed users too).
- Worker-based timer so keepalive / timeouts / stall guard run in background tabs.
- Mic setup shows the real source's state + "click anywhere" hint when audio is suspended.
- Checked (v13): Token Config preview is a keepId clone (`isPreview`), separate mesh; drawToken / refreshToken /
  updateToken can't swap the tracked token for it. Client settings are localStorage (persist per browser).

## Built for 0.1.1
- Token Config preview no longer untracks the real portrait (froze after opening Token Config).
- Mic sensitivity / hang time only in Mic setup (Configure Settings' Save wrote old values back).
- README: open Token Config via right-click → gear.

## Built for 0.1.0
- Phase 1: Reactive Portrait token config, dim / swap / bounce visuals, Mic only + Foundry voice chat sources,
  mic setup window, testing API, unit tests.
