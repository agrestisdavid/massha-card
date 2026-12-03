// Load flat string literals without executing translator-supplied code.
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parse } from "acorn";
import { transform } from "esbuild";
import { intlLocale, languages, sparseLanguages } from "../../src/i18n/languages.ts";
import { catalogLayout } from "../../src/i18n/schema.ts";

export const englishFile = fileURLToPath(new URL("../../src/i18n/en.ts", import.meta.url));
export const localesDir = fileURLToPath(new URL("../../src/i18n/locales/", import.meta.url));
const sameTextAllowed = new Set(["Music Assistant", "Music Assistant (massha)", "Home Assistant", "{type} {name}"]);
const formCategories = code => new Intl.PluralRules(intlLocale(code)).resolvedOptions().pluralCategories;
const variantsFor = (families, code) => families.flatMap(key => formCategories(code).map(category => `${key}.${category}`));
const placeholders = value => [...new Set(value.match(/\{\w+\}/g) ?? [])].sort().join(" ");
const edges = value => [value.match(/^\s*/)[0], value.match(/\s*$/)[0]];

export async function readCatalog(file) {
  const source = await readFile(file, "utf8");
  const { code } = await transform(source, { loader: "ts", format: "esm", target: "es2022", treeShaking: false, sourcefile: file });
  const { body } = parse(code, { ecmaVersion: "latest", sourceType: "module" });
  const [decl, exp] = body;
  const first = decl?.declarations?.[0];
  const spec = exp?.specifiers?.[0];
  if (body.length !== 2 || decl.type !== "VariableDeclaration" || decl.declarations.length !== 1 ||
      first.init?.type !== "ObjectExpression" || exp.type !== "ExportNamedDeclaration" || exp.source ||
      exp.specifiers.length !== 1 || spec.local.name !== first.id.name || spec.exported.name !== "default") {
    throw new Error(`${file}: expected a single default export of a string dictionary`);
  }
  const entries = Object.create(null);
  for (const prop of first.init.properties) {
    const key = prop.key?.value ?? prop.key?.name;
    if (prop.type !== "Property" || prop.computed || prop.kind !== "init" || typeof key !== "string" ||
        prop.value.type !== "Literal" || typeof prop.value.value !== "string") {
      throw new Error(`${file}: expected plain string values and literal keys`);
    }
    if (Object.hasOwn(entries, key)) throw new Error(`${file}: duplicate key ${key}`);
    entries[key] = prop.value.value;
  }
  return entries;
}

export function validateCatalog(code, data, english) {
  const { textKeys, families } = catalogLayout(english);
  const variants = variantsFor(families, code);
  const allowed = new Set([...textKeys, ...variants]);
  // Sparse locales can skip a whole plural family, never individual forms of an override.
  const required = sparseLanguages.includes(code)
    ? variants.filter(key => {
      const family = key.slice(0, key.lastIndexOf("."));
      return variants.some(other => other.slice(0, other.lastIndexOf(".")) === family && Object.hasOwn(data, other));
    })
    : allowed;
  const errors = [], warnings = [];
  for (const key of required) if (!Object.hasOwn(data, key)) errors.push(`${code}: missing ${key}`);
  for (const [key, value] of Object.entries(data)) {
    const label = `${code}: ${key}`;
    if (!allowed.has(key)) {
      errors.push(`${label}: unknown key or unsupported plural category`);
      continue;
    }
    if (typeof value !== "string" || !value.trim()) {
      errors.push(`${label}: expected non-empty text`);
      continue;
    }
    const canonical = english[key] ?? english[`${key.slice(0, key.lastIndexOf("."))}.other`];
    if (canonical === undefined) continue; // An invalid English catalog will fail on the missing form.
    if (placeholders(value) !== placeholders(canonical)) errors.push(`${label}: expected placeholders ${placeholders(canonical) || "(none)"}`);
    if (edges(value).some((edge, index) => edge !== edges(canonical)[index])) errors.push(`${label}: leading/trailing whitespace changed`);
    if (code === "en") continue;
    if (value === canonical && !sameTextAllowed.has(value)) warnings.push(`${label}: same as English`);
    const len = [...value].length, sourceLen = [...canonical].length;
    if (len > sourceLen * 1.65 && len > sourceLen + 10) warnings.push(`${label}: ${len} chars vs ${sourceLen} in English`);
  }
  return { errors, warnings };
}

/** Stress test only: duplicate every English message without compressing away identical values. */
export function placeholderCatalog(code, english) {
  const { textKeys, families } = catalogLayout(english);
  return Object.fromEntries([...textKeys, ...variantsFor(families, code)].map(key => [
    key, english[key] ?? english[`${key.slice(0, key.lastIndexOf("."))}.other`],
  ]));
}

export async function loadCatalogs({ requireAll = false } = {}) {
  const english = await readCatalog(englishFile);
  const files = await readdir(localesDir);
  const entries = new Map();
  const errors = [], warnings = [], missing = [];
  const check = (code, data) => {
    const result = validateCatalog(code, data, english);
    errors.push(...result.errors);
    warnings.push(...result.warnings);
  };
  check("en", english);
  for (const file of files) {
    const code = file.slice(0, -3);
    if (!file.endsWith(".ts") || code === "en" || !languages.includes(code)) errors.push(`Unexpected locale file: ${file}`);
  }
  for (const code of languages) {
    if (code === "en") continue;
    if (!files.includes(`${code}.ts`)) {
      missing.push(code);
      continue;
    }
    const strings = await readCatalog(`${localesDir}${code}.ts`);
    check(code, strings);
    entries.set(code, strings);
  }
  if (missing.length && requireAll) errors.push(`Missing locales: ${missing.join(", ")}`);
  return { english, entries, missing, warnings, errors };
}
