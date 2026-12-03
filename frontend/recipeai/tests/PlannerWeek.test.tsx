import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import PlannerWeek from "../src/components/PlannerWeek";
import { LanguageProvider } from "../src/context/languageContext";
import { localDateInput, type PlanSlot } from "../src/lib/mealPlans";

// jsdom has no layout or scrolling; actual positioning is checked in the browser.
HTMLElement.prototype.scrollIntoView ??= () => {};

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const slots: PlanSlot[] = ["2026-11-30", "2026-12-01"].map((date, index) => ({
  id: `slot-${index}`, date, mealType: "LUNCH", servings: 2, skipped: false, locked: false,
  recipe: null, generationId: null, generationStatus: null, generationStartedAt: null,
}));

test("day navigation crosses month boundaries and preserves unfinished meal content", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 29, 12));
  const scroll = vi.fn();
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(scroll);
  render(<LanguageProvider initialLocale="en"><PlannerWeek planId="week" slots={slots} visible renderSlot={slot =>
    <input key={slot.id} aria-label={`Note ${slot.id}`} defaultValue="" />
  } /></LanguageProvider>);
  fireEvent.change(screen.getByLabelText("Note slot-0"), { target: { value: "Unfinished changes" } });
  const navigation = screen.getByRole("navigation", { name: "Days of the plan" });
  fireEvent.click(within(navigation).getByRole("button", { name: "Tuesday, December 1" }));
  expect(scroll).toHaveBeenCalledWith({ block: "start", behavior: "instant" });
  expect(screen.getByRole("heading", { name: "Tuesday, December 1" })).toHaveFocus();
  expect(screen.getByLabelText("Note slot-0")).toHaveValue("Unfinished changes");
  expect(screen.getByLabelText("Note slot-0")).not.toBeVisible();
  expect(screen.getByLabelText("Note slot-1")).toBeVisible();
  expect(within(navigation).getByRole("button", { name: "Tuesday, December 1" })).toHaveAttribute("aria-current", "date");
  expect(within(navigation).queryByRole("button", { name: "Today" })).not.toBeInTheDocument();
});

test("Today jumps to today's section and is available only when included in the plan", () => {
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  render(<LanguageProvider initialLocale="en"><PlannerWeek planId="current" slots={[{ ...slots[0], date: localDateInput() }]} visible renderSlot={() => null} /></LanguageProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Today" }));
  expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
});

test("returning from Shopping restores the week reading position", () => {
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  let position = 800;
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => position);
  const renderWeek = (visible: boolean) => <LanguageProvider initialLocale="en"><PlannerWeek planId="week" slots={slots} visible={visible} renderSlot={() => null} /></LanguageProvider>;
  const { rerender } = render(renderWeek(true));
  fireEvent.click(screen.getByRole("button", { name: "Tuesday, December 1" }));
  rerender(renderWeek(false));
  position = 0;
  rerender(renderWeek(true));
  expect(scrollTo).toHaveBeenCalledWith({ top: 800, behavior: "instant" });
});

test("a meal link selects its day and focuses the meal after the week mounts", () => {
  const scroll=vi.spyOn(HTMLElement.prototype,"scrollIntoView").mockImplementation(()=>{});
  const week=(visible:boolean)=><LanguageProvider initialLocale="en"><PlannerWeek planId="linked" slots={slots} visible={visible} focusSlotId="slot-1" renderSlot={slot=><article key={slot.id} id={`meal-slot-${slot.id}`}><button>{slot.id}</button></article>}/></LanguageProvider>;
  const {rerender}=render(week(true));
  expect(scroll).toHaveBeenCalledWith({block:"center",behavior:"instant"});
  expect(screen.getByRole('button',{name:'slot-1'})).toHaveFocus();
  expect(screen.getByRole('button',{name:'Tuesday, December 1'})).toHaveAttribute('aria-current','date');
  rerender(week(false));rerender(week(true));
  expect(scroll).toHaveBeenCalledOnce();
});
