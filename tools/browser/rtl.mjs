import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadCatalogs } from "../i18n/catalogs.mjs";

const helpers = `
  const card = window.masshaPreview.card;
  const layout = card.shadowRoot.querySelector('massha-panel-layout');
  const q = sel => layout.shadowRoot.querySelector(sel);
  const bar = q('massha-player-bar');
  const view = id => card.pool.peek(id)?.shadowRoot;
  const rect = element => element.getBoundingClientRect();
  const mirror = element => new DOMMatrix(getComputedStyle(element).transform).a === -1;
  const settle = async () => {
    for (let frame = 0; frame < 5; frame++) await new Promise(resolve => requestAnimationFrame(resolve));
  };
`;
const evaluate = (page, body) => page.eval(`(async () => { ${helpers} ${body} })()`);
const height = "calc(100vh - 16px)";

export async function rtlChecks({ open, out }) {
  const result = {};
  const wide = await open({ width: 1440, height: 900, reducedMotion: true, params: { lang: "AR", tab: "discover", queue: "full", data: "demo", height } });
  try {
    Object.assign(result, await evaluate(wide, `
      const side = q('.side'), content = q('.content'), queue = q('.queue');
      const player = bar.shadowRoot;
      const root = q('massha-queue').shadowRoot;
      const fold = root.querySelector('.earlier-toggle');
      const volume = player.querySelector('.volume-slider');
      const slider = volume.shadowRoot.querySelector('.slider');
      const thumb = volume.shadowRoot.querySelector('.thumb');
      const fill = volume.shadowRoot.querySelector('.fill');
      const box = rect(slider), ratio = Number(slider.style.getPropertyValue('--ratio'));
      window.__rtlSlider = slider;
      return {
        locale: card.lang === 'ar' && card.dir === 'rtl' && document.documentElement.dir === 'rtl'
          && document.querySelectorAll('#lang option').length === 65,
        columns: rect(queue).left < rect(content).left && rect(content).left < rect(side).left,
        dividers: getComputedStyle(side).borderLeftWidth === '1px' && getComputedStyle(queue).borderRightWidth === '1px',
        homeIcon: q('.home ha-icon').getAttribute('icon') === 'mdi:home' && !mirror(q('.home ha-icon')),
        queueDisclosure: Boolean(fold) && mirror(fold.querySelector('ha-icon')),
        queueMarker: getComputedStyle(root.querySelector('.row.current .row-body'), '::before').right === '0px',
        queueDirection: getComputedStyle(root.querySelector('.scroll')).direction === 'rtl',
        transportMirrored: rect(player.querySelector('.previous')).left > rect(player.querySelector('.next')).left &&
          mirror(player.querySelector('.previous ha-icon')) && mirror(player.querySelector('.next ha-icon')) &&
          !mirror(player.querySelector('.main ha-icon')),
        volumeThumb: Math.abs(rect(thumb).left + rect(thumb).width / 2 - (box.right - box.width * ratio)) < 1,
        volumeFill: Math.abs(rect(fill).right - box.right) < 1,
      };
    `));
    const point = await wide.eval(`(() => { const r = window.__rtlSlider.getBoundingClientRect(); return { x: r.right - r.width * 0.2, y: (r.bottom + r.top) / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await wide.send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
    Object.assign(result, await evaluate(wide, `
      const slider = window.__rtlSlider;
      await settle();
      const value = Number(slider.getAttribute('aria-valuenow'));
      const key = name => slider.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
      key('ArrowLeft');
      await settle();
      const left = Number(slider.getAttribute('aria-valuenow'));
      const bubble = slider.querySelector('.bubble'), thumb = slider.querySelector('.thumb');
      const bubbleCentered = Math.abs(rect(bubble).left + rect(bubble).width / 2 - (rect(thumb).left + rect(thumb).width / 2)) < 1;
      key('ArrowRight');
      await settle();
      slider.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }));
      const right = Number(slider.getAttribute('aria-valuenow'));
      return { sliderPointer: Math.abs(value - 20) <= 1, sliderHorizontalKeys: left > value && right < left, sliderBubble: bubbleCentered };
    `));
    const rowPoint = await evaluate(wide, `
      const rows = [...view('discover').querySelectorAll('.scroll-x')];
      const row = rows.find(row => row.scrollWidth > row.clientWidth + 40 && rect(row).bottom < innerHeight - 80);
      window.__rtlRow = row;
      const r = rect(row);
      return { x: r.left + 18, y: r.top + r.height / 3 };
    `);
    await wide.mouse(rowPoint.x, rowPoint.y);
    Object.assign(result, await evaluate(wide, `
      const row = window.__rtlRow, wrap = row.parentElement;
      const next = wrap.querySelector('.scroll-btn.next'), prev = wrap.querySelector('.scroll-btn.prev');
      const start = wrap.hasAttribute('at-start') && !prev.checkVisibility() && next.checkVisibility();
      const side = rect(next).left < rect(wrap).left + 10;
      const icon = mirror(next.querySelector('ha-icon'));
      const shelfForward = view('discover').querySelector('.show-all ha-icon');
      const tile = view('discover').querySelector('massha-media-tile').shadowRoot;
      const overflow = rect(tile.querySelector('.more')), title = rect(tile.querySelector('.name'));
      next.click();
      await settle();
      return {
        scrollArrows: start && row.scrollLeft < 0 && prev.checkVisibility(), scrollArrowSide: side, scrollArrowDirection: icon,
        shelfForwardChevron: mirror(shelfForward), tileMenuClearsTitle: overflow.right <= title.left + 1,
      };
    `));
    Object.assign(result, await evaluate(wide, `
      bar.shadowRoot.querySelector('button.speaker').click();
      await settle();
      const panel = q('.speakers'), sel = view('speakers').querySelector('.row.selected');
      const speakerHost = q('massha-speakers');
      const outline = getComputedStyle(sel, '::before');
      return {
        speakersPosition: Math.abs(rect(panel).left - rect(layout).left - 12) < 2,
        speakerSelectionMarker: outline.right === '0px' && outline.borderTopLeftRadius === '3px',
        speakersSliderDirection: getComputedStyle(speakerHost.shadowRoot.querySelector('massha-slider')).direction === 'rtl',
      };
    `));
    await wide.key("Escape");
    result.speakersEscape = await evaluate(wide, `return !q('.speakers') && bar.shadowRoot.activeElement === bar.shadowRoot.querySelector('.speaker');`);
    result.queueNumbers = await evaluate(wide, `
      window.masshaPreview.mock.setLanguage('fa');
      await settle();
      const root = q('massha-queue').shadowRoot;
      const row = [...root.querySelectorAll('[data-index]')].find(row => row.querySelector('.pos')?.textContent.trim());
      const expected = new Intl.NumberFormat('fa', { useGrouping: false }).format(Number(row.dataset.index) + 1);
      return row.querySelector('.pos').textContent.trim() === expected && card.lang === 'fa' && card.dir === 'rtl';
    `);
  } finally { await wide.close(); }

  const phone = await open({ width: 390, height: 844, reducedMotion: true, params: { lang: "ar", tab: "search", search: "demo", more: "1", height } });
  try {
    Object.assign(result, await evaluate(phone, `
      const search = view('search');
      const first = search.querySelector('.chip'), second = search.querySelectorAll('.chip')[1];
      const firstAtRight = rect(first).left > rect(second).left;
      const searchForward = mirror(search.querySelector('.show-all ha-icon'));
      first.focus();
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, composed: true }));
      const focus = search.activeElement === second;
      const lib = search.querySelector('.lib'), knob = lib.querySelector('.knob');
      const x = () => rect(knob).left + rect(knob).width / 2;
      const start = x();
      lib.click();
      await settle();
      const end = x();
      const discover = q('#nav-discover'), searchNav = q('#nav-search');
      const phoneOrder = rect(discover).left > rect(searchNav).left;
      q('#nav-library').click();
      await settle();
      const library = view('library');
      library.querySelector('.sort-btn').click();
      await settle();
      const menu = rect(library.querySelector('.menu')), content = rect(q('.content'));
      const album = window.masshaPreview.fixtures.library.album.items[0];
      const { normalizeItem } = await import('/src/api/normalize.ts');
      card.dispatchEvent(new CustomEvent('massha-open', { detail: { item: normalizeItem(album) }, bubbles: true, composed: true }));
      await settle();
      return {
        phoneOrder, chips: firstAtRight && focus, librarySwitch: end < start, searchForwardChevron: searchForward,
        sortContained: menu.left >= content.left && menu.right <= content.right,
        detailBackChevron: mirror(library.querySelector('.back ha-icon')),
      };
    `));
  } finally { await phone.close(); }

  const narrow = await open({ width: 850, height: 840, reducedMotion: true, params: { lang: "ar", tab: "discover", height } });
  try {
    Object.assign(result, await evaluate(narrow, `
      bar.shadowRoot.querySelector('.vol-toggle').click();
      await settle();
      const pop = rect(bar.shadowRoot.querySelector('.vol-pop')), frame = rect(bar);
      return { volumePopoverContained: pop.left >= frame.left && pop.right <= frame.right };
    `));
  } finally { await narrow.close(); }

  const idle = await open({ width: 1100, height: 820, params: { lang: "ar", player: "none", height } });
  try {
    const { english, entries } = await loadCatalogs();
    const key = "now-playing-full.no_player.text";
    const expected = entries.get("ar")?.[key] ?? english[key];
    const actual = await evaluate(idle, `return bar.shadowRoot.querySelector('.sub').textContent;`);
    result.playerBarHint = actual === expected;
  } finally { await idle.close(); }

  writeFileSync(join(out, "rtl.json"), JSON.stringify(result, null, 2) + "\n");
  return Object.entries(result).filter(([, passed]) => !passed).map(([name]) => `RTL: ${name}`);
}
