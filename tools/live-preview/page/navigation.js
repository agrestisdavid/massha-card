// Speakers is a sheet above a navigation view, not a valid default_tab.
export function previewNavigation(params) {
  const tab = params.get("tab");
  const panel = tab === "speakers" || params.get("panel") === "speakers" ? "speakers" : "";
  return { tab: tab === "speakers" || (!tab && panel) ? "discover" : tab || "now_playing", panel };
}

export async function openStartPanel(card, panel) {
  if (panel === "speakers") {
    await card.updateComplete; // openTab needs the mounted layout element
    card.openTab("speakers");
  }
}

export function previewPosition(card) {
  const layout = card.shadowRoot?.querySelector("massha-panel-layout");
  return { navigationView: card.panelNav ?? null, overlay: layout?.speakersOpen ? "speakers" : card.fullscreenOpen ? "now_playing" : null };
}
