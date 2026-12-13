/*
 * OSRS Hub sidebar panel: registered by the RuneLite integration (one per account).
 * Wraps <osrs-hub-card> full-page. Home Assistant sets hass, narrow and panel on this element;
 * panel.config carries { username, startup_messages } from the integration.
 */
import "./osrs-hub-card.js";

class OsrsHubPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; min-height: 100%; background: var(--primary-background-color); }
        .toolbar {
          display: flex; align-items: center; height: var(--header-height, 56px); padding: 0 4px;
          color: var(--app-header-text-color, var(--text-primary-color));
          background: var(--app-header-background-color, var(--primary-color));
          font-size: 20px; box-sizing: border-box;
        }
        .toolbar .title { margin-left: 12px; }
        .toolbar.hidden { display: none; }
        .content { padding: 8px; box-sizing: border-box; }
      </style>
      <div class="toolbar hidden"><ha-menu-button></ha-menu-button><span class="title"></span></div>
      <div class="content"></div>`;
    this._toolbar = this.shadowRoot.querySelector(".toolbar");
    this._menu = this.shadowRoot.querySelector("ha-menu-button");
    this._content = this.shadowRoot.querySelector(".content");
  }

  set panel(panel) {
    this._panel = panel;
    const cfg = panel?.config || {};
    this.shadowRoot.querySelector(".title").textContent = panel?.title || "OSRS Hub";
    const key = JSON.stringify(cfg);
    if (key === this._cfgKey) return;
    this._cfgKey = key;
    this._content.innerHTML = "";
    this._card = document.createElement("osrs-hub-card");
    this._card.setConfig({ ...cfg });
    if (this._hass) this._card.hass = this._hass;
    this._content.appendChild(this._card);
  }

  set hass(hass) {
    this._hass = hass;
    this._menu.hass = hass;
    if (this._card) this._card.hass = hass;
  }

  // On narrow screens the sidebar is hidden, so show a toolbar with the menu button to open it.
  set narrow(narrow) {
    this._menu.narrow = narrow;
    this._toolbar.classList.toggle("hidden", !narrow);
  }
}

if (!customElements.get("osrs-hub-panel")) customElements.define("osrs-hub-panel", OsrsHubPanel);
