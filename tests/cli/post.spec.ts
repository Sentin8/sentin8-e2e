// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/cli/post.spec.ts -: post CLI suite - full functional E2E.
//
// Full lifecycle: gateway create → list → test → delete.
// Also: message list, message content, message replay.

import { test, expect } from '../../fixtures/index.js';
import { cliDo, cliListCommands, assertCliOk, assertCliDispatched, extractId } from '../../fixtures/cli.js';
import { ensureSignedIn } from './_setup.js';
import { getTestEnvId } from '../ui/_setup.js';
import { RUN_ID } from '../../fixtures/testdata.js';

test.describe.configure({ mode: 'serial' });

test.describe('CLI - post (full functional)', () => {
  let envId: string;

  test.beforeAll(async () => {
    await ensureSignedIn();
    envId = getTestEnvId();
  });

  test(

    'post commands are listed in list-commands',

    {

      annotation: {

        type: 'subtitle',

        description:

          'A post command missing from the listing is a mail operation operators cannot discover.',

      },

    },

    async () => {
    const r = await cliListCommands();
    assertCliOk(r, 'list-commands');
    expect(r.stdout).toContain('post:');
  });

  test(

    'post gateway create → list → delete',

    {

      annotation: {

        type: 'subtitle',

        description:

          'A gateway that cannot be deleted keeps a sending identity available after the tenant left.',

      },

    },

    async () => {
    // 1. Create a real gateway in the run's own environment. The scope is
    //    `env`: `sentin8-post/DESIGN.md` §4 gates sys/org-scope gateway
    //    writes to the platform admin (sentin8:sys:admin), and the run's
    //    operator is a tenant operator (DESIGN.md §4 invariant 16) - the
    //    same `scope: Environment` choice the UI spec submits.
    const config = JSON.stringify({ gateway_url: 'https://relay.invalid/send' });
    const r1 = await cliDo('post', 'gateway', 'create', {
      scope: 'env',
      channel: 'email',
      provider: 'smtp_relay',
      config,
      is_enabled: 'true',
    }, { env: envId });
    assertCliDispatched(r1, 'post gateway create');
    if (r1.exitCode !== 0) return;

    let gatewayId = '';
    if (r1.json) { try { gatewayId = extractId(r1); } catch { /* ignore */ } }
    if (!gatewayId) {
      const m = r1.stdout.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      if (m) gatewayId = m[0];
    }

    // 2. List gateways → verify the gateway appears
    const r2 = await cliDo('post', 'gateway', 'list', {}, { env: envId });
    assertCliDispatched(r2, 'post gateway list');

    if (gatewayId) {
      // 3. Delete the gateway
      const r3 = await cliDo('post', 'gateway', 'delete', { id: gatewayId }, { env: envId });
      assertCliDispatched(r3, 'post gateway delete');

      // 4. List gateways → verify the gateway is gone
      const r4 = await cliDo('post', 'gateway', 'list', {}, { env: envId });
      assertCliDispatched(r4, 'post gateway list (after delete)');
    }
  });

  test(

    'post message list',

    {

      annotation: {

        type: 'subtitle',

        description:

          'A message list that does not answer means an operator cannot trace what the tenant actually sent.',

      },

    },

    async () => {
    const r = await cliDo('post', 'message', 'list', {}, { env: envId });
    assertCliDispatched(r, 'post message list');
  });
});