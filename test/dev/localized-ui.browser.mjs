// Requires a built bundle and Chrome/Edge/Chromium: node --test test/dev/localized-ui.browser.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { withPreview } from "../../tools/browser/preview.mjs";

const rtlMedia = "عنوان تجريبي";
const cases = [
  { language: "en", media: rtlMedia, textDir: "rtl", status: "Ready", statusDir: "ltr" },
  { language: "de", media: rtlMedia, textDir: "rtl", status: "Bereit", statusDir: "ltr" },
  { language: "ar", media: "Synthetic title", textDir: "ltr", status: "جاهز", statusDir: "rtl" },
];

test("mixed-direction status follows the metadata's truncation side on all player surfaces", { timeout: 60_000 }, async () => {
  await withPreview({ stable: true }, async ({ open, errors }) => {
    for (const { language, media, textDir, status, statusDir } of cases) {
      const page = await open({ width: 1440, height: 900, stable: true, params: {
        lang: language, tab: "discover", queue: "full", height: "calc(100vh - 16px)", player: "media_player.living_room",
      } });
      try {
        const lines = await page.eval(`(async () => {
          const { card, fixtures, mock } = window.masshaPreview;
          const player = 'media_player.living_room';
          const original = fixtures.states[player];
          const title = ${JSON.stringify(media)};
          fixtures.states[player] = { ...original, state: 'idle', attributes: {
            ...original.attributes, media_title: title, media_artist: Array(30).fill(title).join(' '), media_album_name: title,
          } };
          mock.reset();
          const layout = card.shadowRoot.querySelector('massha-panel-layout');
          const query = selector => layout.shadowRoot.querySelector(selector)?.shadowRoot;
          const settle = async () => {
            for (let frame = 0; frame < 5; frame++) await new Promise(resolve => requestAnimationFrame(resolve));
          };
          const describe = line => {
            const status = line.querySelector('bdi');
            const css = getComputedStyle(line);
            return {
              text: line.textContent, direction: css.direction,
              ellipsizes: css.textOverflow === 'ellipsis' && line.scrollWidth > line.clientWidth,
              status: status?.textContent,
              statusDirection: status && getComputedStyle(status).direction,
            };
          };
          await settle();
          const bar = describe(query('massha-player-bar').querySelector('.sub'));
          if (query('massha-queue').querySelector('.now')) throw Error('Duplicate now-playing summary beside the player bar');
          card.openTab('speakers');
          await settle();
          const speakers = describe(card.pool.peek('speakers').shadowRoot.querySelector('.row.selected .status'));
          card.openTab('now_playing');
          await settle();
          const overlay = query('massha-now-playing-full');
          const full = describe(overlay.querySelector('.sub'));
          const queue = describe(overlay.querySelector('massha-queue').shadowRoot.querySelector('.now .sub'));
          return { bar, queue, speakers, full };
        })()`);
        for (const [surface, line] of Object.entries(lines)) {
          const label = `${language} ${surface}`;
          assert.ok(line.text.startsWith(`${status} · ${media}`), `${label}: status and media are both present (got ${line.text.slice(0, 60)})`);
          assert.equal(line.direction, textDir, `${label}: the media sets the line direction`);
          assert.ok(line.ellipsizes, `${label}: the long media line is truncated`);
          assert.equal(line.status, status, `${label}: only the status is isolated`);
          assert.equal(line.statusDirection, statusDir, `${label}: the status retains its own direction`);
        }
      } finally { await page.close(); }
    }
    assert.deepEqual(errors, []);
  });
});

test("Hungarian audiobook navigation fits both tablet widths", { timeout: 30_000 }, async () => {
  await withPreview({ stable: true }, async ({ open }) => {
    for (const width of [1024, 720]) {
      const page = await open({ width: width + 16, height: 768, stable: true, params: {
        lang: "hu", tab: "audiobooks", media: "radio,audiobooks", height: "calc(100vh - 16px)",
      } });
      try {
        const nav = await page.eval(`(() => {
          const layout = window.masshaPreview.card.shadowRoot.querySelector('massha-panel-layout');
          const label = layout.shadowRoot.querySelector('.side #nav-audiobooks .label');
          return {
            mode: layout.getAttribute('mode'), fits: label.clientWidth >= label.scrollWidth && label.clientWidth > 0,
            visible: label.textContent, heading: window.masshaPreview.card.pool.peek('audiobooks').shadowRoot.querySelector('h2').textContent.trim(),
          };
        })()`);
        assert.equal(nav.mode, "tablet");
        assert.ok(nav.fits, `${width} px: Hungarian audiobook navigation must fit`);
        assert.equal(nav.visible, "Hangkönyv");
        assert.equal(nav.heading, "Hangoskönyvek");
      } finally { await page.close(); }
    }
  });
});

test("the Arabic add-to-queue action fits on a phone", { timeout: 30_000 }, async () => {
  await withPreview({ stable: true }, async ({ open }) => {
    const page = await open({ width: 390, height: 844, stable: true, params: {
      lang: "ar", tab: "discover", height: "calc(100vh - 16px)",
    } });
    try {
      const item = await page.eval(`(async () => {
        const { card } = window.masshaPreview;
        const tiles = [...card.pool.peek('discover').shadowRoot.querySelectorAll('massha-media-tile')];
        tiles.map(tile => tile.shadowRoot.querySelector('button.more')).find(Boolean).click();
        await card.updateComplete;
        const host = card.shadowRoot.querySelector('massha-play-menu');
        await host.updateComplete;
        const menu = host.shadowRoot.querySelector('[role=menu]');
        const label = [...menu.querySelectorAll('button span')].find(el => el.textContent.startsWith('إضافة إلى'));
        const range = document.createRange();
        range.selectNodeContents(label);
        const box = range.getBoundingClientRect(), button = label.closest('button').getBoundingClientRect();
        return {
          text: label.textContent, width: box.width, lines: range.getClientRects().length,
          fits: box.left >= button.left && box.right <= button.right,
        };
      })()`);
      assert.equal(item.text, "إضافة إلى قائمة الانتظار");
      assert.ok(item.width > 0 && item.fits);
      assert.equal(item.lines, 1);
    } finally { await page.close(); }
  });
});
