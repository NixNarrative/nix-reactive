import {MODULE_ID, SETTINGS} from "./constants.mjs";
import {runtime} from "./runtime.mjs";
import {MicSetupApp} from "./apps/mic-setup.mjs";
import {DiscordLinkingApp} from "./apps/discord-linking.mjs";

const L = key => `NIXREACTIVE.Settings.${key}`;

export function registerSettings(registry) {
  const S = SETTINGS;
  const reg = (key, data) => game.settings.register(MODULE_ID, key, data);
  const visualsChanged = () => runtime.visuals?.onSettingsChanged();

  // ---- World (GM) ---------------------------------------------------------
  const choices = registry.choices(L("SourceOff"));
  reg(S.SOURCE, {
    name: L("Source.Name"), hint: L("Source.Hint"),
    scope: "world", config: true, type: String, default: "mic", choices,
    onChange: value => runtime.controller?.activate(value)
  });
  game.settings.registerMenu(MODULE_ID, "discordLinking", {
    name: L("DiscordLinking.Name"), label: L("DiscordLinking.Label"), hint: L("DiscordLinking.Hint"),
    icon: "fa-brands fa-discord", type: DiscordLinkingApp, restricted: true
  });
  reg(S.DISCORD_IDS, {
    scope: "world", config: false, type: Object, default: {},
    onChange: () => runtime.relay?.onFallbackSettingChanged()
  });
  reg(S.RELAY_FALLBACK, {
    name: L("RelayFallback.Name"), hint: L("RelayFallback.Hint"),
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => runtime.relay?.onFallbackSettingChanged()
  });
  reg(S.IDLE_BRIGHTNESS, {
    name: L("IdleBrightness.Name"), hint: L("IdleBrightness.Hint"),
    scope: "world", config: true, type: Number, default: 0.5, range: {min: 0.1, max: 1, step: 0.05},
    onChange: visualsChanged
  });
  reg(S.FADE_MS, {
    name: L("FadeMs.Name"), hint: L("FadeMs.Hint"),
    scope: "world", config: true, type: Number, default: 200, range: {min: 0, max: 1000, step: 25},
    onChange: visualsChanged
  });
  reg(S.BOUNCE_MODE, {
    name: L("BounceMode.Name"), hint: L("BounceMode.Hint"),
    scope: "world", config: true, type: String, default: "once",
    choices: {off: L("BounceMode.off"), once: L("BounceMode.once"), loop: L("BounceMode.loop")},
    onChange: visualsChanged
  });
  reg(S.BOUNCE_STRENGTH, {
    name: L("BounceStrength.Name"), hint: L("BounceStrength.Hint"),
    scope: "world", config: true, type: Number, default: 50, range: {min: 0, max: 100, step: 5},
    onChange: visualsChanged
  });
  reg(S.BOUNCE_SPEED, {
    name: L("BounceSpeed.Name"), hint: L("BounceSpeed.Hint"),
    scope: "world", config: true, type: Number, default: 1, range: {min: 0.25, max: 3, step: 0.25},
    onChange: visualsChanged
  });

  // ---- Client (each player) ---------------------------------------------
  game.settings.registerMenu(MODULE_ID, "micSetup", {
    name: L("MicSetup.Name"), label: L("MicSetup.Label"), hint: L("MicSetup.Hint"),
    icon: "fa-solid fa-microphone", type: MicSetupApp, restricted: false
  });
  reg(S.MIC_SENSITIVITY, {
    name: L("MicSensitivity.Name"), hint: L("MicSensitivity.Hint"),
    scope: "client", config: false, type: Number, default: 60, range: {min: 0, max: 100, step: 1},
    onChange: () => runtime.onMicSettingsChanged?.()
  });
  reg(S.MIC_RELEASE_MS, {
    name: L("MicReleaseMs.Name"), hint: L("MicReleaseMs.Hint"),
    scope: "client", config: false, type: Number, default: 320, range: {min: 150, max: 800, step: 10},
    onChange: () => runtime.onMicSettingsChanged?.()
  });
  reg(S.MIC_DEVICE, {
    scope: "client", config: false, type: String, default: "",
    onChange: () => runtime.onMicDeviceChanged?.()
  });
  reg(S.MIC_MUTED, {
    scope: "client", config: false, type: Boolean, default: false,
    onChange: () => runtime.onMicSettingsChanged?.()
  });
  reg(S.DISABLE_FOR_ME, {
    name: L("DisableForMe.Name"), hint: L("DisableForMe.Hint"),
    scope: "client", config: true, type: Boolean, default: false,
    onChange: visualsChanged
  });
  reg(S.DEBUG, {
    name: L("Debug.Name"), hint: L("Debug.Hint"),
    scope: "client", config: true, type: Boolean, default: false
  });
}

/** Animator options from the world settings. */
export function animatorOptions() {
  const get = k => game.settings.get(MODULE_ID, k);
  return {
    idleBrightness: get(SETTINGS.IDLE_BRIGHTNESS),
    fadeMs: get(SETTINGS.FADE_MS),
    bounceMode: get(SETTINGS.BOUNCE_MODE),
    bounceStrength: get(SETTINGS.BOUNCE_STRENGTH) / 100,
    bounceSpeed: get(SETTINGS.BOUNCE_SPEED)
  };
}
