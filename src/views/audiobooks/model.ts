// Audiobook shelf definitions. Library order provides recent listening, not chapter progress.

import type { ShelfDef } from "../shelves/shelf.ts";

export const CONTINUE_LIMIT = 8;
export const PAGE_LIMIT = 30;

export const AUDIOBOOK_SHELVES = [
  { id: "continue", view: "tiles", requests: [{ mediaType: "audiobook", orderBy: "last_played_desc", limit: CONTINUE_LIMIT }] },
  { id: "all", view: "grid", requests: [{ mediaType: "audiobook", orderBy: "sort_name", limit: PAGE_LIMIT }], paged: true },
] as const satisfies readonly ShelfDef[];

export type AudiobookShelfId = (typeof AUDIOBOOK_SHELVES)[number]["id"];
