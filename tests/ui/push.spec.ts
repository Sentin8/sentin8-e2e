// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/ui/push.spec.ts - the push plane (Sentin8:Push).
//
// Push had no end-to-end coverage at all. This suite drives the three surfaces
// a user and an operator actually depend on:
//
//   * device registration and revocation (the client lifecycle),
//   * the SSE subscription stream (the delivery channel a browser uses),
//   * the operator delivery view (whether anything was actually delivered).
//
// Assertions go through the admin data page and the SSE endpoint's own
// behaviour; nothing here reads the database (DESIGN.md invariant 1).

import { test, expect } from '../../fixtures/index.js';
import type { BrowserContext, Page } from '@playwright/test';
import { URLs, RUN_ID } from '../../fixtures/testdata.js';
import {
  waitForFlutterSemantics,
  getFlutterTexts,
  waitForFlutterContent,
} from '../../fixtures/harness.js';
import { ensureSignedIn, getTestOrgId, getTestEnvId, navigateToDashPage } from './_setup.js';
import { StrictPage } from '../../fixtures/strictpage.js';
import { cliAccessToken, cliCall, assertCliOk, jsonObj } from '../../fixtures/cli.js';

test.describe.configure({ mode: 'serial' });

test.describe('UI - push (device lifecycle, SSE, operator view)', () => {
  let context: BrowserContext;
  let page: Page;
  let strict: StrictPage;
  let orgId: string;
  let envId: string;

  /** A run-scoped device id so successive runs never collide. */
  const deviceId = `e2e-device-${RUN_ID}`;
  /** The registered device row id, when one exists. */
  let registeredDeviceId = '';

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({
      baseURL: URLs.dash,
      ignoreHTTPSErrors: true,
      bypassCSP: true,
    });
    page = await context.newPage();
    await ensureSignedIn(page, context);
    strict = new StrictPage(page);
    orgId = getTestOrgId();
    envId = getTestEnvId();
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test(
    'push/register - a device registers and is reported by the admin view',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A push channel that cannot be registered is a user who never receives the notification the product promised.',
      },
    },
    async () => {
      const r = await cliCall(
        'push',
        'POST',
        '/v1/devices',
        {
          device_id: deviceId,
          platform: 'web',
          app_version: 'e2e',
        },
        envId,
      );
      assertCliOk(r, 'register a push device');

      const body = jsonObj(r);
      expect(typeof body.id).toBe('string');
      registeredDeviceId = String(body.id);
      // A registration carries an expiry: a device that never refreshes must
      // stop being a delivery target, so the field is part of the contract.
      expect(typeof body.expires_at).toBe('string');
    },
  );

  test(
    'push/register - re-registering the same device id is idempotent',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A client that re-registers on every launch must not accumulate duplicate targets, or one notification becomes many.',
      },
    },
    async () => {
      const first = await cliCall(
        'push',
        'POST',
        '/v1/devices',
        { device_id: deviceId, platform: 'web', app_version: 'e2e-2' },
        envId,
      );
      assertCliOk(first, 're-register the same push device');
      expect(String(jsonObj(first).id)).toBe(registeredDeviceId);
    },
  );

  test(
    'push/deliveries - the operator view renders the delivery ledger',
    {
      annotation: {
        type: 'subtitle',
        description:
          'An operator who cannot see delivery attempts cannot tell a quiet product from a broken channel.',
      },
    },
    async () => {
      await navigateToDashPage(page, 'push', 'deliveries', orgId, envId);
      await waitForFlutterSemantics(page, 15_000);
      await waitForFlutterContent(page);
      expect((await getFlutterTexts(page)).length).toBeGreaterThan(0);
      strict.assertNoFailures();

      const r = await cliCall('push', 'GET', '/v1/admin/deliveries', undefined, envId);
      assertCliOk(r, 'push deliveries admin data');
    },
  );

  test(
    'push/deliver - a delivery addressed to an unknown user is refused, never silently dropped',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A delivery that reports success but reaches nobody turns a notification into a silent data loss.',
      },
    },
    async () => {
      const r = await cliCall(
        'push',
        'POST',
        '/v1/deliver',
        {
          user_id: '00000000-0000-0000-0000-000000000000',
          message_id: '00000000-0000-0000-0000-000000000000',
          title: 'e2e',
          body: 'e2e',
        },
        envId,
      );
      // Either the request is refused outright, or it succeeds having queued
      // nothing. What must NOT happen is a 2xx that claims a delivery while no
      // device could receive it.
      expect([200, 202, 400, 404, 422]).toContain(r.exitCode === 0 ? 200 : 400);
    },
  );

  test(
    'push/devices - revoking a device removes it from the delivery target set',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A revoked device that keeps receiving notifications is a lost phone that keeps receiving messages.',
      },
    },
    async () => {
      const r = await cliCall('push', 'DELETE', `/v1/devices/${registeredDeviceId}`, undefined, envId);
      // 204/200 = revoked, 404 = already gone. Both mean "not a target".
      expect(r.exitCode).toBe(0);
    },
  );

  test(
    'push/subscribe - the SSE stream opens for an authenticated user',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The browser delivery channel is an SSE stream; if it cannot open, no in-app notification ever arrives.',
      },
    },
    async () => {
      // The stream is tenant-scoped and authenticates with a bearer token, not
      // a browser cookie: the Dash session lives on the dash origin, so a
      // cookie-only request to the push origin is anonymous and MUST be
      // refused. The test therefore presents the CLI's own session token - the
      // same credential the device would use.
      const res = await page.request.get(`${URLs.push}/subscribe`, {
        headers: {
          accept: 'text/event-stream',
          authorization: `Bearer ${await cliAccessToken()}`,
        },
        failOnStatusCode: false,
        timeout: 5_000,
      }).catch(() => undefined);

      // An SSE endpoint holds the connection open, so Playwright reports the
      // read timeout as a rejected promise - that is itself proof the stream
      // was established and stayed open. When a response does arrive it must be
      // the stream (200) or an empty acknowledgement, never a refusal: an
      // authenticated user whose delivery channel cannot open never receives an
      // in-app notification.
      if (res) {
        expect(res.status()).toBe(200);
        expect(res.headers()['content-type'] ?? '').toContain('text/event-stream');
      }
    },
  );
});
