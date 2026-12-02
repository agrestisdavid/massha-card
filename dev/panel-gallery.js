import { settle } from "./settle.js";

export function prepareGallery(fixtures, params) {
  if (params.get("names") === "long") {
    fixtures.states["media_player.living_room"].attributes.friendly_name = "Wohnzimmer Süd";
    fixtures.states["media_player.office"].attributes.friendly_name = "Arbeitszimmer";
  }
  const count = Number(params.get("long"));
  if (Number.isSafeInteger(count) && count > 0) {
    if (count > 10000) throw new Error("long must not exceed 10000 queue items");
    const queue = fixtures.queueFull["media_player.living_room"];
    queue.queue_items = Array.from({ length: count }, (_, i) => ({
      ...queue.queue_items[i % queue.queue_items.length], queue_item_id: "queue-long-" + i,
    }));
    queue.items = count;
  }
}

export async function showBars({ stage, register, params, mock }) {
  const variant = params.get("variant") === "mini" ? "mini" : "bar";
  const cases = [
    ["Playing", "living_room"], ["Paused · shuffle on", "office"], ["Ready with last track", "studio"],
    ...(variant === "bar" ? [["Speakers open", "living_room", true]] : []),
    ["Nothing playing", "kitchen"], ["Unavailable", "bedroom"],
    ...(variant === "mini" ? [["No speaker"], ["AirPlay without a queue", "patio"]] : []),
  ];
  for (const [label, player, speakersOpen] of cases) {
    const title = document.createElement("h2");
    title.textContent = label;
    const frame = document.createElement("ha-card");
    frame.className = "bar-frame";
    const bar = register("massha-player-bar", { playerId: player && "media_player." + player, variant, speakersOpen: !!speakersOpen });
    bar.addEventListener("massha-speakers", ev => { bar.speakersOpen = ev.detail?.open ?? !bar.speakersOpen; });
    frame.append(bar);
    stage.append(title, frame);
  }
  if (params.get("volume") === "open") {
    await settle(stage, mock);
    stage.querySelector("massha-player-bar").openVolume();
  }
}

export async function showQueue({ stage, register, params, mock, fixtures }) {
  const frame = document.createElement("ha-card");
  frame.className = "queue-frame";
  const height = params.get("height");
  if (height) frame.style.height = /^\d+$/.test(height) ? height + "px" : height;
  const queue = register("massha-queue", { playerId: params.get("player") ?? "media_player.living_room" });
  frame.append(queue);
  stage.append(frame);
  const controls = document.querySelector(".controls");
  for (const [label, action] of [
    ["Reset", () => mock.reset()], ["Next", () => queue.api.next(queue.playerId)],
    ["Append track", () => queue.api.playMedia(queue.playerId, fixtures.search.tracks[2].uri, { enqueue: "add" })],
  ]) {
    const button = document.createElement("button");
    button.textContent = label;
    button.addEventListener("click", action);
    controls.append(button);
  }
  await settle(queue, mock);
  const root = queue.shadowRoot;
  if (params.get("expanded") === "1") {
    root.querySelector(".earlier-toggle")?.click();
    await settle(queue, mock);
  }
  const scroll = Number(params.get("scroll"));
  for (let round = 0; scroll > 0 && round < 12; round++) {
    const scroller = root.querySelector(".scroll");
    if (!scroller) break;
    scroller.scrollTop = scroll;
    await settle(queue, mock);
    if (scroller.scrollTop >= scroll - 1) break;
  }
  const focus = Number(params.get("focus"));
  if (focus > 0) await queue.focusRow(focus - 1);
}
