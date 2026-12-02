import { expect, test } from "@playwright/test";
import { mockShoppingListApi } from "./apiMocks";

test("user can add, check, and clear shopping list items", async ({ page }) => {
  await mockShoppingListApi(page);
  await page.goto("/ShoppingList");

  await expect(
    page.getByRole("heading", { name: "Shopping List" }),
  ).toBeVisible();
  await expect(page.getByText("Tomatoes")).toBeVisible();

  await page.getByRole("button",{name:"＋ Add",exact:true}).click();
  await page.getByPlaceholder("e.g. Tomatoes").fill("Basil");
  await page.getByRole("dialog",{name:"Additional product"}).getByRole("button", { name: "Add",exact:true }).click();

  await expect(page.getByText("Basil")).toBeVisible();
  await expect(page.getByText("2 left")).toBeVisible();

  await page.getByRole("button",{name:"Manual list options",exact:true}).click();
  await page.getByLabel("Check all items").check();
  await expect(page.getByText("0 left")).toBeVisible();
  await expect(page.getByText("2 completed")).toBeVisible();

  await page.getByRole("button", { name: /clear checked/i }).click();
  await expect(page.getByText("Your shopping list is empty.")).toBeVisible();
});

test("user can import checked shopping items into the fridge after review", async ({ page }) => {
  await mockShoppingListApi(page);
  await page.goto("/ShoppingList");

  await page.getByLabel("Mark Tomatoes as bought").click();
  await page.getByRole("button", { name: "Finish shopping" }).click();

  await expect(
    page.getByRole("heading", { name: "What to add to the fridge?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add selected to fridge" }).click();

  await expect(page.getByText("Your shopping list is empty.")).toBeVisible();
});
