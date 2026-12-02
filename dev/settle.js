const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The dev server never answers this URL: covers stay in their loading state. */
const HOLD_IMAGE = "/dev/hold-image";

async function waitForStable(root) {
  const pending = [];
  const walk = (node) => {
    if (node.updateComplete) pending.push(node.updateComplete);
    for (const child of node.children ?? []) walk(child);
    if (node.shadowRoot) walk(node.shadowRoot);
  };
  for (let round = 0; round < 3; round++) {
    pending.length = 0;
    walk(root);
    await Promise.all(pending);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }
  await document.fonts?.ready;
  const images = [];
  const collect = (node) => {
    if (node.tagName === "IMG" && !node.complete && !node.src.includes(HOLD_IMAGE)) {
      images.push(
        new Promise((r) => {
          node.addEventListener("load", r, { once: true });
          node.addEventListener("error", r, { once: true });
        }),
      );
    }
    if (node.shadowRoot) node.shadowRoot.querySelectorAll("*").forEach(collect);
  };
  collect(root);
  root.shadowRoot?.querySelectorAll("*").forEach(collect);
  await Promise.race([Promise.all(images), sleep(1500)]);
}

/** Waits until the mock has answered every call and the card has rendered the answers. */
export async function settle(card, mock, loading = false) {
  for (let round = 0; round < 100; round++) {
    await waitForStable(card);
    if (loading || mock.pending === 0) {
      await sleep(30);
      if (loading || mock.pending === 0) break;
    }
    await sleep(40);
  }
  await waitForStable(card);
  // Covers fade in after `load` (160 ms).
  await sleep(220);
}
