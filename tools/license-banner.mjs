import { readFileSync } from "node:fs";
import { join } from "node:path";

// The release is distributed as a single JS file. Keep both licenses in its leading comment.
export function readLicenseBanner(root) {
  const notices = ["LICENSE", "THIRD_PARTY_NOTICES.md"].map(file => {
    const text = readFileSync(join(root, file), "utf8");
    if (text.includes("*/")) throw new Error(`Cannot build license banner: ${file} contains the closing comment sequence */`);
    return text.trim();
  });
  return `/*!\n${notices.join("\n\n")}\n*/`;
}
