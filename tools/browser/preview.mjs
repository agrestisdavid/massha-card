import { existsSync } from "node:fs";
import { startServer } from "../../dev/server.mjs";
import { openPage, withBrowser } from "./session.mjs";

/** Only the local, fixture-backed pages; no credentials or real HA connection. */
export async function withPreview(options, run) {
  if (!existsSync(new URL("../../dist/massha-card.js", import.meta.url))) throw new Error("dist/massha-card.js missing: run npm run build");
  const { server, url } = await startServer({ port: 0 });
  try {
    return await withBrowser(options, cdp => run({
      errors: cdp.errors,
      open: ({ page = "preview", params, ...viewport }) => {
        const query = new URLSearchParams({ shot: "1", ...params });
        return openPage(cdp, `${url}/dev/${page}.html?${query}`, viewport);
      },
    }));
  } finally { server.close(); }
}
