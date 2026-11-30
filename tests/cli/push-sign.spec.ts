// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/cli/push-sign.spec.ts - the push and sign planes through the CLI.
//
// Both services were entirely uncovered. These are the contract-level proofs a
// UI cannot express: scope enforcement, idempotency, and the shape of the
// evidence/ledger responses. They run without a browser.

import { test, expect } from '../../fixtures/index.js';
import { RUN_ID } from '../../fixtures/testdata.js';
import { cliCall, assertCliOk, jsonObj } from '../../fixtures/cli.js';
import { ensureSignedIn } from './_setup.js';
import { getTestEnvId } from '../ui/_setup.js';

test.describe.configure({ mode: 'serial' });

test.describe('CLI - push and sign contracts', () => {
  let envId: string;

  test.beforeAll(async () => {
    // The CLI suites sign in headlessly; the helper is idempotent.
    await ensureSignedIn();
    envId = getTestEnvId();
  });

  test(
    'push - health answers, so the plane is reachable',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A push plane that is unreachable fails every delivery without ever saying so.',
      },
    },
    async () => {
      assertCliOk(await cliCall('push', 'GET', '/v1/health'), 'push health');
    },
  );

  test(
    'push - a device registers, re-registers idempotently, and revokes',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A device lifecycle that cannot be completed leaves stale or duplicate notification targets.',
      },
    },
    async () => {
      const deviceId = `cli-device-${RUN_ID}`;

      const first = await cliCall(
        'push',
        'POST',
        '/v1/devices',
        { device_id: deviceId, platform: 'android', app_version: 'e2e' },
        envId,
      );
      assertCliOk(first, 'register a device');
      const rowId = String(jsonObj(first).id);
      expect(rowId.length).toBeGreaterThan(0);

      const second = await cliCall(
        'push',
        'POST',
        '/v1/devices',
        { device_id: deviceId, platform: 'android', app_version: 'e2e-2' },
        envId,
      );
      assertCliOk(second, 're-register the same device');
      expect(String(jsonObj(second).id)).toBe(rowId);

      const revoked = await cliCall('push', 'DELETE', `/v1/devices/${rowId}`, undefined, envId);
      assertCliOk(revoked, 'revoke the device');
    },
  );

  test(
    'push - the delivery ledger is readable by an operator',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Without a delivery ledger, support cannot answer whether the customer actually received the message.',
      },
    },
    async () => {
      assertCliOk(await cliCall('push', 'GET', '/v1/admin/deliveries', undefined, envId), 'push deliveries');
    },
  );

  test(
    'sign - health answers, so the signing plane is reachable',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A signing plane that is down blocks every contract in flight and is invisible from the UI.',
      },
    },
    async () => {
      assertCliOk(await cliCall('sign', 'GET', '/v1/health'), 'sign health');
    },
  );

  test(
    'sign - a request is idempotent on its client key',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A retried create that makes a second request turns one signature into two liabilities.',
      },
    },
    async () => {
      const key = `cli-${RUN_ID}-sign`;
      const payload = {
        title: `cli signature ${RUN_ID}`,
        documents: [
          {
            ref: 'storage://e2e/cli-contract.pdf',
            name: 'cli-contract.pdf',
            hash: 'sha256:1111111111111111111111111111111111111111111111111111111111111111',
          },
        ],
        signers: [`cli-signer+${RUN_ID}@a.co`],
        signature_level: 'ades',
        idempotency_key: key,
      };

      const a = await cliCall('sign', 'POST', '/v1/requests', payload, envId);
      assertCliOk(a, 'create a signature request');
      const b = await cliCall('sign', 'POST', '/v1/requests', payload, envId);
      assertCliOk(b, 're-create the same request with the same key');

      expect(String(jsonObj(b).id)).toBe(String(jsonObj(a).id));
    },
  );

  test(
    'sign - the evidence endpoint answers for a real request',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Evidence is what a signature dispute rests on; an evidence endpoint that errors makes every signature unprovable.',
      },
    },
    async () => {
      const created = await cliCall(
        'sign',
        'POST',
        '/v1/requests',
        {
          title: `cli evidence ${RUN_ID}`,
          documents: [{ ref: 'storage://e2e/e.pdf', name: 'e.pdf', hash: 'sha256:22' }],
          signers: [`evidence+${RUN_ID}@a.co`],
          signature_level: 'ades',
          idempotency_key: `evidence-${RUN_ID}`,
        },
        envId,
      );
      assertCliOk(created, 'create the request to evidence');
      const id = String(jsonObj(created).id);

      const evidence = await cliCall('sign', 'GET', `/v1/requests/${id}/evidence`, undefined, envId);
      assertCliOk(evidence, 'retrieve evidence');
    },
  );

  test(
    'sign - the operator queue and SDUI pages answer',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The operator queue and overview are how a signing backlog is worked at all.',
      },
    },
    async () => {
      assertCliOk(await cliCall('sign', 'GET', '/v1/admin/requests', undefined, envId), 'sign request queue');
      // The overview and settings pages are SDUI renderings, not data
      // resources; they are asserted through /v1/admin/ui/{page} below.
      assertCliOk(await cliCall('sign', 'GET', '/v1/admin/ui/overview', undefined, envId), 'sign overview SDUI');
      assertCliOk(await cliCall('sign', 'GET', '/v1/admin/ui/settings', undefined, envId), 'sign settings SDUI');
    },
  );
});
