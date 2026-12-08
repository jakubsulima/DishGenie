import { expect, test } from '@playwright/test';
import { mockShoppingListApi } from './apiMocks';

test('manual products can be added, edited and removed', async ({ page }) => {
  await mockShoppingListApi(page);
  await page.goto('/ShoppingList');
  await expect(page.getByRole('heading', { name: 'Shopping list', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Tomatoes', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '＋ Add product', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Add product', exact: true });
  await editor.getByLabel('Name', { exact: true }).fill('Basil');
  await editor.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('2 left', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit Basil', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Edit product', exact: true });
  await edit.getByLabel('Name', { exact: true }).fill('Fresh basil');
  await edit.getByLabel('Amount (optional)', { exact: true }).fill('2');
  await edit.getByLabel('Unit', { exact: true }).fill('pcs');
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Fresh basil', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit Fresh basil', exact: true }).click();
  await edit.getByRole('button', { name: 'Remove product', exact: true }).click();
  await expect(page.getByText('1 left', { exact: true })).toBeVisible();
});

test('checking products persists without a shopping session or fridge write', async ({ page }) => {
  await mockShoppingListApi(page);
  const writes: string[] = [];
  page.on('request', request => { if (request.method() === 'POST' && /shopping-trips|fridge/.test(request.url())) writes.push(request.url()); });
  await page.goto('/ShoppingList');
  await page.getByRole('checkbox', { name: 'Tomatoes', exact: true }).click();
  await expect(page.getByText('0 left', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Tomatoes', exact: true })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'Tomatoes', exact: true }).click();
  await page.reload();
  await page.locator('summary').filter({ hasText: /Checked items/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Tomatoes', exact: true })).toBeChecked();
  await expect(page.getByRole('button', { name: /Start shopping|Finish shopping|Prices/ })).toHaveCount(0);
  expect(writes).toEqual([]);
});
