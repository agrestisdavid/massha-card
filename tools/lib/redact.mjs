// Secret scrubbing: every text that leaves the Node process (HTTP bodies, SSE events, log
// lines, console output) passes through a scrubber that replaces the long-lived token.

const REDACTED = "[redacted]";

/** Returns text => text with every secret (non-empty strings only) replaced. */
export function createScrubber(secrets) {
  const list = [...new Set(secrets.filter(s => typeof s === "string" && s.length > 0))].sort((a, b) => b.length - a.length);
  if (list.length === 0) return (text) => String(text);
  return (text) => {
    let out = String(text);
    for (const secret of list) out = out.split(secret).join(REDACTED);
    return out;
  };
}

/** JSON.stringify followed by the scrubber. */
export function safeJson(value, scrub) {
  return scrub(JSON.stringify(value ?? null));
}
