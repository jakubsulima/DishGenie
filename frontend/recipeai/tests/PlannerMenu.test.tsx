import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import PlannerMenu from "../src/components/PlannerMenu";
import PlannerDisclosure from "../src/components/PlannerDisclosure";
import { LanguageProvider } from "../src/context/languageContext";

test("meal panel keeps disclosures open and restores focus after an action", () => {
  const apply = vi.fn();
  render(<LanguageProvider initialLocale="en"><PlannerMenu modal label="Meal options">
    <button type="button" disabled>Unavailable action</button>
    <PlannerDisclosure title="Servings and planning">
      <input aria-label="Draft" defaultValue="" />
      <button type="button" onClick={apply}>Apply</button>
    </PlannerDisclosure>
  </PlannerMenu></LanguageProvider>);
  const trigger = screen.getByRole("button", { name: "Meal options" });
  trigger.focus();
  fireEvent.click(trigger);
  const panel = screen.getByRole("dialog", { name: "Meal options" });
  fireEvent.click(within(panel).getByRole("button", { name: "Unavailable action" }));
  expect(panel).toBeVisible();
  fireEvent.click(within(panel).getByRole("button", { name: "Servings and planning" }));
  fireEvent.change(within(panel).getByLabelText("Draft"), { target: { value: "Keep this" } });
  expect(panel).toBeVisible();
  fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
  expect(trigger).toHaveFocus();
  expect(document.body.style.overflow).not.toBe("hidden");
  fireEvent.click(trigger);
  expect(within(panel).getByLabelText("Draft")).toHaveValue("Keep this");
  fireEvent.click(within(panel).getByRole("button", { name: "Apply" }));
  expect(apply).toHaveBeenCalledOnce();
  expect(panel).not.toBeVisible();
  expect(trigger).toHaveFocus();
});
