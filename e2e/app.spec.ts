/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { expect, test } from '@playwright/test';

async function createDmnFromPalette(page: import('@playwright/test').Page) {
  await page.keyboard.press('Control+k');
  const search = page.getByPlaceholder(/Search files, processes/);
  await expect(search).toBeVisible();
  await search.fill('New DMN decision table');
  await page.keyboard.press('Enter');
  await expect(page.getByText('DMN decision table', { exact: true })).toBeVisible();
}

test('loads the app and creates a DMN decision table from the command palette', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('header').getByText('FlowLens', { exact: true })).toBeVisible();
  await expect(page.getByText('Workflow Radar')).toBeVisible();

  await createDmnFromPalette(page);
  await expect(page.locator('table')).toBeVisible();
  await expect(page.locator('table thead')).toContainText('Inputs');
  await expect(page.locator('table thead')).toContainText('Outputs');
});

test('undo and redo a DMN rule edit', async ({ page }) => {
  await page.goto('/');
  await createDmnFromPalette(page);

  await page.locator('button').filter({ hasText: /^\s*Rule\s*$/ }).first().click();
  await page.waitForTimeout(900);

  const inputs = page.locator('table tbody input');
  await expect(inputs).toHaveCount(2);
  await inputs.first().fill('hello');
  await page.waitForTimeout(900);

  // Move focus out of the input so the app-level shortcut handles undo.
  await page.locator('header').getByText('FlowLens', { exact: true }).click();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(800);
  await expect(page.locator('table tbody input').first()).toHaveValue('');

  await page.keyboard.press('Control+Shift+z');
  await page.waitForTimeout(800);
  await expect(page.locator('table tbody input').first()).toHaveValue('hello');
});
