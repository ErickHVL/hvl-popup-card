/*
 * PopUp Card for Home Assistant
 *
 * A custom Home Assistant Lovelace card that triggers a pop-up modal based on 
 * an entity state or numerical threshold (with anti-spam hysteresis), 
 * supporting text, entity states, and live camera streams.
 * 
 * type: custom:hvl-popup-card
 *
 * https://github.com/ErickHVL/hvl-popup-card
 */

console.log("HVL Popup Card Editor loaded");
const CARD_VERSION = '3.0.1';
import {
  LitElement,
  html,
  css,
} from "https://unpkg.com/lit@3.1.2/index.js?module";

const TRANSLATIONS = {
  en: {
    tab_popup: "PopUp",
    tab_triggers: "Triggers",
    tab_appearance: "Appearance",
    tab_actions: "Actions",
    tab_help: "Help",
    entity_title: "Entity title",
    popup_title: "Popup title",
    popup_text: "Popup text (max. characters = 150)",
    popup_entity: "Popup: camera entity",
    show_inline_card: "Show inline card preview when configured",
    overlay_color: "Overlay Background Color (e.g. rgba(0,0,0,0.75)",
    bg_color: "Popup Background Color (CSS color or var(...))",
    text_color: "Popup Text Color (CSS color or var(...))",
    font_family: "Font family",
    button_bg_color: "Button Background Color (CSS color or var(...))",
    button_text_color: "Font Color (CSS color or var(...))",
    border_radius: "Corner Border Radius (e.g. '14px' or '0px')",
    additional_action_01: "Additinal button #1",
    button_text_action_01: "Button text #1 (leave empty for friendly name)",
    additional_action_02: "Additinal button #2",
    button_text_action_02: "Button text #2 (leave empty for friendly name)",
    hide_close_button: "Hide 'close' button",
    button_close: "Close",
  },
  nl: {
    tab_popup: "PopUp",
    tab_triggers: "Triggers",
    tab_appearance: "Uiterlijk",
    tab_actions: "Acties",
    tab_help: "Help",
    entity_title: "Entiteit",
    popup_title: "Popup titel",
    popup_text: "Popup tekst (max. karakters = 150)",
    popup_entity: "Popup: camera entiteit",
    show_inline_card: "Toont een kaartvoorbeeld tijdens configuratie",
    overlay_color: "Overlay achtergrondkleur (b.v. rgba(0,0,0,0.75)",
    bg_color: "Popup achtergrondkleur (CSS kleurcode of var(...))",
    text_color: "Popup tekstkleur (CSS kleurcode of var(...))",
    font_family: "Lettetype",
    button_bg_color: "Achtergrondkleur knop (CSS kleur of var(...))",
    button_text_color: "Lettertype kleur knop (CSS kleur of var(...))",
    border_radius: "Radius van de rand (b.v. '14px' of '0px')",
    additional_action_01: "Extra actie knop #1",
    button_text_action_01: "Knop tekst #1 (laat leeg voor de vriendelijke naam)",
    additional_action_02: "Extra actie knop #2",
    button_text_action_02: "Knop tekst #2 (laat leeg voor de vriendelijke naam)",
    hide_close_button: "Verberg 'sluiten' knop",
    button_close: "Sluiten",
  },
};

function getTranslation(hass, key, fallback = "") {
  const fullLang = (hass?.language || hass?.locale?.language || "en").toLowerCase();
  const shortLang = fullLang.split("-")[0];

  return (
    TRANSLATIONS[fullLang]?.[key] ??
    TRANSLATIONS[shortLang]?.[key] ??
    TRANSLATIONS.en?.[key] ??
    fallback ??
    key
  );
}

// ==========================================
// CHAPTER 1: REGISTRATION IN HOME ASSISTANT
// ==========================================
window.customCards = window.customCards || [];
window.customCards.push({
  type: "hvl-popup-card",
  name: "HVL Popup Card",
  preview: true,
  description: "Displays a pop-up with live status or a camera stream upon a specific state change.",
});

function sanitizeAndTruncateText(text, maxLength = 150) {
  if (!text) return "";
  const plainText = String(text).replace(/<\/?[^>]+(>|$)/g, "");

  if (plainText.length <= maxLength) {
    return plainText;
  }
  return plainText.slice(0, maxLength).trim() + "...";
}

// ==========================================
// CHAPTER 2: THE CARD CLASS
// ==========================================
class HvlPopupCard extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      config: { type: Object },
      _showPopup: { type: Boolean, reflect: true, attribute: "popup-active" },
      _showCardPreview: { type: Boolean, reflect: true, attribute: "card-preview" },
      _activeAutoCloseSec: { type: Number },
    };
  }

  constructor() {
    super();
    this._showPopup = false;
    this._previousState = undefined;
    this._hasTriggered = false;
    this._triggerRuntime = [];
    this._activeTrigger = null;
    this._closeTimestamp = 0;
    this._checkTimerInterval = null;
    this._showCardPreview = false;
    this._activeAutoCloseSec = 0;
  }

  static getConfigElement() {
    return document.createElement("hvl-popup-card-editor");
  }

  static getStubConfig() {
    return {
      popup_title: "Title",
      trigger_entity: "",
      target_state: "open",
      auto_close: 10,
      overlay_color: "rgba(0, 0, 0, 0.75)",
      bg_color: "var(--card-background-color, #ffffff)",
      text_color: "var(--primary-text-color, #000000)",
      font_family: "inherit",
      border_radius: "14px",
      button_bg_color: "var(--primary-color, #03a9f4)",
      button_txt_color: "#ffffff",
    };
  }
  
  _isInCardPicker() {
    let el = this.parentElement || (this.getRootNode && this.getRootNode().host);
    let depth = 0;

    while (el && depth < 25) {
      const tag = el.tagName ? el.tagName.toLowerCase() : '';
      if (tag === 'hui-card-picker') {
        return true;
      }
      el = el.parentElement || (el.getRootNode && el.getRootNode().host);
      depth++;
    }

    return false;
  }
  
  localize(key, fallback = "") {
    return getTranslation(this.hass, key, fallback);
  }
  
  _runAction(entityId) {
    if (!this.hass || !entityId) return;
    const domain = entityId.split(".")[0];

    if (domain === "script") {
      // Scripts aanroepen via script.turn_on
      this.hass.callService("script", "turn_on", { entity_id: entityId });
    } else if (domain === "input_button") {
      // Input buttons gebruiken hun eigen domein
      this.hass.callService("input_button", "press", { entity_id: entityId });
    } else if (domain === "button") {
      // Fysieke / integratie buttons
      this.hass.callService("button", "press", { entity_id: entityId });
    } else {
      // Werkt prima voor input_boolean, switch, light, automation, etc.
      this.hass.callService("homeassistant", "toggle", { entity_id: entityId });
    }
  }

  static get styles() {
    return css`
      :host {
        display: none;
      }

      :host([popup-active]),
      :host([card-preview]),
      :host-context(.edit-mode),
      :host([edit-mode]),
      .edit-mode :host {
        display: block;
      }

      .edit-placeholder {
        display: none;
        padding: 12px;
        background: var(--card-background-color, #ffffff);
        border: 2px dashed var(--divider-color, #ccc);
        border-radius: 8px;
        text-align: center;
        color: var(--secondary-text-color, #666666);
        font-size: 0.85em;
        font-weight: bold;
      }

      :host-context(.edit-mode) .edit-placeholder,
      :host([edit-mode]) .edit-placeholder,
      .edit-mode .edit-placeholder {
        display: block;
      }

      .test-btn {
        margin-top: 8px;
        background: var(--primary-color, #03a9f4);
        color: #fff;
        border: none;
        padding: 4px 12px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 0.8em;
      }

      /* Animation for the auto-close progress bar */
      @keyframes shrinkBar {
        from {
          width: 100%;
        }
        to {
          width: 0%;
        }
      }

      .countdown-bar-container {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        width: 100%;
        margin: 0;
        height: 4px;
        background: rgba(0, 0, 0, 0.1);
        overflow: hidden;
        pointer-events: none;
      }
      
      .countdown-bar-container,
      .countdown-bar {
        pointer-events: none;
      }

      .countdown-bar {
        height: 100%;
        background: var(--primary-color, #03a9f4);
        width: 100%;
        animation-name: shrinkBar;
        animation-timing-function: linear;
        animation-fill-mode: forwards;
      }
      
      @media (max-width: 480px) {
        .button-section {
          grid-template-columns: 1fr;
        }
      }
      
      .button-section {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 6px;
        margin-top: 10px;
        margin-bottom: 10px;
        padding: 2px;
        background-color: transparent;
        position: relative;
        z-index: 2;
        min-height: 0;
      }
      
      .action-button {
        background: var(--primary-color, #03a9f4);
        color: #ffffff;
        border: none;
        padding: 5px 24px;
        border-radius: 6px;
        cursor: pointer;
        font-weight: bold;
        font-size: 1em;
        margin-top: 8px;
        display: flex;
        min-height: 50px;
        align-items: center;
        justify-content: center;
      }
      
      .camera-container {
        width: 100%;
        margin: 16px 0;
        border-radius: 8px;
        overflow: hidden;
        background: #000;
        contain: content;
        max-height: 50dvh;
        min-height: 0;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .camera-container ha-camera-stream {
        width: 90%;
        height: 90%;
        max-height: 50vh;
        display: block;
        object-fit: contain;
      }
      
      .popup-backdrop {
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        display: flex;
        opacity: 0.92;
        justify-content: center;
        align-items: center;
        z-index: 99999;
        backdrop-filter: blur(4px);
        padding: 16px;
        box-sizing: border-box;
      }

      .popup-modal {
        position: relative;
        padding: 24px;
        width: 92vw;
        max-height: 85dvh;
        overflow-x: hidden;
        overflow-y: hidden;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6);
        text-align: center;
        box-sizing: border-box;
      }

      .popup-modal--camera {
        max-width: 600px;
      }

      .popup-modal--default {
        max-width: 480px;
      }

      .popup-title {
        margin-top: 0;
        font-size: 1.4em;
        word-break: break-word;
      }

      .popup-text {
        opacity: 0.9;
        margin: 16px 0;
        font-size: 1.1em;
        line-height: 1.5;
        word-break: break-word;
      }

      .popup-status {
        opacity: 0.85;
        line-height: 1.5;
        margin: 20px 0;
        word-break: break-word;
      }

      .popup-status-value {
        font-size: 1.3em;
        font-weight: bold;
        display: inline-block;
        margin-top: 8px;
        word-break: break-word;
      }
      
      .popup-card-inline {
        position: relative;
        width: 75%;
        max-width: 100%;
        min-width: min(260px, 100%);
        margin: 12px auto;
        padding: 20px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
        text-align: center;
        box-sizing: border-box;
        word-break: break-word;
      }
      
      @media (max-width: 600px) {
        .popup-card-inline {
          width: 92%;
          padding: 14px;
        }
      }
    `;
  }

  setConfig(config) {
    if (!config) {
      throw new Error("Invalid configuration.");
    }
    this.config = {
      popup_title: "",
      popup_entity: "",
      trigger_entity: "",
      additional_action_01: "",
      additional_action_02: "",
      buttonTextAdd01: "Button #1",
      buttonTextAdd02: "Button #2",
      trigger: "",
      auto_close: 0,
      overlay_color: "rgba(0, 0, 0, 0.75)",
      bg_color: "var(--card-background-color, #ffffff)",
      text_color: "var(--primary-text-color, #000000)",
      button_bg_color: "var(--primary-color, #03a9f4)",
      button_txt_color: "#ffffff",
      font_family: "inherit",
      border_radius: "14px",
      ...config,
    };

    // Reset trigger-state bij een nieuwe/gewijzigde configuratie
    this._previousState = undefined;
    this._hasTriggered = false;
  }

  getCardSize() {
    return 0;
  }

  _normalizeState(state) {
    if (state === null || state === undefined) return "";
    
    const str = String(state).trim().toLowerCase();

    if (["on", "open", "opened", "aan", "active", "true", "home", "thuis"].includes(str)) {
      return "on";
    }

    if (["off", "close", "closed", "dicht", "uit", "inactive", "false", "not_home", "afwezig"].includes(str)) {
      return "off";
    }

    return str;
  }

  _getTranslatedState(entityObj) {
    if (!entityObj) return "Unknown";
    
    if (this.hass && typeof this.hass.formatEntityState === "function") {
      return this.hass.formatEntityState(entityObj);
    }

    const state = entityObj.state;
    const translations = {
      on: "On",
      off: "Off",
      open: "Open",
      closed: "Closed",
      home: "Home",
      not_home: "Away",
      unavailable: "Unavailable",
      unknown: "Unknown"
    };

    return translations[state?.toLowerCase()] || state;
  }
  
  _getConfigValue(key, defaultValue = null) {
    if (!this.config) return defaultValue;
    if (this.config[key] !== undefined) return this.config[key];

    for (const group of Object.values(this.config)) {
      if (typeof group === 'object' && group !== null && group[key] !== undefined) {
        return group[key];
      }
    }
    return defaultValue;
  }
  
  _clampNumber(value, min, max, fallback = min) {
    const num = Number(value);
    if (value === "" || value === null || value === undefined || Number.isNaN(num)) {
      return fallback;
    }
    return Math.min(Math.max(num, min), max);
  }
  
  _evaluateTrigger(state, configTrigger) {
    if (!configTrigger) return true;
    const clean = String(configTrigger).trim();
    
    const match = clean.match(/^(>|<|>=|<=|==|!=)?\s*(-?\d+(?:\.\d+)?)$/);
    if (match) {
      const op = match[1] || ">";
      const threshold = parseFloat(match[2]);
      const val = parseFloat(state);
      
      if (isNaN(val) || isNaN(threshold)) return false;
      
      switch (op) {
        case '>': return val > threshold;
        case '<': return val < threshold;
        case '>=': return val >= threshold;
        case '<=': return val <= threshold;
        case '==': return val === threshold;
        case '!=': return val !== threshold;
        default: return val > threshold;
      }
    }
    
    return this._normalizeState(state) === this._normalizeState(clean);
  }

  _evaluateTriggers() {
    const triggers = Array.isArray(this.config?.triggers)
      ? this.config.triggers.filter((item) => item && item.trigger_entity)
      : [];

    if (triggers.length === 0) return;

    if (!Array.isArray(this._triggerRuntime)) {
      this._triggerRuntime = [];
    }

    triggers.forEach((trg, idx) => {
      const entityId = trg.trigger_entity;
      const stateObj = this.hass.states[entityId];
      if (!stateObj) return;

      const currentState = stateObj.state;
      const targetRaw = String(trg.trigger_state ?? "").trim();

      if (!this._triggerRuntime[idx] || this._triggerRuntime[idx].entityId !== entityId) {
        this._triggerRuntime[idx] = {
          entityId,
          prevState: currentState,
          hasTriggered: targetRaw ? this._evaluateTrigger(currentState, targetRaw) : false,
        };
        return;
      }

      const runtime = this._triggerRuntime[idx];
      if (currentState !== runtime.prevState) {
        runtime.prevState = currentState;

        if (!targetRaw) {
          this._activeTrigger = trg;
          this.triggerPopup(trg.auto_close);
          return;
        }

        const isSatisfied = this._evaluateTrigger(currentState, targetRaw);
        if (isSatisfied) {
          if (!runtime.hasTriggered) {
            runtime.hasTriggered = true;
            this._activeTrigger = trg;
            this.triggerPopup(trg.auto_close);
          }
        } else {
          runtime.hasTriggered = false;
        }
      }
    });
  }

  willUpdate(changedProperties) {
    if (
      changedProperties.has("config") ||
      changedProperties.has("_showPopup")
    ) {
      const wantsCardPreview =
        Boolean(this.config?.show_card_preview) && !this._showPopup;
      if (this._showCardPreview !== wantsCardPreview) {
        this._showCardPreview = wantsCardPreview;
      }
    }

    if (
      !changedProperties.has("hass") &&
      !changedProperties.has("config") &&
      !changedProperties.has("_showPopup")
    ) {
      return;
    }
    if (!this.hass) return;

    this._evaluateTriggers();
  }

  _getAutoCloseSeconds() {
    const rawAutoClose = this._getConfigValue("auto_close", 0);
    const parsed = parseInt(rawAutoClose, 10);
    if (isNaN(parsed) || parsed <= 0) return 0;
    return Math.floor(this._clampNumber(rawAutoClose, 0, 120, 0));
  }

  triggerPopup(overrideAutoClose = null) {
    this._showPopup = true;

    if (this._checkTimerInterval) {
      clearInterval(this._checkTimerInterval);
      this._checkTimerInterval = null;
    }

    const rawOverride = Number(overrideAutoClose);
    const timeoutSec =
      !Number.isNaN(rawOverride) && rawOverride > 0
        ? Math.floor(this._clampNumber(rawOverride, 0, 120, 0))
        : 0;

    this._activeAutoCloseSec = timeoutSec;

    if (timeoutSec > 0) {
      this._closeTimestamp = Date.now() + timeoutSec * 1000;

      this._checkTimerInterval = setInterval(() => {
        if (Date.now() >= this._closeTimestamp) {
          this.closePopup();
        }
      }, 250);
    }
  }

  closePopup() {
    if (this._checkTimerInterval) {
      clearInterval(this._checkTimerInterval);
      this._checkTimerInterval = null;
    }
    this._activeAutoCloseSec = 0;
    this._showPopup = false;
  }

  closePopup() {
    if (this._checkTimerInterval) {
      clearInterval(this._checkTimerInterval);
      this._checkTimerInterval = null;
    }
    this._showPopup = false;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._checkTimerInterval) {
      clearInterval(this._checkTimerInterval);
      this._checkTimerInterval = null;
    }
  }

  render() {
  if (this._isInCardPicker()) {
    const popup_title = this.config?.popup_title || '';
    const previewText = this.config?.popup_text || 'Voorbeeld tekst of camerapreview';
    const borderRadius = this.config?.border_radius || '14px';

    // this is the render for the example image in the card picker //
    
    return html`
      <div style="
        background: rgba(0, 0, 0, 0.55);
        padding: 16px;
        border-radius: 12px;
        display: flex;
        justify-content: center;
        align-items: center;
      ">
        <div style="
          background: var(--card-background-color, #ffffff);
          color: var(--primary-text-color, #000000);
          border-radius: ${borderRadius};
          padding: 18px;
          width: 100%;
          max-width: 360px;
          text-align: center;
          box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
          box-sizing: border-box;
        ">
          <div style="font-weight: 700; font-size: 1.15em; margin-bottom: 8px;">
            ${popup_title}
          </div>
          <div style="
            background: #141414;
            color: #ffffff;
            border-radius: 8px;
            padding: 18px 12px;
            margin: 10px 0 14px;
            font-size: 0.92em;
          ">
            ${previewText}
          </div>
          <div style="
            display: inline-block;
            background: var(--primary-color, #03a9f4);
            color: #ffffff;
            padding: 6px 16px;
            border-radius: 6px;
            font-size: 0.85em;
            font-weight: 600;
          ">
            ${this.localize("button_close")}
          </div>
          <div style="
            height: 4px;
            background: rgba(3, 169, 244, 0.25);
            border-radius: 2px;
            margin-top: 12px;
            overflow: hidden;
          ">
            <div style="width: 65%; height: 100%; background: var(--primary-color, #03a9f4);"></div>
          </div>
        </div>
      </div>
    `;
    }
    
    //placeholder for editing mode //
    
    const triggers = Array.isArray(this.config?.triggers) ? this.config.triggers : [];

    const editPlaceholder = html`
      <div class="edit-placeholder">
        🔔 <strong>${this.config.popup_title || ""}</strong><br />
        ${triggers.length > 0
          ? triggers.map((trg, idx) => {
              const entityId = trg?.trigger_entity || "";
              const entityObj = entityId ? this.hass?.states?.[entityId] : null;
              const label =
                entityObj?.attributes?.friendly_name ||
                entityId ||
                "(No entity)";
              const stateText = trg?.trigger_state ? trg.trigger_state : "(No state)";
              return html`<div class="trigger-line"><small>#${idx + 1}: ${label} → ${stateText}</small></div>`;
            })
          : html`<small>No trigger selected</small>`}
        <button class="test-btn" @click=${() => this.triggerPopup()}>
          Example button
        </button>
      </div>
    `;
    
    const ExampleText = "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.";

    const TriggerEntityId = this._getConfigValue("trigger_entity");
    const TargetEntityId = this._getConfigValue("popup_entity");
    const Additional_action01_Id = this._getConfigValue("additional_action_01");
    const Additional_action02_Id = this._getConfigValue("additional_action_02");
    const popupTextRaw = this.config.popup_text ? this.config.popup_text.trim() : ExampleText;
    const popupText = sanitizeAndTruncateText(popupTextRaw, 250);
    const hideCloseButton = Boolean(this.config?.hide_close_button);

    const isCamera = TargetEntityId && TargetEntityId.startsWith("camera.");
    const autoCloseSec = this._showPopup
      ? this._activeAutoCloseSec
      : this._getAutoCloseSeconds();

    const overlayBg = this.config.overlay_color || "rgba(0, 0, 0, 0.75)";
    const cardBg = this.config.bg_color || "var(--card-background-color, #ffffff)";
    const textColor = this.config.text_color || "var(--primary-text-color, #000000)";
    const fontFamily = this.config.font_family || "inherit";
    const borderRadius = this.config.border_radius || "14px";
    const buttonBgColor = this.config.button_bg_color || "var(--primary-color, #03a9f4)";
    const buttonTxtColor = this.config.button_text_color || "#ffffff";

    const buttonTextAdd01Raw = this.config.button_text_action_01 || "";
    let buttonTextAdd01 = sanitizeAndTruncateText(buttonTextAdd01Raw, 15);

    const buttonTextAdd02Raw = this.config.button_text_action_02 || "";
    let buttonTextAdd02 = sanitizeAndTruncateText(buttonTextAdd02Raw, 15);

    const TriggerEntityObj = TriggerEntityId && this.hass ? this.hass.states[TriggerEntityId] : null;
    const TargetEntityObj = TargetEntityId && this.hass ? this.hass.states[TargetEntityId] : null;
    const Additional_action01_Obj = Additional_action01_Id && this.hass ? this.hass.states[Additional_action01_Id] : null;
    const Additional_action02_Obj = Additional_action02_Id && this.hass ? this.hass.states[Additional_action02_Id] : null;

    const friendlyNameAdd01 = Additional_action01_Obj?.attributes?.friendly_name || Additional_action01_Id;
    const friendlyNameAdd02 = Additional_action02_Obj?.attributes?.friendly_name || Additional_action02_Id;

    if (!buttonTextAdd01 || buttonTextAdd01.trim() === "") {
      buttonTextAdd01 = friendlyNameAdd01;
    }

    if (!buttonTextAdd02 || buttonTextAdd02.trim() === "") {
      buttonTextAdd02 = friendlyNameAdd02;
    }

    const visibleButtons = [
      !hideCloseButton,
      Boolean(Additional_action01_Id),
      Boolean(Additional_action02_Id),
    ].filter(Boolean);

    // Maximaal 2 kolommen, en minimaal 1 zodat het grid geldig blijft
    const repeat_frames = Math.min(Math.max(visibleButtons.length, 1), 3);

    let contentHtml = html``;

    if (isCamera) {
    contentHtml = html`
      <div style="margin: 16px 0; border-radius: 8px; overflow: hidden; background: #000; contain: content;">
        <ha-camera-stream
          .hass=${this.hass}
          .stateObj=${TargetEntityObj}
          streamType="live"
        ></ha-camera-stream>
      </div>
    `;
    } else if (popupText) {
    contentHtml = html`
      <p style="color: ${textColor}; opacity: 0.9; margin: 16px 0; font-size: 1.1em; line-height: 1.5; word-break: break-word;">
        ${popupText}
      </p>
    `;
    } else if (TargetEntityId) {
    const friendlyName = TargetEntityObj?.attributes?.friendly_name || TargetEntityId;
    const currentValue = this._getTranslatedState(TargetEntityObj);
    contentHtml = html`
      <p class="popup-status" style="color: ${textColor};">
        Status of <strong>${friendlyName}</strong>:
        <br />
        <span class="popup-status-value" style="color: ${textColor};">
          ${currentValue}
        </span>
      </p>
    `;
    } else {
    const friendlyName = TriggerEntityObj?.attributes?.friendly_name || TriggerEntityId || "Trigger";
    const currentValue = this._getTranslatedState(TriggerEntityObj);
    contentHtml = html`
      <p class="popup-status" style="color: ${textColor};">
        Status of <strong>${friendlyName}</strong>:
        <br />
        <span class="popup-status-value" style="color: var(--primary-color, #03a9f4);">
          ${currentValue}
        </span>
      </p>
    `;
    }

  let popupHtml = html``;
  if (this._showPopup) {
    popupHtml = html`
      <div
        class="popup-backdrop"
        style="
          background: ${overlayBg};
          font-family: ${fontFamily};
        "
        @click=${() => this.closePopup()}
      >
        <div
          class="popup-modal ${isCamera ? "popup-modal--camera" : "popup-modal--default"}"
          style="background: ${cardBg}; color: ${textColor}; border-radius: ${borderRadius}; --card-border-radius: ${borderRadius};"
          @click=${(e) => e.stopPropagation()}>
          <h3 class="popup-title" style="color: ${textColor};">
            ${this.config.popup_title}
          </h3>
            ${contentHtml}
          ${visibleButtons.length > 0 ? html`  
          <div 
            class="button-section"
            style="grid-template-columns: repeat(${repeat_frames}, 1fr); margin-bottom: ${autoCloseSec > 0 ? "6px" : "0px"};">
            ${!hideCloseButton ? html`
            <button
              type="button"
              class="action-button"
              style="background-color: ${buttonBgColor} !important; color: ${buttonTxtColor};"
              @click=${() => this.closePopup()}>
              ${this.localize("button_close")}
            </button>
            ` : ""}
            ${Additional_action01_Id ? html`
              <button
                type="button"
                class="action-button"
                style="background-color: ${buttonBgColor} !important; color: ${buttonTxtColor};"
                ?disabled=${!Additional_action01_Id}
                @click=${() => this._runAction(Additional_action01_Id)}>
                ${buttonTextAdd01}
              </button>
            ` : ""}
            ${Additional_action02_Id ? html`
              <button
                type="button"
                class="action-button"
                style="background-color: ${buttonBgColor} !important; color: ${buttonTxtColor};"
                ?disabled=${!Additional_action02_Id}
                @click=${() => this._runAction(Additional_action02_Id)}>
                ${buttonTextAdd02}
              </button>
            ` : ""}
          </div>
          ` : ""}
          ${autoCloseSec > 0 ? html`
            <div class="countdown-bar-container">
              <div
                class="countdown-bar"
                style="animation-duration: ${autoCloseSec}s; background-color: ${buttonBgColor} !important;">
              </div>
            </div>
          ` : ""}
        </div>
      </div>
    `;
  }

    // This the inline example on the right side when editing the configuration //
    
    let inlinePreviewHtml = html``;
    if (this._showCardPreview) {
      inlinePreviewHtml = html`
        <div
          class="popup-card-inline"
          style="
            background: ${cardBg};
            color: ${textColor};
            border-radius: ${borderRadius};
            font-family: ${fontFamily};
          "
        >
          <h3 class="popup-title" style="color: ${textColor};">
            ${this.config.popup_title || ""}
          </h3>

          ${contentHtml}
          ${visibleButtons.length > 0 ? html`
          <div
            class="button-section"
            style="grid-template-columns: repeat(${repeat_frames}, 1fr); margin-bottom: 0px;">
            ${!hideCloseButton ? html`
            <button
              type="button"
              class="action-button"
              style=" background-color: ${buttonBgColor} !important; color: ${buttonTxtColor};">
              ${this.localize("button_close")}
            </button>
            ` : ""}
            ${Additional_action01_Id ? html`
              <button
                type="button"
                class="action-button"
                style="background-color: ${buttonBgColor} !important; color: ${buttonTxtColor};">
                ${buttonTextAdd01}
              </button>
            ` : ""}
            ${Additional_action02_Id ? html`
              <button
                type="button"
                class="action-button"
                style="background-color: ${buttonBgColor} !important; color: ${buttonTxtColor};">
                ${buttonTextAdd02}
              </button>
            ` : ""}
          </div>
          ` : ""}
        </div>
      `;
    }

    return html`${editPlaceholder}${inlinePreviewHtml}${popupHtml}`;
  }
}

// ==========================================
// CHAPTER 3: THE UI-EDITOR CLASS
// ==========================================
class HvlPopupCardEditor extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      _config: { type: Object },
      _activeTab: { type: String },
    };
  }

  constructor() {
    super();
    this._activeTab = "popup";
    this._sliderObserver = null;
    this._editingIndex = null;
  }

  setConfig(config) {
    this._config = config;
  }

  _findElementDeep(id, root = document) {
    if (!root) return null;

    const elements = root.querySelectorAll ? root.querySelectorAll("*") : [];
    for (const el of elements) {
      if (el.id === id) return el;
      if (el.shadowRoot) {
        const found = this._findElementDeep(id, el.shadowRoot);
        if (found) return found;
      }
    }

    return null;
  }

  _toggleEdit(index) {
    this._editingIndex = this._editingIndex === index ? null : index;
  }

  _updateTrigger(index, key, value) {
    if (!this._config || value === undefined) return;

    const normalizedValue = key === "trigger_state" ? String(value) : value;
    const triggers = [...(this._config.triggers || [])];
    if (!triggers[index]) return;

    triggers[index] = {
      ...triggers[index],
      [key]: normalizedValue,
    };

    this._config = {
      ...this._config,
      triggers,
    };

    this._fireConfigChanged();
  }

  _addTrigger() {
    if (!this._config) return;
    const triggers = [
      ...(this._config.triggers || []),
      {
        trigger_entity: "",
        trigger_state: "",
        auto_close: this._config.auto_close || 0,
      },
    ];

    this._config = {
      ...this._config,
      triggers,
    };

    this._editingIndex = triggers.length - 1;
    this._fireConfigChanged();
  }

  _removeTrigger(index, ev) {
    ev.stopPropagation();
    if (!this._config) return;
    const triggers = [...(this._config.triggers || [])];
    triggers.splice(index, 1);

    this._config = {
      ...this._config,
      triggers,
    };

    if (this._editingIndex === index) {
      this._editingIndex = null;
    } else if (this._editingIndex > index) {
      this._editingIndex--;
    }

    this._fireConfigChanged();
  }

  _fireConfigChanged() {
    const event = new CustomEvent("config-changed", {
      detail: { config: this._config },
      bubbles: true,
      composed: true,
    });
    this.dispatchEvent(event);
  }
  
  localize(key, fallback = "") {
    return getTranslation(this.hass, key, fallback);
  }

  _renderTriggersSection() {
    const triggers = this._config?.triggers || [];
      
    return html`
      <div class="triggers-section" style="margin-top: 16px; margin-bottom: 16px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
          <strong>Triggers &amp; timers</strong>
          <button type="button" class="add-btn" @click=${() => this._addTrigger()}>
            ➕ Add Trigger
          </button>
        </div>

        ${triggers.map((item, index) => {
          const isOpen = this._editingIndex === index;
          
          const entityObj = item.trigger_entity ? this.hass?.states?.[item.trigger_entity] : null;
          const entityLabel =
            entityObj?.attributes?.friendly_name ||
            item.trigger_entity ||
            "(No entity)";
    
          return html`
            <div style="border: 1px solid var(--divider-color, #ccc); border-radius: 8px; padding: 10px; margin-bottom: 8px;">
              <div style="display: flex; justify-content: space-between; align-items: center; cursor: pointer;">
                <span>#${index + 1}: ${entityLabel} → ${item.trigger_state || "(No state)"}</span>
                <div class="sensor-actions" @click="${(e) => e.stopPropagation()}">
                  <button class="action-btn" @click="${() => this._toggleEdit(index)}" title="Edit">
                     ${isOpen ? '🔼' : '✏️'}
                  </button>
                  <button class="action-btn remove-btn" @click=${(ev) => this._removeTrigger(index, ev)} title="Delete">
                    🗑️ 
                  </button>
                </div>  
              </div>

              ${isOpen
                ? html`
                    <div style="display: grid; gap: 12px; margin-top: 12px;">
                      <ha-selector
                        .hass=${this.hass}
                        .selector=${{ entity: {} }}
                        .value=${item.trigger_entity || ""}
                        .label=${"Trigger entity"}
                        @value-changed=${(ev) => {
                          ev.stopPropagation();
                          this._updateTrigger(index, "trigger_entity", ev.detail?.value ?? "");
                        }}
                      ></ha-selector>

                      <ha-selector
                        .hass=${this.hass}
                        .selector=${{ text: {} }}
                        .value=${item.trigger_state || ""}
                        .label=${"Trigger state (bijv. open, on, > 20)"}
                        @value-changed=${(ev) => {
                          ev.stopPropagation();
                          console.log("value-changed trigger_state:", ev.detail?.value);
                          this._updateTrigger(index, "trigger_state", ev.detail?.value ?? "");
                        }}
                        @change=${(ev) => {
                          console.log("change trigger_state:", ev.target?.value);
                        }}
                      ></ha-selector>

                      <ha-selector
                        .hass=${this.hass}
                        .selector=${{ number: { min: 0, max: 120, unit_of_measurement: "sec" } }}
                        .value=${item.auto_close ?? 0}
                        .label=${"Auto-close (seconds, 0 = default)"}
                        @value-changed=${(ev) => {
                          ev.stopPropagation();
                          this._updateTrigger(index, "auto_close", ev.detail?.value ?? 0);
                        }}
                      ></ha-selector>
                    </div>
                  `
                : ""}
            </div>
          `;
        })}
      </div>
    `;
  }

  _attachSliderClass() {
    const slider =
      this._findElementDeep("slider", this.renderRoot) ||
      this._findElementDeep("slider", document);

    if (!slider) return false;

    if (!slider.classList.contains("add_padding")) {
      slider.classList.add("add_padding");
    }

    slider.style.setProperty("padding", "10px", "important");
    return true;
  }

  _watchForSlider() {
    if (this._attachSliderClass() || this._sliderObserver) return;

    this._sliderObserver = new MutationObserver(() => {
      if (this._attachSliderClass()) {
        this._sliderObserver.disconnect();
        this._sliderObserver = null;
      }
    });

    this._sliderObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  updated(changedProperties) {
    super.updated(changedProperties);
    this._watchForSlider();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._sliderObserver) {
      this._sliderObserver.disconnect();
      this._sliderObserver = null;
    }
  }

  _getGeneralSchema() {
    return [
      {
        name: "popup_title",
        label: this.localize("popup_title"),
        selector: { text: {} },
      },
      {
        name: "popup_entity",
        label: this.localize("popup_entity"),
        selector: { entity: {} },
      },
      {
        name: "popup_text",
        label: this.localize("popup_text"),
        selector: { text: {} },
      },
      {
        name: "hide_close_button",
        label: this.localize("hide_close_button"),
        selector: { boolean: {} },
      },
    ];
  }

  _getAdvancedSchema() {
    return [
      {
        name: "show_card_preview",
        label: this.localize("show_inline_card"),
        selector: { boolean: {} },
      },
      {
        name: "overlay_color",
        label: this.localize("overlay_color"),
        selector: { text: {} },
      },
      {
        name: "bg_color",
        label: this.localize("bg_color"),
        selector: { text: {} },
      },
      {
        name: "text_color",
        label: this.localize("text_color"),
        selector: { text: {} },
      },
      {
        name: "font_family",
        label: this.localize("font_family"),
        selector: {
          select: {
            options: [
              { value: "Arial, sans-serif", label: "Arial" },
              { value: "Helvetica, sans-serif", label: "Helvetica" },
              { value: "Verdana, sans-serif", label: "Verdana" },
              { value: "Trebuchet MS, sans-serif", label: "Trebuchet MS" },
              { value: "Tahoma, sans-serif", label: "Tahoma" },
              { value: "", label: "Inherit" },
            ],
            mode: "dropdown",
          },
        },
      },
      {
        name: "button_bg_color",
        label: this.localize("button_bg_color"),
        selector: { text: {} },
      },
      {
        name: "button_text_color",
        label: this.localize("button_text_color"),
        selector: { text: {} },
      },
      {
        name: "border_radius",
        label: this.localize("button_text_color"),
        selector: { text: {} },
      },
    ];
  }

  _getAdditonalSchema() {
    return [
      {
        name: "additional_action_01",
        label: this.localize("additional_action_01"),
        selector: {
          entity: {
            domain: ["button", "input_button", "switch", "script", "input_boolean"],
          },
        },
      },
      {
        name: "button_text_action_01",
        label: this.localize("button_text_action_01"),
        selector: { text: {} },
      },
      {
        name: "additional_action_02",
        label: this.localize("additional_action_02"),
        selector: {
          entity: {
            domain: ["button", "input_button", "switch", "script", "input_boolean"],
          },
        },
      },
      {
        name: "button_text_action_02",
        label: this.localize("button_text_action_02"),
        selector: { text: {} },
      },
    ];
  }

  static get styles() {
    return css`
      .tabs {
        display: flex;
        border-bottom: 1px solid var(--divider-color, #e0e0e0);
        margin-bottom: 16px;
      }

      .tab {
        padding: 10px 16px;
        cursor: pointer;
        background: none;
        border: 1px white;
        border-radius: 10px;
        border-bottom: 2px solid transparent;
        font-weight: 500;
        color: var(--secondary-text-color, #666);
        font-size: 0.95em;
        outline: none;
        transition: all 0.2s ease-in-out;
      }

      .tab.active {
        border-bottom-color: 0094FF !important;
        color: var(--primary-color, #03a9f4);
        font-weight: bold;
      }

      .tab:hover {
        color: var(--primary-text-color, #000);
      }

      ha-form {
        display: block;
      }

      .preview-container {
        margin-top: 20px;
        border: 1px solid var(--divider-color, #ccc);
        border-radius: 8px;
        padding: 12px;
        background: var(--card-background-color, #fafafa);
      }

      .preview-title {
        font-size: 0.85em;
        font-weight: bold;
        color: var(--secondary-text-color, #666);
        margin-bottom: 8px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
      }

      .preview-viewport {
        position: relative;
        height: 300px;
        border-radius: 6px;
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 1px dashed var(--divider-color, #ccc);
      }

      .preview-card {
        padding: 16px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
        text-align: center;
        width: 80%;
        max-width: 260px;
        box-sizing: border-box;
      }

      .preview-action-button {
        font-size: 0.7em;
        padding: 3px 8px;
        border-radius: 4px;
        display: flex;
        min-height: 25px;
        align-items: center;
        justify-content: center;
      }

      .preview-card-title {
        font-weight: bold;
        font-size: 0.9em;
        word-break: break-word;
      }

      .preview-camera-container {
        margin: 16px 0;
        border-radius: 8px;
        overflow: hidden;
        background: #000;
        contain: content;
      }

      .preview-status-text {
        font-size: 0.75em;
        opacity: 0.8;
        margin: 8px 0;
        word-break: break-word;
      }

      .preview-status-value {
        font-weight: bold;
        font-size: 1.1em;
      }

      .preview-button-container {
        display: grid;
        align-items: center;
        gap: 6px;
        margin-top: 10px;
        margin-bottom: 10px;
        padding: 2px;
        text-align: center;
        background-color: transparent;
      }
      
      .sensor-actions {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      
      .action-btn {
        background: none;
        border: none;
        cursor: pointer;
        font-size: 16px;
        padding: 4px;
        border-radius: 4px;
      }
      
      .action-btn:hover {
        background: rgba(0,0,0,0.05);
      }
      
      .remove-btn {
        color: var(--error-color, #FF0000);
      }
      
      .remove-btn:hover {
        color: #F44336;
      }

      .add-btn {
        background: var(--primary-color, #03a9f4);
        color: white;
        border: none;
        padding: 10px 16px;
        border-radius: 8px;
        font-weight: 500;
        cursor: pointer;
        align-self: flex-start;
      }

      .add-btn:hover {
        opacity: 0.9;
      }
    `;
  }

  render() {
    if (!this.hass || !this._config) return html``;

    const overlayBg = this._config.overlay_color || "rgba(0, 0, 0, 0.75)";
    const cardBg = this._config.bg_color || "var(--card-background-color, #ffffff)";
    const textColor = this._config.text_color || "var(--primary-text-color, #000000)";
    const fontFamily = this._config.font_family || "inherit";
    const borderRadius = this._config.border_radius || "14px";
    const buttonBgColor = this._config.button_bg_color || "var(--primary-color, #03a9f4)";
    const buttonTxtColor = this._config.button_text_color || "#ffffff";
    const hideCloseButton = Boolean(this._config?.hide_close_button);

    const previewEntityId = this._config.popup_entity;
    const previewEntityObj = previewEntityId ? this.hass.states[previewEntityId] : null;
    const isCameraEntity = previewEntityId && previewEntityId.startsWith("camera.");
    const Additional_action01_Id = this._config.additional_action_01;
    const Additional_action02_Id = this._config.additional_action_02;

    const buttonTextAdd01Raw = this._config.button_text_action_01 || "";
    let buttonTextAdd01 = sanitizeAndTruncateText(buttonTextAdd01Raw, 15);

    const buttonTextAdd02Raw = this._config.button_text_action_02 || "";
    let buttonTextAdd02 = sanitizeAndTruncateText(buttonTextAdd02Raw, 15);

    const Additional_action01_Obj = Additional_action01_Id ? this.hass.states[Additional_action01_Id] : null;
    const Additional_action02_Obj = Additional_action02_Id ? this.hass.states[Additional_action02_Id] : null;

    const friendlyNameAdd01 = Additional_action01_Obj?.attributes?.friendly_name || Additional_action01_Id;
    const friendlyNameAdd02 = Additional_action02_Obj?.attributes?.friendly_name || Additional_action02_Id;

    if (!buttonTextAdd01 || buttonTextAdd01.trim() === "") {
      buttonTextAdd01 = friendlyNameAdd01;
    }

    if (!buttonTextAdd02 || buttonTextAdd02.trim() === "") {
      buttonTextAdd02 = friendlyNameAdd02;
    }

    const visibleButtons = [
      !hideCloseButton,
      Boolean(Additional_action01_Id),
      Boolean(Additional_action02_Id),
    ].filter(Boolean);

    // Maximaal 2 kolommen, en minimaal 1 zodat het grid geldig blijft
    const repeat_frames = Math.min(Math.max(visibleButtons.length, 1), 3);

    let previewStatusText =
      "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.";
    if (this._config.popup_text) {
      previewStatusText = this._config.popup_text;
    } else {
      previewStatusText = sanitizeAndTruncateText(previewStatusText, 100);
    }

    if (isCameraEntity) {
      previewStatusText = "Camera view";
    }

    let tabContent = html``;

    if (this._activeTab === "popup") {
      tabContent = html`
        <ha-form
          .hass=${this.hass}
          .data=${this._config}
          .schema=${this._getGeneralSchema()}
          .computeLabel=${(schema) => schema.label}
          @value-changed=${this._valueChanged}
        ></ha-form>
      `;
    } else if (this._activeTab === "triggers") {
        tabContent = this._renderTriggersSection();
    } else if (this._activeTab === "appearance") {
      tabContent = html`
        <ha-form
          .hass=${this.hass}
          .data=${this._config}
          .schema=${this._getAdvancedSchema()}
          .computeLabel=${(schema) => schema.label}
          @value-changed=${this._valueChanged}
        ></ha-form>

        <div class="preview-container">
          <div class="preview-title">Live Preview</div>
          <div
            class="preview-viewport"
            style="background: ${overlayBg}; font-family:${fontFamily};"
          >
            <div
              class="preview-card"
              style="background: ${cardBg}; color: ${textColor}; border-radius: ${borderRadius};"
            >
              <div style="font-weight: bold; font-size: 0.9em; color: ${textColor}; word-break: break-word;">
                ${this._config.popup_title || ""}
              </div>

              ${isCameraEntity
                ? html`
                    <div class="preview-camera-container">
                      <ha-camera-stream
                        .hass=${this.hass}
                        .stateObj=${previewEntityObj}
                        streamType="live"
                      ></ha-camera-stream>
                    </div>
                  `
                : html`
                    <div class="preview-status-text">
                      <br />
                      <span class="preview-status-value" style="color: ${textColor};">
                        ${previewStatusText}
                      </span>
                    </div>
                  `}
              
              ${visibleButtons.length > 0 ? html`
              <div class="preview-button-container"
                style="grid-template-columns: repeat(${repeat_frames}, 1fr); color: ${buttonTxtColor};">
                ${!hideCloseButton ? html`
                <div class="preview-action-button" style="background: ${buttonBgColor};">
                  ${this.localize("button_close")}
                </div>
                `: ""}
                ${Additional_action01_Id ? html`
                <div class="preview-action-button" style="background: ${buttonBgColor};">
                  ${buttonTextAdd01}
                </div>
                `: ""}
                ${Additional_action02_Id ? html`
                <div class="preview-action-button" style="background: ${buttonBgColor};">
                  ${buttonTextAdd02}
                </div>
                `: ""}
              </div>
              `: ""}
            </div>
          </div>
        </div>
      `;
    } else if (this._activeTab === "actions") {
      tabContent = html`
        <ha-form
          .hass=${this.hass}
          .data=${this._config}
          .schema=${this._getAdditonalSchema()}
          .computeLabel=${(schema) => schema.label}
          @value-changed=${this._valueChanged}
        ></ha-form>
      `;
    } else if (this._activeTab === "help") {
      tabContent = html`
        <div style="font-size: 1.2em; line-height: 1.6; color: var(--primary-text-color, #333); padding: 10px;">
          <h4 style="margin-top: 0; color: var(--primary-color, #03a9f4);">📖 HVL Popup Card Documentation</h4>

          <p><strong>1. Display Popup (PopUp tab)</strong><br>
          - <strong>Popup Entity / Camera:</strong> Displays live camera stream or entity state (highest priority).<br>
          - <strong>Popup Text:</strong> Displays custom text when no camera/entity overrides it.<br>

          <p><strong>2. Triggers &amp; Thresholds (Triggers tab):</strong><br>
          - Add one or more triggers on the <em>triggers</em> tab. Each trigger has its own entity, state condition, and optional timeout:<br>
          - <em>Trigger state (e.g. on, off, open):</em> Triggers when the state changes to that value.(In case of buttons: Leave the trigger state field empty.)<br>
          - <em>Numbers (e.g. &gt; 20, &lt;= 15, == 22):</em> Activates when the numerical threshold is crossed.</p>

          <p><strong>3. Appearance (Appearance tab)</strong><br>
          - Change colors and/or fonts for the elements.<br>
          - Change border radius for the popup itself.</p>

          <p><strong>4. Additional actions/buttons (Actions tab)</strong><br>
          - Add up to two action buttons (e.g. open a door, toggle a switch, or trigger a script/button) alongside the close button.</p>
        </div>
      `;
    }

    return html`
      <div class="tabs">
        <button class="tab ${this._activeTab === "popup" ? "active" : ""}" @click=${() => this._switchTab("popup")}>${this.localize("tab_popup")}</button>
        <button class="tab ${this._activeTab === "triggers" ? "active" : ""}" @click=${() => this._switchTab("triggers")}>${this.localize("tab_triggers")}</button> 
        <button class="tab ${this._activeTab === "appearance" ? "active" : ""}" @click=${() => this._switchTab("appearance")}>${this.localize("tab_appearance")}</button>
        <button class="tab ${this._activeTab === "actions" ? "active" : ""}" @click=${() => this._switchTab("actions")}>${this.localize("tab_actions")}</button>
        <button class="tab ${this._activeTab === "help" ? "active" : ""}" @click=${() => this._switchTab("help")}>ℹ️ ${this.localize("tab_help")}</button>
      </div>

      ${tabContent}
    `;
  }

  _switchTab(tab) {
    this._activeTab = tab;
  }

  _valueChanged(ev) {
    if (!this._config || !this.hass) return;

    this._config = ev.detail.value;

    const event = new CustomEvent("config-changed", {
      detail: { config: this._config },
      bubbles: true,
      composed: true,
    });
    this.dispatchEvent(event);
  }
}

// ==========================================
// CHAPTER 4: DEFINITIVE REGISTRATION
// ==========================================
customElements.define("hvl-popup-card", HvlPopupCard);
customElements.define("hvl-popup-card-editor", HvlPopupCardEditor);