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

1. Right-click the token on the wanted-poster scene → gear icon (**Configure Token**) → **Appearance** tab → scroll to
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
| **Discord (StreamKit relay)** | You talk on Discord and want Discord's own green ring | One GM browser with the Nix Reactive Relay extension relays Discord's speaking events for everyone. Players need no setup and no mic access. See **Discord setup** below. |
| **Off** | | Portraits sit idle. |

Other world settings: idle brightness, fade time, bounce (off / once / loop), bounce strength and speed.

Per-player (client) settings: **Mic setup & test** (device, sensitivity, hang time, mute, live level meter, and
your portrait's real state), and **Disable reactive portraits for me** (this browser only). Mic settings live only
in the Mic setup window and are saved per browser. Configure Controls has an unbound **Toggle mic mute (Nix
Reactive)** key, handy for when you mute on Discord.

Safety nets: a portrait can't stay lit by itself. Speech has to drop 6 dB below where it started to count as quiet,
a mic that stops sending levels for 1 s counts as stopped, and if a client stops confirming "still talking" (every
2 s) everyone else drops that portrait to quiet after 5 s.

## Players: allowing mic access ("Mic only")

- Foundry is on HTTPS (foundry.nixnarrative.com), so the browser asks once: **"foundry.nixnarrative.com wants to use
  your microphone" → Allow.**
- If it was blocked: click the lock / tune icon left of the address bar → Microphone → Allow → reload.
- If you get "click anywhere to start mic detection", click once on the Foundry page (browsers start audio only
  after a click).
- Pick the same mic you use on Discord in **Mic setup & test**, press **Test mic**, talk, and set Sensitivity so
  the bar passes the orange line when you talk but not when you type. The dot lights while you count as talking.
- Privacy: only the loudness is measured. Nothing is recorded, stored or sent; others only get started/stopped.

## Discord setup ("Discord (StreamKit relay)")

Discord's own speaking indicator drives the portraits. Only **one** computer needs any of this: the relay host,
a GM client in **Google Chrome** with the extension and a StreamKit tab open. Everyone else (all players, and you
in the Foundry desktop app) just uses Foundry as normal.

How it flows: Discord desktop app → StreamKit tab → Nix Reactive Relay extension → the relay host's Foundry tab →
Foundry → every client.

### 1. The Discord Relay user (recommended)

Foundry's desktop app can't run Chrome extensions, so the relay runs in Chrome under its own user, and you keep
playing as the real GM in the desktop app.

1. Foundry → **Configure Players** → add a user named **Discord Relay**, role **Assistant GM**, with a password.
   It needs no character, token or portrait.
2. On the PC that runs Discord, open Chrome → your Foundry address → log in as **Discord Relay**. Keep this tab
   open during the session (it can sit in the background).

(You can instead log in as yourself in Chrome. Any GM or Assistant GM with the extension can relay. If several
have it, the one with the lowest user ID relays and the others stand by; if it leaves, the next takes over.)

### 2. StreamKit voice widget (once)

The **Discord desktop app must be running** on the same PC, logged in as someone who sits in your voice channel
(usually you).

1. In Chrome, go to **https://streamkit.discord.com/overlay**.
2. Click **Install for OBS** and then **Authorize** in the Discord app window that pops up.
3. Choose **Voice Widget** → pick your **server** and **voice channel**.
4. Copy the URL at the bottom (it looks like `https://streamkit.discord.com/overlay/voice/<server id>/<channel id>?…`).
   You'll paste it in the extension options.

### 3. Load the extension (once)

1. Get `nix-reactive-relay.zip` (attached to the GitHub release) and unzip it to a folder you'll keep.
2. Chrome → `chrome://extensions` → **Developer mode** on → **Load unpacked** → pick the unzipped folder.
3. In the options page that opens: the Foundry address (default `https://foundry.nixnarrative.com`) and the
   StreamKit URL from step 2 → **Save**.
4. Pin it (puzzle-piece icon → pin). Click it → **Open StreamKit**. **Reload the Foundry tab** once after
   installing.
5. The badge says **ON** when both StreamKit and Foundry are connected.

### 4. Discord user IDs (once)

1. Discord → **User Settings → Advanced → Developer Mode** on.
2. Right-click a person (in the voice channel or member list) → **Copy User ID**.
3. Foundry (as GM) → Configure Settings → Nix Reactive → **Link Discord users**. Paste each player's ID next to
   their Foundry user, or, with the relay running and people in the voice channel, pick them from the dropdown.
   Link yourself too if you have a GM portrait. **Save.**

### 5. Turn it on

Configure Settings → Nix Reactive → **Speaking source: Discord (StreamKit relay)**. The relay host gets a "this
client is now the Discord relay host" notice.

**If the Discord relay drops, fall back to Mic only** (on by default): if no relay host with StreamKit connected
is heard for 10 s, everyone with a linked Discord ID (except the relay host) switches to listening to their own
mic, and switches back when the relay returns. GM clients get a notice each time. Players then get the browser's
mic prompt the first time it happens, so it's worth running Mic setup & test once anyway.

Check from any console: `game.modules.get("nix-reactive").api.relay()` shows the host, StreamKit state, fallback
and who's in the channel.

### Troubleshooting

| Symptom | Check |
|---|---|
| Badge shows nothing / **1/2** | Is the StreamKit tab open, and the Foundry tab open **and reloaded** since installing the extension? Open the popup: it says which side is missing. |
| Popup: "tab open, but not connected to the Discord app" | The Discord desktop app isn't running, or StreamKit isn't authorized: redo step 2 (Install for OBS → Authorize). |
| Linking window: "No relay host" | No GM Chrome with the extension has Foundry open, or the Foundry address in the extension options doesn't match (no `/game`, exact `https://…` origin). Reload the Foundry tab. |
| Host found, nobody reacts | Speaking source is Discord? The person's Discord ID is linked (Link Discord users)? Is their portrait token enabled and linked to the right Foundry user? |
| One person never reacts | Wrong ID (copy it again with Developer Mode), or they are in a different voice channel from the StreamKit widget. |
| Reacts late or sticks | StreamKit tab throttled? Keep it in its own window, not minimized. Portraits drop to quiet after 5 s without the relay's keepalive anyway. |
| Players switched to their mic unexpectedly | The relay was down 10 s (host tab closed, StreamKit closed, Discord app closed). Turn the fallback setting off if you don't want this. |
| Worked yesterday, not today | After a Chrome update or extension reload, reload both the StreamKit tab and the Foundry tab. |
| StreamKit stopped reporting entirely | Discord may have changed StreamKit. Open the StreamKit tab's console (F12): "SPEAKING_START" lines mean the page still gets events; tell Claude. |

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
- [ ] B closes the tab while talking: B's portrait goes idle on A (at most ~5 s).
- [ ] Silence after talking: the portrait goes quiet within about half a second, even with a fan or music in
      the room. Mic setup's "Your portrait" line agrees with what A sees.
- [ ] Talk continuously for 20+ s: B stays lit on A the whole time (keepalive).
- [ ] Unplug B's mic (or pick a missing device) while talking: B goes quiet within ~1 s.
- [ ] Reload B, don't click anything, open Mic setup: the "click anywhere in Foundry" hint shows until you click.
- [ ] Mic setup values (device, sensitivity, hang time, mute) survive F5. Then Configure Settings → Save Changes
      → reopen Mic setup: still your values.
- [ ] Token Config: open and close it on a portrait several times (with and without saving), then simulate:
      the portrait still reacts (no reload needed).
- [ ] B minimizes / switches away from the Foundry tab and talks: still reacts on A (it uses an AudioWorklet, which
      background tabs don't throttle).

**Real voices: Foundry voice chat**
- [ ] A/V on, B's voice mode = Voice Activity: the camera dock's green outline and the portrait react together, on
      every client.
- [ ] Push to Talk: reacts only while the key is held.

**Discord (StreamKit relay)**: three clients: **A** = you as GM (Foundry desktop app), **R** = Discord Relay user
in Chrome with the extension, **B** = a player. Discord desktop app running on R's PC.
- [ ] Extension loaded, options saved, StreamKit tab open, R's Foundry tab reloaded: badge **ON**; popup shows
      StreamKit + Foundry connected and the people in the voice channel.
- [ ] Source = Discord: R gets "relay host" notice. `api.relay()` on A and B shows `hostName: "Discord Relay"`,
      `alive: true`.
- [ ] Link Discord users on A: the voice channel list appears; pick B and yourself, save.
- [ ] B talks on Discord: B's portrait reacts on A, R and B, in step with Discord's green ring. The popup's "Last
      event" updates.
- [ ] You talk: your GM portrait reacts. An unlinked person talking moves nothing.
- [ ] B talks 20+ s without pause: stays lit. B stops: goes quiet right away.
- [ ] B leaves the voice channel mid-sentence: B's portrait goes quiet.
- [ ] Close the StreamKit tab: within ~10 s A gets "relay is down … switched to Mic only"; B's mic now drives B's
      portrait (B may get the mic prompt). Reopen StreamKit (popup → Open StreamKit): "relay is back", B's mic stops.
- [ ] Close R's Foundry tab entirely: same fallback after ~16 s. Fallback setting off → no mic switch, just the
      "relay is down" notice.
- [ ] Two GM Chrome clients with the extension (R + you in Chrome): only one is host (lowest user id); close it →
      the other takes over within ~6 s, portraits keep working.
- [ ] B (player) pastes `window.postMessage({tag: "nix-reactive-relay/v1", dir: "to-page", type: "speaking",
      payload: {discordId: "<your id>", speaking: true}}, location.origin)` in their console: nothing reacts anywhere.
- [ ] R's tabs in the background / minimized for 10+ minutes: still reacts.

## v14 checks (not done yet: no v14 install was available)

Found in v13 build 348; recheck against the v14 client source before calling v14 verified:
- `foundry.applications.apps.av.CameraViews#setUserIsSpeaking` is still the single place speaking lands (falls
  back to `CONFIG.ui.webrtc` if the class moved).
- Token mesh: still `token.mesh` (PrimarySpriteMesh) with `texture`, `scale`, `position`, `tint`, and render flags
  still applied on the canvas ticker before the `LOW` render.
- Token Config: Appearance tab is still `.tab[data-tab="appearance"]` and the `renderTokenConfig` hook still fires
  (falls back to the first tab).
- `foundry.canvas.loadTexture` / `srcExists` still exist.
- Token Config preview is still a `keepId` clone with `isPreview` true and its own mesh (0.1.1 fix).
- Client settings are still stored in `localStorage`; `User#isGM` still includes Assistant GM; the server still
  forwards module socket messages as `(data, senderId)` and honours `{recipients}`.

## How it works (for maintainers)

```
sources (Foundry A/V | Mic | Discord relay)
    └─ report(userId, speaking) ─► SpeakingManager ─► onChange ─► PortraitVisuals (per token: animator + mesh)
                                     ▲    │ broadcast (mic, GM relay, GM API) + keepalive every 2 s
              module socket receive ─┘    ▼ game.socket.emit("module.nix-reactive")

Discord: StreamKit tab ─(extension)─► relay host's page ─► DiscordRelaySource (GM, elected) ─► report(...)
         relay-status every 2 s from each GM with the extension: election (lowest id) + heartbeat (fallback)
```

- `scripts/core/` is pure (unit-tested in Node): detector (threshold + attack + hang + hysteresis + stall guard),
  manager (keepalive / timeout), protocol/auth, relay (page-message validation, election, heartbeat), source
  registry/controller, animator, mesh reconcile.
- Relay messages (reporting for another user) are accepted only when the server-provided sender is a GM.
- The Chrome extension lives in `../nix-reactive-relay/` (not in the module zip); its offline test is
  `node dev/extension-flow.test.mjs` there.
- Adding a source: subclass `SpeakingSource`, set `static id/label/broadcast`, register it in `main.mjs` init. See
  `scripts/core/sources.mjs`.
- Tests: `node dev/<name>.test.mjs` for each `dev/*.test.mjs`.
