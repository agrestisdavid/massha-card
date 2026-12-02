// Prints the editor fields as a Markdown table (labels and helper texts in de and en).
// Usage: node test/editor/print-fields.ts [de|en]...   (default: de en)

import { buildSchema, fieldHelper, fieldLabel, selectorFields, type EditorField } from "../../src/editor/schema.ts";

const languages = process.argv.slice(2).filter((arg) => arg === "de" || arg === "en");
const langs = languages.length > 0 ? languages : ["de", "en"];

function selectorText(selector: Record<string, unknown>): string {
  return Object.entries(selector)
    .map(([type, options]) => {
      const copy = { ...(options as Record<string, unknown>) };
      if (Array.isArray(copy.options)) copy.options = (copy.options as { value: string }[]).map((o) => o.value);
      return `${type} ${JSON.stringify(copy)}`;
    })
    .join("; ");
}

function sectionOf(schema: readonly EditorField[], name: string): string {
  const section = schema.find((f) => "type" in f && f.schema.some((s) => s.name === name));
  return section ? section.name : "";
}

for (const language of langs) {
  const hass = { locale: { language }, language };
  const schema = buildSchema(hass);
  const lines = [
    `### ${language}`,
    "",
    "| Key | Label | Selector | Section | Helper text |",
    "|---|---|---|---|---|",
  ];
  for (const field of selectorFields(schema)) {
    const section = sectionOf(schema, field.name);
    lines.push(
      `| \`${field.name}\` | ${fieldLabel(hass, field.name)} | \`${selectorText(field.selector)}\` | ${
        section ? fieldLabel(hass, section) : "–"
      } | ${fieldHelper(hass, field.name) ?? ""} |`,
    );
  }
  for (const field of schema) {
    if ("type" in field) lines.push("", `${fieldLabel(hass, field.name)}: ${fieldHelper(hass, field.name) ?? ""}`);
  }
  console.log(lines.join("\n") + "\n");
}
