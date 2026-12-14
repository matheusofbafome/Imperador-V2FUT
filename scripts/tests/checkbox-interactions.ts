import assert from "node:assert/strict";

type InputMode = "keyboard" | "touch";

async function assertState(page: any, checkbox: any, expected: string) {
  const element = await checkbox.elementHandle();
  const state = await page.waitForFunction(
    ({ node, value }: { node: HTMLElement; value: string }) =>
      node.getAttribute("aria-checked") === value,
    { node: element, value: expected },
  );
  await state.dispose();
}

export async function exerciseVisibleCheckboxes(
  page: any,
  screen: string,
  inputMode: InputMode,
  minimum = 1,
) {
  const checkboxes = page.getByRole("checkbox");
  const count = await checkboxes.count();
  let enabledCount = 0;
  let disabledCount = 0;

  for (let index = 0; index < count; index += 1) {
    const checkbox = checkboxes.nth(index);
    if (!(await checkbox.isVisible())) continue;

    const initialState = await checkbox.getAttribute("aria-checked");
    assert.ok(
      initialState === "true" || initialState === "false",
      `${screen}: checkbox ${index} has no boolean checked state.`,
    );

    if (await checkbox.isDisabled()) {
      disabledCount += 1;
      await checkbox.focus();
      assert.equal(
        await checkbox.evaluate(
          (element: HTMLElement) => document.activeElement === element,
        ),
        false,
        `${screen}: a disabled checkbox received keyboard focus.`,
      );
      await checkbox.evaluate((element: HTMLElement) => {
        element.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
        element.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: " ",
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      assert.equal(
        await checkbox.getAttribute("aria-checked"),
        initialState,
        `${screen}: a disabled checkbox changed state.`,
      );
      continue;
    }

    enabledCount += 1;
    assert.equal(
      await checkbox.evaluate((element: HTMLElement) => element.tabIndex),
      0,
      `${screen}: an enabled checkbox is not in the Tab order.`,
    );

    const labelledBy = await checkbox.getAttribute("aria-labelledby");
    const ariaLabel = await checkbox.getAttribute("aria-label");
    const label = labelledBy
      ? page.locator(`[id="${labelledBy.replaceAll('"', '\\"')}"]`)
      : checkbox.locator("xpath=ancestor::label[1]");
    assert.ok(
      labelledBy || ariaLabel || (await label.count()) > 0,
      `${screen}: checkbox ${index} has no accessible label.`,
    );
    const target =
      (await label.count()) > 0 && (await label.isVisible()) ? label : checkbox;
    const toggledState = initialState === "true" ? "false" : "true";

    if (inputMode === "touch") {
      await target.tap();
      await assertState(page, checkbox, toggledState);
      await target.tap();
      await assertState(page, checkbox, initialState);
      continue;
    }

    await target.click();
    await assertState(page, checkbox, toggledState);

    await checkbox.focus();
    await checkbox.press("Shift+Tab");
    await page.keyboard.press("Tab");
    assert.equal(
      await checkbox.evaluate(
        (element: HTMLElement) => document.activeElement === element,
      ),
      true,
      `${screen}: Tab navigation did not return to checkbox ${index}.`,
    );
    await page.keyboard.press("Space");
    await assertState(page, checkbox, initialState);
  }

  assert.ok(
    enabledCount + disabledCount >= minimum,
    `${screen}: expected at least ${minimum} visible checkbox(es), found ${enabledCount + disabledCount}.`,
  );
  console.log(
    `${screen}: checked ${enabledCount} enabled and ${disabledCount} disabled checkbox(es) with ${inputMode}.`,
  );
}
