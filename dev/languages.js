import { directionOf, languages, resolveLanguage } from "/src/i18n/languages.ts";

export function previewLanguage(code) {
  const language = resolveLanguage(code ?? "de");
  document.documentElement.lang = language;
  document.documentElement.dir = directionOf(language);
  return language;
}

export function populateLanguages(select, language) {
  for (const code of languages) {
    select.add(new Option(code === "de" ? "Deutsch" : code === "en" ? "English" : code, code));
  }
  select.value = language;
}
