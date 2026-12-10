/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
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

  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await expect(page.getByText('Test decision table')).toBeVisible();
  await page.getByRole('button', { name: 'Evaluate' }).click();
  await expect(page.getByText(/No rule matched/)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).first().click();
});

test('drags a node from the palette onto the canvas', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: /Palette/ }).click();
  const item = page.locator('div[draggable="true"]').filter({ hasText: 'User Task' }).first();
  const canvas = page.locator('div[data-canvas-bg="true"]').first();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await item.dragTo(canvas, {
    targetPosition: { x: Math.round((box?.width ?? 800) * 0.65), y: Math.round((box?.height ?? 600) * 0.45) },
  });
  await expect(page.getByText('Added User Task')).toBeVisible();
});

test('saves a selected node as a reusable snippet', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByText('Senior Underwriter Review', { exact: true }).first().click();

  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Search files, processes/).fill('Save selected node as snippet');
  page.once('dialog', (dialog) => void dialog.accept('E2E task snippet'));
  await page.keyboard.press('Enter');

  await expect(page.getByText('My snippets')).toBeVisible();
  await expect(page.getByText('E2E task snippet', { exact: true })).toBeVisible();
});

test('opens the form designer and validates a preview', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByText('Senior Underwriter Review', { exact: true }).first().click();
  await page.waitForTimeout(500);

  await page.getByRole('button', { name: 'Designer' }).click();
  await expect(page.getByText('Form designer')).toBeVisible();
  await page.getByRole('button', { name: /Preview/ }).click();

  const dialog = page.locator('.fixed.inset-0').last();
  await dialog.locator('input[type="number"]').fill('100000');
  const textFields = dialog.locator('input:not([type="number"]):not([type="checkbox"])');
  if (await textFields.count()) {
    await textFields.nth(0).fill('APPROVED');
    if ((await textFields.count()) > 1) await textFields.nth(1).fill('Standard terms');
  }

  await page.getByRole('button', { name: 'Validate form' }).click();
  await expect(dialog.locator('pre')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
});

test('opens the dependency graph, reviews a deployment and exports a bundle', async ({ page }) => {
  await page.goto('/');

  await page.keyboard.press('Control+k');
  const search = page.getByPlaceholder(/Search files, processes/);
  await search.fill('Open dependency graph');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Project dependency graph')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Search files, processes/).fill('Flowable instances');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Flowable instances' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).first().click();

  const bpmnTab = page.locator('button:has-text("loan-underwriting.bpmn20.xml")').first();
  if (await bpmnTab.count()) await bpmnTab.click();
  await page.waitForTimeout(400);

  await page.getByRole('button', { name: /Deploy & Run/ }).click();
  await expect(page.getByText('Review deployment')).toBeVisible();
  await expect(page.getByText('Preflight passed')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Search files, processes/).fill('Export project bundle');
  const downloadPromise = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain('.zip');

  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Search files, processes/).fill('Deployment history');
  await page.keyboard.press('Enter');
  await expect(page.getByText('No deployments recorded yet')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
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
