import {MODULE_ID, SETTINGS, SOCKET_NAME, debug} from "./constants.mjs";
import {runtime} from "./runtime.mjs";
import {registerSettings} from "./settings.mjs";
import {SourceController, SourceRegistry, SpeakingSource} from "./core/sources.mjs";
import {SpeakingManager} from "./core/speaking-manager.mjs";
import {FoundryAVSource} from "./sources/foundry-av.mjs";
import {MicSource} from "./sources/mic.mjs";
import {DiscordRelaySource} from "./sources/discord-relay.mjs";
import {PortraitVisuals} from "./foundry/visuals.mjs";
import {activateTokenConfigHooks} from "./foundry/token-config.mjs";
import {buildApi} from "./api.mjs";
import {BackgroundTicker} from "./foundry/bg-ticker.mjs";

Hooks.once("init", () => {
  const registry = new SourceRegistry();
  registry.register(FoundryAVSource);
  registry.register(MicSource);
  registry.register(DiscordRelaySource);
  runtime.registry = registry;

  const module = game.modules.get(MODULE_ID);
  module.api = buildApi();
  module.api.SpeakingSource = SpeakingSource;

  // Let other code add sources before settings are registered (Phase 2 lives in this module, but just in case).
  Hooks.callAll(`${MODULE_ID}.registerSources`, registry);

  registerSettings(registry);
  activateTokenConfigHooks();
  FoundryAVSource.install();

  game.keybindings.register(MODULE_ID, "toggleMicMute", {
    name: "NIXREACTIVE.Keybinding.ToggleMute.Name",
    hint: "NIXREACTIVE.Keybinding.ToggleMute.Hint",
    editable: [],
    onDown: () => {
      const muted = !game.settings.get(MODULE_ID, SETTINGS.MIC_MUTED);
      game.settings.set(MODULE_ID, SETTINGS.MIC_MUTED, muted);
      ui.notifications.info(game.i18n.localize(muted ? "NIXREACTIVE.Info.Muted" : "NIXREACTIVE.Info.Unmuted"));
      return true;
    }
  });
});

Hooks.once("ready", () => {
  const manager = new SpeakingManager({
    selfId: () => game.user.id,
    isGM: userId => !!game.users.get(userId)?.isGM,
    userExists: userId => game.users.has(userId),
    send: msg => game.socket.emit(SOCKET_NAME, msg),
    debug
  });
  runtime.manager = manager;

  // Foundry's server forwards module socket messages as (data, senderUserId); it sets the sender itself.
  game.socket.on(SOCKET_NAME, (msg, senderId) => {
    if ( (typeof msg?.type === "string") && msg.type.startsWith("relay-") ) return runtime.relay?.receiveSocket(msg, senderId);
    manager.receive(msg, senderId);
  });
  Hooks.on("userConnected", (user, connected) => {
    if ( !connected ) runtime.relay?.forgetUser(user.id);
  });

  // Keepalive for our own speakers + timeout for silent remote speakers (worker timer: not throttled when hidden).
  runtime.ticker = new BackgroundTicker(250, () => manager.tick()).start();

  runtime.visuals = new PortraitVisuals(manager);
  runtime.visuals.activateHooks();

  runtime.controller = new SourceController({
    registry: runtime.registry,
    manager,
    ctx: {selfId: () => game.user.id, isSelfGM: () => game.user.isGM}
  });
  runtime.controller.activate(game.settings.get(MODULE_ID, SETTINGS.SOURCE));
  debug("ready");
});
