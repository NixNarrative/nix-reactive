# Nix Reactive: next update list

## Release rules
- Every release gets a new version number (Foundry won't offer the same number twice).
- Bump `version` and `download` (`https://github.com/NixNarrative/nix-reactive/releases/download/v<version>/module.zip`)
  in `module.json`.
- `releases/nix-reactive/v<version>/` (project folder; `releases/v*` belongs to Nix Fix): `module.json` + `module.zip`
  (contents of `nix-reactive/` at the zip root, forward-slash entry names, no `.git`).
- CHANGELOG entry ending with "**To do in the world:**".
- Commit, GitHub repo, release and upload only when Nix says so.
- Mark everything "built, not table-tested" until Nix confirms at the table.

## Open
- Table test 0.1.0 in the v13 world (README checklist).
- v14: get read access to a v14 install (`resources/app`) and check the points in README "v14 checks";
  then table test in the v14 world.
- Phase 2: "Discord (StreamKit relay)" source via a Chrome extension: GM client receives events and relays
  (manager + protocol already support GM-only relay; add a `SpeakingSource` subclass with `broadcast = true`).

## Built for 0.1.0
- Phase 1: Reactive Portrait token config, dim / swap / bounce visuals, Mic only + Foundry voice chat sources,
  mic setup window, testing API, unit tests.
