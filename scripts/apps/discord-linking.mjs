import {MODULE_ID, SETTINGS} from "../constants.mjs";
import {isDiscordId} from "../core/relay.mjs";
import {runtime} from "../runtime.mjs";

const {ApplicationV2} = foundry.applications.api;

/**
 * GM window: link each Foundry user to a Discord user id, picking from the people the relay has seen in the
 * voice channel. Stored in the world setting `discordIds` as {foundryUserId: discordId}.
 */
export class DiscordLinkingApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "nix-reactive-discord-linking",
    tag: "form",
    classes: ["nix-reactive-discord-linking"],
    window: {title: "NIXREACTIVE.Linking.Title", icon: "fa-brands fa-discord", contentClasses: ["standard-form"],
      resizable: true},
    position: {width: 620, height: "auto"},
    form: {handler: DiscordLinkingApp.#onSubmit, closeOnSubmit: true},
    actions: {refresh: DiscordLinkingApp.#onRefresh}
  };

  #hooks = [];
  /** Unsaved edits, kept across re-renders (the roster can arrive while you type). */
  #draft = {};

  async _prepareContext() {
    const links = {...(game.settings.get(MODULE_ID, SETTINGS.DISCORD_IDS) ?? {}), ...this.#draft};
    const relay = runtime.relay;
    const roster = relay?.roster ?? [];
    const users = game.users.contents.slice()
      .sort((a, b) => (Number(a.isGM) - Number(b.isGM)) || a.name.localeCompare(b.name))
      .map(u => ({id: u.id, name: u.name, isGM: u.isGM, discordId: links[u.id] ?? ""}));
    const linkedBy = new Map(users.filter(u => u.discordId).map(u => [u.discordId, u.name]));
    return {
      users,
      roster: roster.map(r => ({...r, linkedTo: linkedBy.get(r.id) ?? null})),
      relayActive: !!relay,
      state: relay?.state ?? null
    };
  }

  async _renderHTML(context) {
    const t = k => game.i18n.localize(`NIXREACTIVE.Linking.${k}`);
    const esc = foundry.utils.escapeHTML ?? (s => String(s));
    const label = r => r.nick && (r.nick !== r.name) ? `${r.nick} (${r.name})` : r.name;
    const rosterOptions = [`<option value="">${esc(t("Pick"))}</option>`]
      .concat(context.roster.map(r => `<option value="${esc(r.id)}">${esc(label(r))}: ${esc(r.id)}</option>`)).join("");

    let status;
    if ( !context.relayActive ) status = t("NotActive");
    else {
      const host = context.state.hostId ? (game.users.get(context.state.hostId)?.name ?? context.state.hostId) : null;
      status = host
        ? game.i18n.format("NIXREACTIVE.Linking.Host", {host, alive: t(context.state.alive ? "Alive" : "NotAlive")})
        : t("NoHost");
    }

    const rows = context.users.map(u => `
      <div class="form-group">
        <label>${esc(u.name)}${u.isGM ? ` <span class="hint">(GM)</span>` : ""}</label>
        <div class="form-fields">
          <input type="text" name="links.${u.id}" value="${esc(u.discordId)}" placeholder="${esc(t("IdPlaceholder"))}"
                 inputmode="numeric" pattern="\\d{5,25}">
          ${context.roster.length ? `<select class="nix-reactive-pick" data-user="${u.id}">${rosterOptions}</select>` : ""}
        </div>
      </div>`).join("");

    const rosterList = context.roster.length
      ? `<ul class="nix-reactive-roster">${context.roster.map(r => `<li><strong>${esc(label(r))}</strong>
          <code>${esc(r.id)}</code> ${r.linkedTo ? `→ ${esc(r.linkedTo)}` : `<em>${esc(t("Unlinked"))}</em>`}</li>`).join("")}</ul>`
      : `<p class="hint">${esc(t(context.relayActive ? "RosterEmpty" : "RosterNeedsRelay"))}</p>`;

    const html = document.createElement("div");
    html.innerHTML = `
      <p class="hint">${esc(t("Intro"))}</p>
      <p class="nix-reactive-relay-status"><i class="fa-brands fa-discord"></i> ${esc(status)}</p>
      <fieldset>
        <legend>${esc(t("Users"))}</legend>
        ${rows}
      </fieldset>
      <fieldset>
        <legend>${esc(t("Seen"))}</legend>
        ${rosterList}
        <button type="button" data-action="refresh"><i class="fa-solid fa-rotate"></i> ${esc(t("Refresh"))}</button>
      </fieldset>
      <footer class="form-footer">
        <button type="submit"><i class="fa-solid fa-floppy-disk"></i> ${esc(t("Save"))}</button>
      </footer>`;
    return html;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(...result.children);
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    for ( const select of this.element.querySelectorAll("select.nix-reactive-pick") ) {
      select.addEventListener("change", () => {
        if ( !select.value ) return;
        const input = this.element.querySelector(`input[name="links.${select.dataset.user}"]`);
        if ( input ) {
          input.value = select.value;
          this.#draft[select.dataset.user] = select.value;
        }
        select.value = "";
      });
    }
    for ( const input of this.element.querySelectorAll('input[name^="links."]') ) {
      input.addEventListener("input", () => { this.#draft[input.name.slice("links.".length)] = input.value.trim(); });
    }
    if ( !this.#hooks.length ) {
      const rerender = () => this.rendered && this.render();
      this.#hooks.push(["nix-reactive.relayRoster", Hooks.on(`${MODULE_ID}.relayRoster`, rerender)]);
    }
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    runtime.relay?.requestRoster();
  }

  _onClose(options) {
    for ( const [name, id] of this.#hooks ) Hooks.off(name, id);
    this.#hooks = [];
    return super._onClose?.(options);
  }

  static #onRefresh() {
    runtime.relay?.requestRoster();
    this.render();
  }

  static async #onSubmit(event, form) {
    const links = {};
    const bad = [];
    for ( const input of form.querySelectorAll('input[name^="links."]') ) {
      const userId = input.name.slice("links.".length);
      const value = input.value.trim();
      if ( !value ) continue;
      if ( !isDiscordId(value) ) { bad.push(game.users.get(userId)?.name ?? userId); continue; }
      links[userId] = value;
    }
    if ( bad.length ) {
      ui.notifications.warn(game.i18n.format("NIXREACTIVE.Linking.BadIds", {users: bad.join(", ")}));
    }
    await game.settings.set(MODULE_ID, SETTINGS.DISCORD_IDS, links);
  }
}
