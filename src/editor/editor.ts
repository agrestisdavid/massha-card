// Renders the card editor with HA’s localized form and emits cleaned configuration changes.
// Wait for lazy form registration before showing the code-editor fallback.

import { LitElement, css, html, nothing } from "lit";
import { isRecord } from "../core/values.ts";
import { t } from "../i18n/editor.ts";
import { setLocaleAttributes } from "../i18n/languages.ts";
import type { HomeAssistant } from "../types.ts";
import { cleanConfig, formData, sameValue, visibleTabs, type ConfigObject } from "./clean.ts";
import { buildSchema, fieldHelper, fieldLabel, schemaKey, type EditorField, type SchemaOptions } from "./schema.ts";
import { assertEditorConfig } from "./validate.ts";

export const EDITOR_TAG = "massha-card-editor";
const FORM_TAG = "ha-form";

type FormState = "waiting" | "ready" | "missing";

interface NamedSchema {
  name?: string;
}

export class MasshaCardEditor extends LitElement {
  static override properties = {
    hass: { attribute: false },
    _config: { state: true },
    _form: { state: true },
  };

  /** How long to wait for Home Assistant's <ha-form> before showing the hint (ms). */
  static formTimeoutMs = 3000;

  declare hass: HomeAssistant | undefined;
  declare _config: ConfigObject | undefined;
  declare _form: FormState;

  private timer: ReturnType<typeof setTimeout> | undefined;
  private waiting = false;
  private advancedExpanded: boolean | undefined;
  private schemaCache: { key: string; schema: EditorField[] } | undefined;
  private dataCache: { config: ConfigObject; data: ConfigObject } | undefined;

  constructor() {
    super();
    this._form = customElements.get(FORM_TAG) ? "ready" : "waiting";
  }

  /** Called by Home Assistant with the current card configuration. Throws when invalid. */
  setConfig(config: ConfigObject): void {
    assertEditorConfig(this.hass, config);
    this._config = config;
    this.advancedExpanded ??= [config.config_entry_id, config.panel_height].some(
      (value) => (typeof value === "string" && value.trim() !== "") || typeof value === "number",
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this._form !== "ready") this.waitForForm();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private waitForForm(): void {
    if (customElements.get(FORM_TAG)) {
      this._form = "ready";
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this._form !== "ready") this._form = "missing";
    }, MasshaCardEditor.formTimeoutMs);
    if (this.waiting) return;
    this.waiting = true;
    void customElements.whenDefined(FORM_TAG).then(() => {
      clearTimeout(this.timer);
      this.timer = undefined;
      this._form = "ready";
    });
  }

  private schema(config: ConfigObject): EditorField[] {
    const options: SchemaOptions = { tabs: visibleTabs(config), advancedExpanded: this.advancedExpanded };
    const key = schemaKey(this.hass, options);
    if (this.schemaCache?.key !== key) this.schemaCache = { key, schema: buildSchema(this.hass, options) };
    return this.schemaCache.schema;
  }

  private data(config: ConfigObject): ConfigObject {
    if (this.dataCache?.config !== config) this.dataCache = { config, data: formData(config) };
    return this.dataCache.data;
  }

  private readonly computeLabel = (schema: NamedSchema): string => fieldLabel(this.hass, schema?.name);

  private readonly computeHelper = (schema: NamedSchema): string | undefined => fieldHelper(this.hass, schema?.name);

  private onValueChanged(ev: CustomEvent<{ value?: unknown }>): void {
    ev.stopPropagation();
    const value = ev.detail?.value;
    if (!isRecord(value)) return;
    const next = cleanConfig(value);
    if (this._config && sameValue(next, this._config)) {
      // Nothing changed for the card (e.g. a clamped number): hand ha-form a fresh copy of the
      // clean values so it stops showing the raw input.
      this.dataCache = undefined;
      this.requestUpdate();
      return;
    }
    this._config = next;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: next }, bubbles: true, composed: true }));
  }

  protected override willUpdate(): void {
    setLocaleAttributes(this, this.hass);
  }

  protected override render() {
    const config = this._config;
    if (!config) return nothing;
    if (this._form === "missing") {
      return html`<p class="hint" role="status">${t(this.hass, "form.unavailable")}</p>`;
    }
    if (this._form !== "ready") return nothing;
    return html`<ha-form
      .hass=${this.hass}
      .data=${this.data(config)}
      .schema=${this.schema(config)}
      .computeLabel=${this.computeLabel}
      .computeHelper=${this.computeHelper}
      @value-changed=${this.onValueChanged}
    ></ha-form>`;
  }

  static override styles = css`
    :host {
      display: block;
    }
    .hint {
      margin: 0;
      padding: 8px 0;
      color: var(--secondary-text-color);
    }
  `;
}

if (!customElements.get(EDITOR_TAG)) customElements.define(EDITOR_TAG, MasshaCardEditor);

declare global {
  interface HTMLElementTagNameMap {
    "massha-card-editor": MasshaCardEditor;
  }
}
