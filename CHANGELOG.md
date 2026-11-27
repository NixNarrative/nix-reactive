# Changelog

## 0.2.0 (2026-11-27): Discord (StreamKit relay) source

**Status: built, not table-tested.** Checked against the Foundry v13 client source; v14 not yet checked. Includes
everything in 0.1.2.

- New speaking source **Discord (StreamKit relay)**: Discord's own speaking indicator drives the portraits. Only
  the relay host needs setup: a GM (or a dedicated **Discord Relay** Assistant GM user) in Chrome with the new
  **Nix Reactive Relay** extension and a StreamKit voice-widget tab. Everyone else, including the GM in the
  desktop app, just receives portrait state through Foundry.
  - Several GM clients with the extension: the one with the lowest user ID relays, the others stand by and take
    over within ~6 s if it leaves.
  - The relay host's "still talking" keepalives keep long speeches lit; clients drop a relayed speaker after 5 s
    without them.
  - Page messages from the extension are accepted only on GM clients, only from the page itself, with the fixed
    tag and well-formed data. Players' clients ignore them completely.
- New GM menu **Link Discord users**: a Discord user ID per Foundry user, with a "seen in the voice channel" list
  from the relay to pick from.
- New world setting **If the Discord relay drops, fall back to Mic only** (on): after 10 s without a live relay,
  everyone with a linked Discord ID (except relay hosts) listens to their own mic until the relay is back. GM
  clients get a notice each switch.
- API: `game.modules.get("nix-reactive").api.relay()` shows the relay host, StreamKit state, fallback and roster.
- Chrome extension **Nix Reactive Relay 0.2.0** (separate download, `nix-reactive-relay.zip`): hooks the StreamKit
  page's Discord RPC WebSocket (falls back to StreamKit's console logging), toolbar badge (ON / 1/2), status popup
  with "Open StreamKit", options page for the Foundry address and StreamKit URL.

**To do in the world:** update the module, reload every client. Then follow README → **Discord setup**: create the
Discord Relay user (Assistant GM), set up the StreamKit voice widget, load the extension in that Chrome, link
Discord IDs, and set Speaking source to Discord (StreamKit relay). Players: nothing to do (run Mic setup & test
once if you keep the fallback on).

## 0.1.2 (2026-11-27): portraits stuck "talking" through silence

**Status: built, not table-tested.** Includes the 0.1.1 fixes below (0.1.1 was never uploaded).

- Fixed: background noise near the sensitivity line could hold a portrait on. The mic now needs to drop 6 dB
  below the level where speech started before it counts as quiet (hysteresis).
- Fixed: if the mic stops sending levels for about 1 s while you are talking (mic unplugged, audio paused by the
  browser, audio thread stalled), your portrait now goes quiet instead of staying lit.
- Fixed: a portrait could stay lit forever if a "stopped talking" message was lost or a player's tab crashed.
  While someone talks, their client now re-sends "still talking" every 2 s, and every other client drops them to
  quiet after 5 s without one. Same for users relayed by the GM and for the GM's testing API.
- These timers keep running when the Foundry tab is in the background (they run in a Worker, which Chrome doesn't
  throttle like normal page timers).
- Mic setup & test now also shows your portrait's real state, as everyone sees it (talking / quiet / muted / mic
  not running), and a hint when the browser has paused audio until you click in Foundry.

**To do in the world:** update the module, reload every client. Players: open Mic setup & test and check the
"Your portrait" line while talking; lower Sensitivity a little if it lights up from room noise.

## 0.1.1 (2026-11-27): fixes from first test

**Status: built, not table-tested.**

- Fixed: a portrait could stop reacting and freeze (stuck on the talking image, or stuck lit) after opening Token
  Config. Token Config's preview token shares the real token's id, and closing the config untracked the real
  portrait. Previews are now ignored.
- Fixed: Mic setup values (sensitivity, hang time) reset. They were also listed in Configure Settings, and its
  Save Changes wrote the old values back. They now live only in the Mic setup & test window.
- README: Token Config is opened with right-click → gear icon (double-click opens the sheet).
- Known: while Token Config is open, the token shows Foundry's live preview, which does not animate.

**To do in the world:** update the module, reload every client. Re-run Mic setup & test once and save.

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
