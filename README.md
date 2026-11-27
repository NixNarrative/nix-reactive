# Nix Reactive

Character portrait tokens react when their player talks, for every connected client:

- **Dim / light up**: idle portraits sit at a dimmed brightness; the speaker fades to full.
- **Image swap**: idle image ↔ talking image (both preloaded, no flicker).
- **Bounce**: a short hop + scale pop, once when they start talking or looping while they talk.

Everything is a client-side visual on the token's mesh. The Token and Actor documents are never updated while
playing, so Midi-QOL, Chris's Premades and other modules never see a change. Only tokens with Reactive Portrait
turned on are affected.

Foundry v13 and v14 (one codebase). **Status: built, not table-tested.** v14 has not been checked against the
v14 source yet (see the v14 checks below).

## Install

Setup → Add-on Modules → Install Module → Manifest URL:

```
https://github.com/NixNarrative/nix-reactive/releases/latest/download/module.json
```

Enable **Nix Reactive** in the world. [libWrapper](https://foundryvtt.com/packages/lib-wrapper) is recommended
(not required).

## Set up a portrait token

1. Double-click the token on the wanted-poster scene → **Token Config** → **Appearance** tab → scroll to
   **Reactive Portrait**.
2. Tick **Enable**.
3. **Linked user**: leave on *Automatic* (the player whose character this is, else the actor's non-GM owner), or
   pick a user. Pick yourself for a GM portrait.
4. **Talking image** (optional): pick an image. If you leave it blank, the module looks for
   `<image-name>-talking.<ext>` next to the token image (e.g. `nethtari.webp` → `nethtari-talking.webp`). If neither
   exists, there is no swap, but the dim and bounce still work.
   Best results: talking image with the same pixel size as the idle image.
5. Save. (This is the only time anything is saved to the token: the flags are setup, not animation.)

Players can still double-click their token to open the sheet. The effects only touch the picture, not the token's
clickable area.

## Choose the speaking source (GM)

Game Settings → Configure Settings → Nix Reactive → **Speaking source**:

| Source | Use when | Notes |
|---|---|---|
| **Mic only (talk on Discord)** (default) | You talk on Discord | Each browser listens to its own mic (levels only) and tells everyone "started / stopped talking". Works with Foundry A/V turned off. |
| **Foundry voice chat** | You use Foundry's built-in A/V | Uses Foundry's own detection (the green camera-dock outline). Players must set their voice mode to **Voice Activity** or **Push to Talk**. *Always On* never reports speaking. |
| **Off** | | Portraits sit idle. |

Other world settings: idle brightness, fade time, bounce (off / once / loop), bounce strength and speed.

Per-player (client) settings: **Mic setup & test** (device, sensitivity, hang time, live level meter), mic
sensitivity, hang time, and **Disable reactive portraits for me** (this browser only). Configure Controls has an
unbound **Toggle mic mute (Nix Reactive)** key, handy for when you mute on Discord.

## Players: allowing mic access ("Mic only")

- Foundry is on HTTPS (foundry.nixnarrative.com), so the browser asks once: **"foundry.nixnarrative.com wants to use
  your microphone" → Allow.**
- If it was blocked: click the lock / tune icon left of the address bar → Microphone → Allow → reload.
- If you get "click anywhere to start mic detection", click once on the Foundry page (browsers start audio only
  after a click).
- Pick the same mic you use on Discord in **Mic setup & test**, press **Test mic**, talk, and set Sensitivity so
  the bar passes the orange line when you talk but not when you type. The dot lights while you count as talking.
- Privacy: only the loudness is measured. Nothing is recorded, stored or sent; others only get started/stopped.

## Testing API (no people needed)

In the browser console (F12):

```js
const api = game.modules.get("nix-reactive").api;
api.setSpeaking("Nethtari's player name or user id", true);   // GM: shows on every client
api.setSpeaking("…", false);
api.simulate("…", 3000);                                      // talk for 3 s
api.speaking();                                               // who is talking (this client)
```

Called by the GM, it is broadcast to everyone, whatever source is selected (even Off). Called by a player, it
only shows on their own screen.

## Table test checklist

Do it once in the v13 world and once in the v14 world. Two browsers: **A = GM**, **B = a player** (a second browser
profile or a private window, logged in as a player who owns a portrait token).

**Setup**
- [ ] Module enabled, both browsers reloaded. No red errors in the console (F12) on load.
- [ ] Token Config → Appearance shows **Reactive Portrait**. Enable two portrait tokens (B's character + one other),
      save, reopen: the values stuck.
- [ ] Portraits dim to the idle brightness on both browsers. Battle tokens on other scenes look normal.

**Simulate (A's console)**
- [ ] `api.simulate("<B's user>", 3000)`: B's portrait lights up, swaps image, bounces on **both** A and B, then
      goes back after 3 s. The other portrait does not move.
- [ ] Bounce = Loop: it keeps bouncing while talking and stops at the end of a hop.
- [ ] Talking image blank + `<name>-talking.<ext>` file present → swap works. Neither present → dim + bounce only,
      no console errors.
- [ ] While simulating: hover / select / move a different token, change the scene and come back, and press
      F5 on B. Everything still looks right (no stuck size, colour or image).
- [ ] B double-clicks their portrait → sheet opens.
- [ ] Midi-QOL / CPR: nothing in chat or the console reacts to speaking (no token updates). Optional: in A's console
      `Hooks.on("updateToken", (d, c) => console.log("updateToken", d.name, c))`, then simulate: nothing logs.
- [ ] B ticks **Disable reactive portraits for me**: B sees static portraits, A still sees B react.
- [ ] B runs `api.setSpeaking(game.user.id, true)`: only B's screen reacts (players can't broadcast through the API).

**Real voices: Mic only**
- [ ] Source = Mic only. B allows the mic, runs Mic setup & test, talks: B's portrait reacts on A and B.
- [ ] Pauses between words don't make it flicker. Typing doesn't trigger it (adjust sensitivity if it does).
- [ ] Works with Foundry A/V **disabled** (Configure Settings → Core → A/V mode: Disabled).
- [ ] GM portrait linked to the GM reacts to the GM's voice.
- [ ] Mute keybinding: the portrait stops reacting, unmute → it reacts again.
- [ ] B closes the tab while talking: B's portrait goes idle on A.
- [ ] B minimizes / switches away from the Foundry tab and talks: still reacts on A (it uses an AudioWorklet, which
      background tabs don't throttle).

**Real voices: Foundry voice chat**
- [ ] A/V on, B's voice mode = Voice Activity: the camera dock's green outline and the portrait react together, on
      every client.
- [ ] Push to Talk: reacts only while the key is held.

## v14 checks (not done yet: no v14 install was available)

Found in v13 build 348; recheck against the v14 client source before calling v14 verified:
- `foundry.applications.apps.av.CameraViews#setUserIsSpeaking` is still the single place speaking lands (falls
  back to `CONFIG.ui.webrtc` if the class moved).
- Token mesh: still `token.mesh` (PrimarySpriteMesh) with `texture`, `scale`, `position`, `tint`, and render flags
  still applied on the canvas ticker before the `LOW` render.
- Token Config: Appearance tab is still `.tab[data-tab="appearance"]` and the `renderTokenConfig` hook still fires
  (falls back to the first tab).
- `foundry.canvas.loadTexture` / `srcExists` still exist.

## How it works (for maintainers)

```
sources (Foundry A/V | Mic | Phase 2: Discord relay)
    └─ report(userId, speaking) ─► SpeakingManager ─► onChange ─► PortraitVisuals (per token: animator + mesh)
                                     ▲    │ broadcast (mic, GM relay, GM API)
              module socket receive ─┘    ▼ game.socket.emit("module.nix-reactive")
```

- `scripts/core/` is pure (unit-tested in Node): detector (threshold + attack + hang), manager, protocol/auth,
  source registry/controller, animator, mesh reconcile.
- Relay messages (reporting for another user) are accepted only when the server-provided sender is a GM.
- Adding a source: subclass `SpeakingSource`, set `static id/label/broadcast`, register it in `main.mjs` init. See
  `scripts/core/sources.mjs`.
- Tests: `node dev/<name>.test.mjs` for each `dev/*.test.mjs`.
