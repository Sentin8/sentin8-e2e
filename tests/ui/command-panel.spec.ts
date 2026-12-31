// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/ui/command-panel.spec.ts - the persistent Command Center panel
// (dash DESIGN.md §5.1). Every environment-scoped page carries a collapsible
// AI chat on the right edge; this spec proves it is present, opens, and
// resolves the fleet's active chat model so an operator can build by chatting.
//
// UI-only per AGENTS.md: a real browser on a real Dash page, no direct SQL,
// no direct backend, no auth bypass. The model-dependent assertion keeps
// invariant 15's honest skip when no active chat model is enrolled.

import { test, expect } from '../../fixtures/index.js';
import { URLs } from '../../fixtures/testdata.js';
import {
  clickFlutterButton,
  waitForFlutterSemantics,
  waitForMainContent,
} from '../../fixtures/harness.js';
import { ensureSignedIn, getTestEnvId } from './_setup.js';
import type { BrowserContext, Page } from '@playwright/test';
import { join } from 'node:path';

test.describe('UI - Command Center panel (build by chatting on any page)', () => {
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

  test(
    'the Command Center panel is present on an environment page and opens to the chat',
    {
      annotation: {
        type: 'subtitle',
        description:
          'An operator working on an environment should be able to build by chatting with AI from the page they are on, not only from the separate Command Center route.',
      },
    },
    async () => {
      // Open an env-scoped page that is NOT the Command Center - the panel must
      // follow the operator across the shell. `/home?env=<id>` is the env home
      // page and renders inside DashShell (where the panel lives).
      await page.goto(`${URLs.dash}/#/home?env=${envId}`, {
        waitUntil: 'domcontentloaded',
      });
      await waitForFlutterSemantics(page, 10_000);
      await waitForMainContent(page);

      // The panel is OPEN by default (DESIGN.md §5.1): an operator sees the
      // AI chat on the right without discovering a hidden control first.
      await expect(page.getByText('Command Center', { exact: true })).toBeVisible();
      await expect(
        page.getByText('Ask the fleet model to change this environment.'),
      ).toBeVisible();
      // The composer input and the send affordance are present.
      await expect(page.getByLabel('Describe the change...')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Send to Command Center' })).toBeVisible();

      // The panel is a resizable sidebar: the drag grip is on its left border,
      // and the width is exposed to the test bridge (DESIGN.md §5.1).
      const widthBefore = await page.evaluate(
        () => (window as unknown as { sentin8TestGetCommandPanelWidth?: () => number })
          .sentin8TestGetCommandPanelWidth?.() ?? 0,
      );
      expect(widthBefore).toBeGreaterThanOrEqual(300);
      expect(widthBefore).toBeLessThanOrEqual(640);

      // Drag the grip left: the panel widens and the page content reflows.
      const vp = page.viewportSize()!;
      const gripX = vp.width - widthBefore - 3; // the 6px grip on the left border
      await page.mouse.move(gripX, vp.height / 2);
      await page.mouse.down();
      await page.mouse.move(gripX - 80, vp.height / 2, { steps: 8 });
      await page.mouse.up();
      const widthAfter = await page.evaluate(
        () => (window as unknown as { sentin8TestGetCommandPanelWidth?: () => number })
          .sentin8TestGetCommandPanelWidth?.() ?? 0,
      );
      expect(
        widthAfter,
        'dragging the grip must resize the panel',
      ).toBeGreaterThan(widthBefore);

      // Collapse and re-open: the operator can close and open the sidebar.
      await page
        .getByRole('button', { name: 'Collapse Command Center panel' })
        .click();
      await expect(
        page.getByRole('button', { name: 'Open Command Center' }),
      ).toBeVisible();
      await clickFlutterButton(page, 'Open Command Center');
      await expect(page.getByText('Command Center', { exact: true })).toBeVisible();

      // The model is discovered, not typed: with active model(s) enrolled the
      // empty state carries no "no active model" warning; without one it says
      // so honestly (invariant 15).
      const texts = await page.evaluate(() =>
        Array.from(document.querySelectorAll('flt-semantics'))
          .map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim())
          .filter(Boolean)
          .join('\n'),
      );
      const noModel = texts.includes('No active chat model is enrolled');
      if (noModel) {
        // Honest skip: the operator artifact is absent. Nothing to drive.
        test.skip(true, 'no active chat model is enrolled on this fleet');
        return;
      }
      // The panel discovered the fleet's active chat model (not typed by the
      // operator) - the model label is the resolved `infer/<id>` route.
      expect(texts).toMatch(/infer\/[A-Za-z0-9._-]+/);
    },
  );
});
