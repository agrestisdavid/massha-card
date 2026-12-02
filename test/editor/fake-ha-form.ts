// Imitates HA form properties and complete value-changed events. Register happy-dom before importing.

interface FakeFormField {
  name: string;
  type?: string;
  flatten?: boolean;
  expanded?: boolean;
  schema?: FakeFormField[];
  selector?: Record<string, unknown>;
}

export class FakeHaForm extends HTMLElement {
  declare computeLabel: ((schema: FakeFormField, data?: Record<string, unknown>) => string) | undefined;
  declare computeHelper: ((schema: FakeFormField) => string | undefined) | undefined;

  hass?: unknown;
  data: Record<string, unknown> = {};
  schema: FakeFormField[] = [];

  /** Simulates the user changing one field (top-level or inside a flattened section). */
  change(name: string, value: unknown): Record<string, unknown> {
    this.data = { ...this.data, [name]: value };
    this.dispatchEvent(new CustomEvent("value-changed", { detail: { value: this.data }, bubbles: true, composed: true }));
    return this.data;
  }

  private fieldTexts(compute: (field: FakeFormField) => string | undefined): Record<string, string | undefined> {
    const out: Record<string, string | undefined> = {};
    const walk = (fields: FakeFormField[]) => {
      for (const field of fields) {
        out[field.name] = compute(field);
        if (field.schema) walk(field.schema);
      }
    };
    walk(this.schema);
    return out;
  }

  labels() {
    return this.fieldTexts((field) => this.computeLabel?.(field, this.data));
  }

  helpers() {
    return this.fieldTexts((field) => this.computeHelper?.(field));
  }
}

export function defineFakeHaForm(): void {
  if (!customElements.get("ha-form")) customElements.define("ha-form", FakeHaForm);
}
