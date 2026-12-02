// Verifies the waiting state, timeout and late registration of HA’s form in an isolated registry.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { assertSame } from "../components/same.ts";
import { MasshaCardEditor } from "../../src/editor/editor.ts";
import { fakeHass } from "../helpers/fixtures.ts";
import { defineFakeHaForm, type FakeHaForm } from "./fake-ha-form.ts";

const TYPE = "custom:massha-card";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("<massha-card-editor> without ha-form", () => {
  it("waits quietly, then shows a hint, and renders the form once ha-form appears", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    assert.equal(customElements.get("ha-form"), undefined);
    const hint = (el: MasshaCardEditor) => el.shadowRoot?.querySelector(".hint") ?? null;

    // Waiting: nothing visible yet, no empty form element.
    const el = document.createElement("massha-card-editor") as MasshaCardEditor;
    el.hass = fakeHass({ language: "de" });
    el.setConfig({ type: TYPE });
    document.body.append(el);
    await el.updateComplete;
    assertSame(el.shadowRoot!.querySelector("ha-form"), null);
    assertSame(hint(el), null);

    // An editor closed before its timeout keeps no timer running.
    const closed = document.createElement("massha-card-editor") as MasshaCardEditor;
    closed.setConfig({ type: TYPE });
    document.body.append(closed);
    closed.remove();

    // Reopening restarts the wait with the current timeout; after it the hint appears.
    el.remove();
    document.body.append(el);
    t.mock.timers.tick(MasshaCardEditor.formTimeoutMs);
    await Promise.all([el.updateComplete, closed.updateComplete]);
    assertSame(hint(closed), null, "closed editor: timer was cleared");
    assert.equal(hint(el)!.getAttribute("role"), "status");
    assert.match(hint(el)!.textContent!, /Code-Editor/);

    // English hint for English users.
    el.hass = fakeHass({ language: "en" });
    await el.updateComplete;
    assert.match(hint(el)!.textContent!, /code editor/);

    // ha-form gets registered later: the editor switches to the form.
    defineFakeHaForm();
    await customElements.whenDefined("ha-form");
    await el.updateComplete;
    assertSame(hint(el), null);
    const form = el.shadowRoot!.querySelector("ha-form") as FakeHaForm;
    assert.deepEqual(form.data, { type: TYPE, tabs: ["discover", "search", "library", "favorites", "radio", "audiobooks"], layout: "auto", home_path: "/" });
  });
});
