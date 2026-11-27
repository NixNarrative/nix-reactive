export const MODULE_ID = "nix-reactive";
export const SOCKET_NAME = `module.${MODULE_ID}`;

export const FLAGS = Object.freeze({
  ENABLED: "enabled",
  USER: "userId",
  TALKING_IMAGE: "talkingImage"
});

export const SETTINGS = Object.freeze({
  // world
  SOURCE: "source",
  IDLE_BRIGHTNESS: "idleBrightness",
  FADE_MS: "fadeMs",
  BOUNCE_MODE: "bounceMode",
  BOUNCE_STRENGTH: "bounceStrength",
  BOUNCE_SPEED: "bounceSpeed",
  DISCORD_IDS: "discordIds",
  RELAY_FALLBACK: "relayFallbackMic",
  // client
  DISABLE_FOR_ME: "disableForMe",
  MIC_SENSITIVITY: "micSensitivity",
  MIC_RELEASE_MS: "micReleaseMs",
  MIC_DEVICE: "micDeviceId",
  MIC_MUTED: "micMuted",
  DEBUG: "debug"
});

export function debug(...args) {
  try {
    if ( game.settings.get(MODULE_ID, SETTINGS.DEBUG) ) console.log(`${MODULE_ID} |`, ...args);
  } catch { /* settings not ready */ }
}
