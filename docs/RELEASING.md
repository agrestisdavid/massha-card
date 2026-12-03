# Cutting a release

1. On a release branch, update `package.json` and `CARD_VERSION` in `src/massha-card.ts` to the same `X.Y.Z`; refresh the root metadata in `package-lock.json` (`npm install --package-lock-only`). Keep the package private: distribution is a GitHub Release, not an npm publish.
2. Add a `## [X.Y.Z] - YYYY-MM-DD` section to [CHANGELOG.md](../CHANGELOG.md). Write the notes for users: new features, fixes, compatibility and any steps they need to take. The workflow copies this section into the release.
3. With Node 24, run the checks from the repository root:

   ```sh
   npm ci
   npm run typecheck
   npm test
   npm run i18n:check -- --require-all
   npm run build
   npm run check:colors
   npm run check:private
   ```

   Both CI and the release workflow require all supported language catalogs after the tests.

   Check the mock preview, README images and `dist/massha-card.js`. Review screenshots visually: the privacy scan is not OCR and does not inspect binary metadata. See [Development](DEVELOPMENT.md) for the preview.
4. Commit, review and merge. On the exact commit to publish, run `node tools/check-private.mjs --ref HEAD`. Verify that the GitHub repository is public, has a description and topics, and has issues enabled for HACS validation.
5. Create and push the matching tag, substituting the actual version:

   ```sh
   git tag -a vX.Y.Z -m "Release X.Y.Z"
   git push origin vX.Y.Z
   ```

6. The release workflow checks the tag against `package.json`, tests and builds the tagged source, and attaches **`massha-card.js`** to the GitHub Release. Check the asset and notes on the release page. Marketplace/HACS can then pick up the published release for users who have added the repository; a tag alone is not a downloadable release. Do not commit `dist/` or publish an npm package.

## After publishing

- On the release page, confirm the tag `vX.Y.Z`, this version's changelog section as the notes, and the asset name **`massha-card.js`**.
- Download the asset and compare its SHA-256 with the locally built `dist/massha-card.js`. For a manual install, update the resource URL to `?v=X.Y.Z`; for Marketplace/HACS, confirm the new version is offered and install it.
- Re-run HACS validation after repository metadata changes.

## First release

The default branch contains no built JavaScript and is not offered for installation in HACS. HACS validation can only pass once the first GitHub Release includes `massha-card.js`. After publishing it, confirm that the asset has that exact name and downloads successfully, re-run HACS validation, and install the tagged release through Marketplace/HACS as a custom repository.

## Privacy check

`tools/check-private.mjs` checks tracked filenames and text in the working tree, or a single Git tree with `--ref <ref>`. Stage new files before checking the working tree. A clean run is silent. Findings identify the rule and location, not the matched content. Review each finding rather than allowing a file or directory wholesale.

The marker rule flags one or two capital letters followed by a hyphen and a number, including next to underscores or inside parentheses. It is an indicator, not complete detection: forms without a hyphen are not detected, and names starting with `--` are skipped as CSS custom properties or CLI flags. A technical identifier can also match by coincidence. Manually review the release tree even when the scan is clean; replace internal markers with technical descriptions.

Use invented fixtures and documentation IP addresses. A few tests of network behavior need other values; `test/release/allowed-test-values.tsv` lists those exact literals paired with exact test paths. It cannot exempt tokens or custom patterns. For local checks you can put additional regular expressions in the ignored `private/scan-patterns.txt` (one JavaScript regex source per line, no delimiters; blank lines and `#` comments are ignored). This local file is optional, even when scanning a ref. The command checks a snapshot, not Git history or untracked release assets.
