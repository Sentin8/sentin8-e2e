// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// UI-only Command Center journey. This file makes no direct backend calls.

import { test, expect } from '../../fixtures/index.js';
import { URLs } from '../../fixtures/testdata.js';
import {
  clickFlutterButton,
  typeFlutterField,
  waitForFlutterSemantics,
  waitForMainContent,
} from '../../fixtures/harness.js';
import { ensureSignedIn, getTestEnvId } from './_setup.js';
import type { BrowserContext, Page } from '@playwright/test';
import { join } from 'node:path';

test.describe('UI - Sentin8:Command shared client', () => {
  let context: BrowserContext;
  let page: Page;
  let envId: string;

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({
      baseURL: URLs.dash,
      ignoreHTTPSErrors: true,
      bypassCSP: true,
      storageState: join(process.cwd(), '.tmp', 'storage-state.json'),
    });
    page = await context.newPage();
    await ensureSignedIn(page, context);
    envId = getTestEnvId();
  });

  test.afterAll(async () => {
    await context.close();
  });

  test('an authenticated browser opens the target-bound command center', async () => {
    await page.goto(`${URLs.dash}/#/command?env=${envId}`, {
      waitUntil: 'domcontentloaded',
    });
    await waitForFlutterSemantics(page, 10_000);
    await waitForMainContent(page);
    await expect(page.getByText('Command Center', { exact: true })).toBeVisible();
    await expect(page.getByText('Session', { exact: true })).toBeVisible();
    await expect(page.getByText('Target', { exact: true })).toBeVisible();
    await expect(page.getByText('Initial blueprint', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Conversation ID')).toBeVisible();
    await expect(page.getByLabel('Model')).toBeVisible();

    await clickFlutterButton(page, 'Start', true);
    let id = '';
    const deadline = Date.now() + 5_000;
    while (!id && Date.now() < deadline) {
      id = await page.evaluate(
        () => window.localStorage.getItem('sentin8.command.conversation_id') ?? '',
      );
      if (!id) await page.waitForTimeout(200);
    }
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForFlutterSemantics(page, 10_000);
    await waitForMainContent(page);
    await typeFlutterField(page, 'Conversation ID', id);
    await clickFlutterButton(page, 'Resume', true);
    await expect(page.getByText('Accepted blueprint · revision 0')).toBeVisible();
  });
});
