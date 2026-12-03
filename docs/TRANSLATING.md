# Translating massha-card

The card follows Home Assistant's profile language. Most translations are machine-generated and reviewed. Corrections are welcome, especially for music terminology, natural phrasing and labels that do not fit.

## Add or correct a language

- Use the exact Home Assistant language code from [`src/i18n/languages.ts`](../src/i18n/languages.ts), including case in the filename. Add or edit only `src/i18n/locales/<code>.ts`, for example `pt-BR.ts`. The build discovers the file automatically; there is no separate registration step.
- Copy the keys from [`en.ts`](../src/i18n/en.ts). Use a flat object of literal strings and a type-only import, like [`de.ts`](../src/i18n/locales/de.ts). End the object with `satisfies CompleteLocale`. Preserve each key and the placeholders in braces (e.g. `{name}`); you can reorder placeholders in the sentence. Do not copy English punctuation if it is unnatural in your language. Keep product names, YAML settings and code examples intact.
- Read [`context.ts`](../src/i18n/context.ts) for where each string is used, what its placeholders mean and approximate lengths for tight labels. A type label on its own and the same type inside a sentence have separate keys. A notification and a short button caption may also need different phrasing.
- Run `npm run i18n:check`, `npm run typecheck` and `npm test`. The checker rejects missing and unknown keys in a supplied catalog, invalid plural forms, empty strings, changed placeholders and changes to leading or trailing whitespace. It warns about untranslated-looking text and unusually long strings. Warnings are a review aid, not errors. During translation, missing locale **files** are listed but allowed; `npm run i18n:check -- --require-all` requires the full set.

```ts
import type { RegionalLocale } from "../schema.ts";

export default {
  "common.tab.favorites": "Favourites",
} satisfies RegionalLocale;
```

This sparse example is valid for `en-GB`. Only `en-GB`, `es-419` and `gsw` may supply partial catalogs; see the full [British English example](../src/i18n/locales/en-GB.ts). Missing keys use their base (`en`, `es`, or `de` respectively). `pt-BR` and `sr-Latn` also have base-language fallbacks (`pt` and `sr`), but must provide complete catalogs. English is always last. A locale like `de-CH` resolves to `de`; a supported script tag such as `zh-Hant` takes precedence over the generic `zh` alias.

## Plurals and numbers

Keys such as `queue.short.one` and `queue.short.other` are variants of the same count message. Use **exactly** the cardinal categories for your code, not necessarily the two English ones. Check them with Node 24 or newer:

```sh
node -p 'new Intl.PluralRules("ar").resolvedOptions().pluralCategories'
```

For example, Arabic needs `zero`, `one`, `two`, `few`, `many` and `other`; Japanese needs only `other`. Keep `{count}` in each form. A sparse catalog may omit a whole plural family, but if it includes one form it must include all its forms. The card chooses the plural according to the grammar of the catalog supplying that message and formats numbers for the resolved locale. For the `pt` catalog, use `pt-PT` in `Intl`: Home Assistant calls Portuguese (Portugal) `pt`, but generic `pt` follows Brazilian plural rules (including `one` at zero). The `pt-BR` catalog uses `pt-BR`. Playback times keep their original `m:ss` format. `now-playing-full.repeat.one` names a playback mode, not a plural family.

## Preview and right-to-left layouts

Run `npm run preview`, then open `http://127.0.0.1:5173/dev/preview.html?lang=ar` (or choose any of the supported codes in the preview). `npm run screenshot -- --lang ar --sizes 1440x900,390x844 --height fill --card-width full` takes fixture-backed screenshots without Home Assistant. For shared screenshots, add `--stable 1`. Open `?scenario=player-queue-paged&lang=ar` (or add `--scenario player-queue-paged` to the screenshot command) to preview a long queue with the earlier tracks already unfolded.

Arabic (`ar`), Persian (`fa`), Hebrew (`he`) and Urdu (`ur`) use right-to-left layout. The card sets `lang` and `dir` on its own host, without changing Home Assistant's document attributes. Check both widths, look for clipped button labels, and try the chip rows, seek/volume sliders, queue and speakers panel. Skip-to-previous/next icons mirror with the transport order; the play symbol does not. In help text, prefer direction-neutral phrases such as “at the top of the card” for the home link. If you name the side, the link is on the right in RTL. Leave media titles and other content from Music Assistant to the server.
