import {FLAGS, MODULE_ID} from "../constants.mjs";

/**
 * Adds a "Reactive Portrait" section to the Appearance tab of Token Config.
 *
 * v13 (client/applications/sheets/token/token-config.mjs + mixin.mjs): TokenConfig is an ApplicationV2
 * DocumentSheet whose PARTS include `appearance` (templates/scene/token/appearance.hbs, root
 * `<div class="tab" data-tab="appearance">`). ApplicationV2 calls the `renderTokenConfig` hook after every render,
 * including partial re-renders, so we re-insert the section whenever it is missing. Inputs are named
 * `flags.nix-reactive.*`, so Foundry's own form submit saves them on the TokenDocument; nothing here writes
 * on its own. PrototypeTokenConfig is a separate class (not a TokenConfig) and is not touched.
 */
export function activateTokenConfigHooks() {
  Hooks.on("renderTokenConfig", onRenderTokenConfig);
}

function onRenderTokenConfig(app, element) {
  try {
    if ( app.isPrototype ) return;
    const doc = app.document ?? app.token;
    if ( !doc || (doc.documentName !== "Token") ) return;
    const root = element instanceof HTMLElement ? element : (element?.[0] ?? app.element);
    if ( !root ) return;
    if ( root.querySelector(".nix-reactive-config") ) return;
    const tab = root.querySelector('.tab[data-tab="appearance"]')
      ?? root.querySelector("form .tab")
      ?? root.querySelector("form");
    if ( !tab ) return;
    tab.append(buildSection(doc, app));
  } catch(err) {
    console.error(`${MODULE_ID} | could not add the Reactive Portrait section to Token Config`, err);
  }
}

function buildSection(doc) {
  const i18n = k => game.i18n.localize(`NIXREACTIVE.TokenConfig.${k}`);
  const esc = foundry.utils.escapeHTML ?? (s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`));
  const flags = doc.flags?.[MODULE_ID] ?? {};
  const enabled = flags[FLAGS.ENABLED] === true;
  const userId = flags[FLAGS.USER] ?? "";
  const talking = flags[FLAGS.TALKING_IMAGE] ?? "";
  const base = `flags.${MODULE_ID}`;

  const users = game.users.contents
    .slice()
    .sort((a, b) => (Number(a.isGM) - Number(b.isGM)) || a.name.localeCompare(b.name));
  const options = [`<option value="">${esc(i18n("UserAuto"))}</option>`]
    .concat(users.map(u => {
      const label = u.isGM ? `${u.name} (GM)` : u.name;
      return `<option value="${u.id}"${u.id === userId ? " selected" : ""}>${esc(label)}</option>`;
    })).join("");

  const fieldset = document.createElement("fieldset");
  fieldset.className = "nix-reactive-config";
  fieldset.innerHTML = `
    <legend><i class="fa-solid fa-comment-dots"></i> ${esc(i18n("Legend"))}</legend>
    <div class="form-group">
      <label for="${doc.id}-nix-reactive-enabled">${esc(i18n("Enabled"))}</label>
      <div class="form-fields">
        <input type="checkbox" id="${doc.id}-nix-reactive-enabled" name="${base}.${FLAGS.ENABLED}"${enabled ? " checked" : ""}>
      </div>
      <p class="hint">${esc(i18n("EnabledHint"))}</p>
    </div>
    <div class="form-group">
      <label for="${doc.id}-nix-reactive-user">${esc(i18n("User"))}</label>
      <div class="form-fields">
        <select id="${doc.id}-nix-reactive-user" name="${base}.${FLAGS.USER}">${options}</select>
      </div>
      <p class="hint">${esc(i18n("UserHint"))}</p>
    </div>
    <div class="form-group">
      <label>${esc(i18n("TalkingImage"))}</label>
      <div class="form-fields">
        <file-picker name="${base}.${FLAGS.TALKING_IMAGE}" type="image" value="${esc(talking)}"></file-picker>
      </div>
      <p class="hint">${esc(i18n("TalkingImageHint"))}</p>
    </div>`;
  return fieldset;
}
