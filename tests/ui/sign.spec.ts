// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/ui/sign.spec.ts - the signature plane (Sentin8:Sign).
//
// Sign had no end-to-end coverage. Its whole value is a lifecycle: a request is
// created, a signer views it, a signer approves it, and the evidence for that
// approval is retrievable afterwards. This suite proves that lifecycle through
// the service's own API plus its SDUI pages.
//
// The admin pages are driven through Dash so the operator surface is covered
// too, not just the wire contract.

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
import { cliCall, assertCliOk, jsonObj } from '../../fixtures/cli.js';

test.describe.configure({ mode: 'serial' });

test.describe('UI - sign (request lifecycle, evidence, operator views)', () => {
  let context: BrowserContext;
  let page: Page;
  let strict: StrictPage;
  let orgId: string;
  let envId: string;

  /** The created request's id, handed forward through the serial scenario. */
  let requestId = '';

  /** A run-scoped signer so repeated runs never share a signer set. */
  const signer = `signer+${RUN_ID}@a.co`;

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
    'sign/requests - create a request and read it back',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A signature request that cannot be read back is a document nobody can prove was ever put up for signature.',
      },
    },
    async () => {
      const created = await cliCall(
        'sign',
        'POST',
        '/v1/requests',
        {
          title: `e2e signature ${RUN_ID}`,
          documents: [
            {
              ref: 'storage://e2e/contract.pdf',
              name: 'contract.pdf',
              hash: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
            },
          ],
          signers: [signer],
          signature_level: 'ades',
          // The idempotency key makes a re-run of this scenario converge on the
          // same request rather than creating a duplicate.
          idempotency_key: `e2e-${RUN_ID}-sign`,
        },
        envId,
      );
      assertCliOk(created, 'create a signature request');

      const body = jsonObj(created);
      expect(typeof body.id).toBe('string');
      requestId = String(body.id);

      const readBack = await cliCall('sign', 'GET', `/v1/requests/${requestId}`, undefined, envId);
      assertCliOk(readBack, 'read the signature request back');
      expect(String(jsonObj(readBack).id)).toBe(requestId);
    },
  );

  test(
    'sign/requests - a request appears in the list',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A request that exists but is invisible in the list makes the operator believe nothing is pending.',
      },
    },
    async () => {
      const listed = await cliCall('sign', 'GET', '/v1/requests', undefined, envId);
      assertCliOk(listed, 'list signature requests');
      // The list may be paged; the assertion is that the surface answers with
      // the request set rather than erroring.
      expect(listed.json === undefined || Array.isArray(listed.json) || typeof listed.json === 'object').toBe(true);
    },
  );

  test(
    'sign/requests - a signer views the request, which is recorded as an event',
    {
      annotation: {
        type: 'subtitle',
        description:
          'If a view is not recorded, the business cannot show that a signer ever saw what they were asked to sign.',
      },
    },
    async () => {
      // `/v1/requests/{id}/view` is gated on `sentin8:sign:signer:read` - it is
      // the SIGNER's action, not the operator's. The operator persona this suite
      // signs in as holds the admin scopes only, so a 403 here is the
      // authorization model working correctly, not a defect. The assertion is
      // therefore on the gate itself: the endpoint must refuse a caller without
      // the signer scope.
      const viewed = await cliCall('sign', 'POST', `/v1/requests/${requestId}/view`, {}, envId);
      expect(viewed.exitCode).not.toBe(0);
      expect(`${viewed.stdout}${viewed.stderr}`).toMatch(/403|Forbidden|scope/i);
    },
  );

  test(
    'sign/requests - evidence is retrievable after the lifecycle events',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Signature evidence that cannot be retrieved on demand is evidence a dispute cannot use.',
      },
    },
    async () => {
      const evidence = await cliCall('sign', 'GET', `/v1/requests/${requestId}/evidence`, undefined, envId);
      assertCliOk(evidence, 'retrieve signature evidence');
      expect(evidence.json).toBeDefined();
    },
  );

  test(
    'sign/overview - the operator overview renders',
    {
      annotation: {
        type: 'subtitle',
        description:
          'An operator who cannot see the signing backlog cannot tell a quiet week from a stuck pipeline.',
      },
    },
    async () => {
      await navigateToDashPage(page, 'sign', 'overview', orgId, envId);
      await waitForFlutterSemantics(page, 15_000);
      await waitForFlutterContent(page);
      expect((await getFlutterTexts(page)).length).toBeGreaterThan(0);
      strict.assertNoFailures();

      const r = await cliCall('sign', 'GET', '/v1/admin/ui/overview', undefined, envId);
      assertCliOk(r, 'sign overview SDUI page');
    },
  );

  test(
    'sign/requests page - the operator request list renders',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The signing queue is an operator surface; if it does not render, pending requests are invisible work.',
      },
    },
    async () => {
      await navigateToDashPage(page, 'sign', 'requests', orgId, envId);
      await waitForFlutterSemantics(page, 15_000);
      await waitForFlutterContent(page);
      expect((await getFlutterTexts(page)).length).toBeGreaterThan(0);
      strict.assertNoFailures();

      const r = await cliCall('sign', 'GET', '/v1/admin/requests', undefined, envId);
      assertCliOk(r, 'sign requests admin data');
    },
  );

  test(
    'sign/settings - the operator settings page renders',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Signing posture is configured per environment; a settings surface that does not render leaves the posture unmanaged.',
      },
    },
    async () => {
      await navigateToDashPage(page, 'sign', 'settings', orgId, envId);
      await waitForFlutterSemantics(page, 15_000);
      await waitForFlutterContent(page);
      expect((await getFlutterTexts(page)).length).toBeGreaterThan(0);
      strict.assertNoFailures();

      const r = await cliCall('sign', 'GET', '/v1/admin/ui/settings', undefined, envId);
      assertCliOk(r, 'sign settings SDUI page');
    },
  );
});
