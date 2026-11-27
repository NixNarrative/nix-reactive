/**
 * Shared live objects, filled in during init / ready.
 * @type {{
 *   manager: import("./core/speaking-manager.mjs").SpeakingManager|null,
 *   controller: import("./core/sources.mjs").SourceController|null,
 *   registry: import("./core/sources.mjs").SourceRegistry|null,
 *   visuals: import("./foundry/visuals.mjs").PortraitVisuals|null,
 *   onMicSettingsChanged: Function|null,
 *   onMicDeviceChanged: Function|null
 * }}
 */
export const runtime = {
  manager: null,
  controller: null,
  registry: null,
  visuals: null,
  onMicSettingsChanged: null,
  onMicDeviceChanged: null,
  ticker: null,
  /** The running Discord relay source, if that source is active. */
  relay: null
};
