import { parseArgs } from "node:util";
import { loadCatalogs } from "./catalogs.mjs";

try {
  const { values } = parseArgs({ options: { "require-all": { type: "boolean" } } });
  const { english, entries, missing, warnings, errors } = await loadCatalogs({ requireAll: values["require-all"] });
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
  for (const error of errors) console.error(`Error: ${error}`);
  if (missing.length && !values["require-all"]) console.log(`Not yet translated (${missing.length}): ${missing.join(", ")}`);
  console.log(`Checked ${entries.size + 1} catalogs against ${Object.keys(english).length} English keys: ${errors.length} errors, ${warnings.length} warnings.`);
  if (errors.length) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
