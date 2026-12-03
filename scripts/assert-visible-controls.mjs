import assert from "node:assert/strict";

export async function assertVisibleControlsAccessible(page, screenName) {
  const controls = await page.locator(
    'button:visible, a[href]:visible, input:visible, select:visible, textarea:visible, summary:visible, [role="button"]:visible, [role="link"]:visible, [role="tab"]:visible, [role="checkbox"]:visible, [role="radio"]:visible, [role="switch"]:visible, [role="menuitem"]:visible, [role="option"]:visible'
  ).evaluateAll(elements => elements.map(element => {
    const labelledBy = (element.getAttribute("aria-labelledby") ?? "")
      .split(/\\s+/)
      .filter(Boolean)
      .map(id => document.getElementById(id)?.textContent ?? "")
      .join(" ")
      .trim();
    const labels = Array.from(element.labels ?? [])
      .map(label => label.textContent ?? "")
      .join(" ")
      .trim();
    const parentLabel = element.closest("label")?.textContent?.trim() ?? "";
    const name = [
      element.getAttribute("aria-label") ?? "",
      labelledBy,
      labels,
      parentLabel,
      element.innerText ?? "",
      element.textContent ?? "",
      element.getAttribute("placeholder") ?? "",
      element.getAttribute("title") ?? "",
      element.getAttribute("alt") ?? "",
      element.getAttribute("value") ?? "",
    ].map(value => value.trim()).find(Boolean) ?? "";
    return {
      tag: element.tagName.toLowerCase(),
      type: element.getAttribute("type") ?? "",
      role: element.getAttribute("role") ?? "",
      name: name.replace(/\\s+/g, " ").trim(),
      disabled: element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true",
      ariaCurrent: element.getAttribute("aria-current") ?? undefined,
      ariaExpanded: element.getAttribute("aria-expanded") ?? undefined,
      ariaSelected: element.getAttribute("aria-selected") ?? undefined,
      checked: typeof element.checked === "boolean" ? element.checked : undefined,
    };
  }));
  const missing = controls.filter(control => !control.name);
  assert.deepEqual(missing, [], screenName + " has visible controls without accessible names");
  console.log("[visible-control-audit]", screenName + ":", controls.length, "controls named");
  console.log("[visible-control-inventory]", screenName, JSON.stringify(controls));
  return controls;
}

export async function exerciseVisibleDisclosureControls(page, screenName) {
  const summaries = page.locator("summary:visible");
  const count = await summaries.count();
  for (let index = count - 1; index >= 0; index -= 1) {
    const summary = summaries.nth(index);
    if (!(await summary.isVisible())) continue;
    const details = summary.locator("xpath=..");
    const before = await details.evaluate(element => element.open);
    await summary.click();
    const opened = await details.evaluate(element => element.open);
    assert.notEqual(opened, before, screenName + " disclosure did not toggle: " + (await summary.innerText()));
    await summary.click();
    const restored = await details.evaluate(element => element.open);
    assert.equal(restored, before, screenName + " disclosure did not restore its prior state");
  }
  console.log("[visible-control-audit]", screenName + ":", count, "disclosure controls toggled and restored");
}
