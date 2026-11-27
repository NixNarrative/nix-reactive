# Changelog

## 0.1.0 (2026-11-26): first build (Phase 1)

**Status: built, not table-tested.** Checked against the Foundry v13 (build 348) client source; v14 not yet
checked against its source.

- Reactive Portrait section in Token Config (Appearance tab): Enable, Linked user (automatic or any user,
  including the GM), Talking image (blank = `<image>-talking.<ext>` if it exists).
- Portrait effects for every client, client-side only (no document updates): dim / light-up fade, talking-image
  swap (preloaded), bounce (off / once / loop, strength, speed). Re-applied every frame just before render, so
  Foundry's token refreshes, scene changes and canvas redraws can't leave a token stuck.
- Speaking sources (GM world setting): **Mic only (talk on Discord)**, **Foundry voice chat**, **Off**.
  - Mic only: each browser measures its own mic level (AudioWorklet, keeps working in background tabs), with
    threshold, 60 ms attack and an adjustable hang time (default 320 ms), and shares start/stop over the module
    socket. Works with Foundry A/V disabled.
  - Foundry voice chat: wraps `CameraViews#setUserIsSpeaking` (libWrapper if present), which Foundry already calls
    on every client for every user. Needs Voice Activity or Push to Talk mode.
- Speaking manager ready for a GM-only relay (Phase 2 Discord StreamKit): reports for other users are only sent by,
  and only accepted from, a GM.
- Client settings: Mic setup & test window (device, sensitivity, hang time, live meter, speaking light),
  sensitivity, hang time, mute, "disable reactive portraits for me", debug logging. Keybinding: toggle mic mute.
- Testing API: `game.modules.get("nix-reactive").api.setSpeaking(user, bool)` (broadcast when called by the GM),
  `simulate(user, ms)`, `speaking()`.

**To do in the world:** install from the manifest URL, enable Nix Reactive (and libWrapper, recommended), reload
every client. GM: choose the Speaking source in Configure Settings, then enable Reactive Portrait on each
wanted-poster token in Token Config. Players (Mic only): allow mic access and run "Mic setup & test" once.
