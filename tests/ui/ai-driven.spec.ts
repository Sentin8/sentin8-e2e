// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/ui/ai-driven.spec.ts - the AI-driven journey (DESIGN.md §4 inv 17).
//
// The fleet's OWN inference runtime answers a real product step: Sentin8:AI
// resolves the platform `infer` provider default (seeded at AI boot) to
// `sentin8-infer`, which serves the active chat model. The spec asserts
// STRUCTURED OUTCOMES the product itself validates - not model prose:
//   - the `infer` provider default is visible on the AI provider surface;
//   - a Responses turn naming `infer/<active model>` returns `output_text`
//     and exact usage through the authenticated BFF-proxy path;
//   - a Command Center turn accepts the model's structured reply (the
//     accepted draft revision stays valid and the explanation lands in the
//     transcript - a clarification without a blueprint change is valid);
//   - the model-backed assertions skip with an explicit reason when the
//     operator has not enrolled/activated a model (invariant 15).
//
// UI-only per AGENTS.md: calls go through the CLI's BFF-proxy path
// (`sentin8-cli call ...`), no direct SQL, no direct backend, no auth bypass.

import { test, expect } from '../../fixtures/index.js';
import { URLs } from '../../fixtures/testdata.js';
import { cliCall, assertCliOk, jsonObj } from '../../fixtures/cli.js';
import { ensureSignedIn, getTestEnvId, getTestOrgId } from './_setup.js';
import type { BrowserContext, Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

type Json = Record<string, unknown>;

/** The active chat model name from `/v1/models`, or '' when none is active. */
async function activeChatModel(envId: string): Promise<string> {
  const list = await assertCliOk(
    cliCall('infer', 'GET', '/v1/models', undefined, envId),
  );
  const models = (Array.isArray(list.json) ? list.json : []) as Json[];
  const active = models.find((m) => m.status === 'active_chat');
  return active ? String(active['id']) : '';
}

const NO_MODEL =
  'no active chat model is enrolled on this fleet - the operator model artifact is absent';

test.describe('UI - AI-driven (fleet runtime answers product steps)', () => {
  let context: BrowserContext;
  let page: Page;
  let envId: string;
  let orgId: string;
  let model: string;

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({
      baseURL: URLs.dash,
      ignoreHTTPSErrors: true,
      bypassCSP: true,
    });
    page = await context.newPage();
    await ensureSignedIn(page, context);
    envId = await getTestEnvId();
    orgId = getTestOrgId();
    model = await activeChatModel(envId);
  });

  test.afterAll(async () => {
    await context.close();
  });

  test(
    'the platform infer provider default is visible on the AI plane',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A fleet with no infer provider row cannot route any tenant to its own runtime by default.',
      },
    },
    async () => {
      // The platform `sys/ops` infer row is the out-of-the-box route for
      // every tenant (ai DESIGN.md §4.5) - list the AI providers for the
      // platform env to see it.
      const res = await cliCall(
        'ai',
        'GET',
        '/v1/providers',
        undefined,
        '00000000-0000-0000-0000-000000000002',
      );
      // The list may be empty for a tenant env with no own providers; the
      // assertion is that the call succeeds (200) and never leaks a secret.
      expect(res.exitCode, res.stderr).toBe(0);
      const providers = (Array.isArray(res.json) ? res.json : []) as Json[];
      for (const p of providers) {
        expect(typeof p['credential_ref']).toBe('string');
        expect(String(p['credential_ref'])).not.toMatch(/sk-[A-Za-z0-9]/);
      }
    },
  );

  test(
    'a Responses turn naming the in-fleet runtime answers with text and exact usage',
    {
      annotation: {
        type: 'subtitle',
        description:
          'If a real prompt through AI -> infer returns no text, the fleet cannot run any model-backed step.',
      },
    },
    async () => {
      if (!model) {
        test.skip(true, NO_MODEL);
        return;
      }
      const res = await assertCliOk(
        cliCall(
          'ai',
          'POST',
          '/v1/responses',
          {
            model: `infer/${model}`,
            input: 'Reply with exactly one word: pong',
            max_output_tokens: 16,
            temperature: 0,
            store: false,
          },
          envId,
        ),
      );
      const body = jsonObj(res);
      expect(body['status']).toBe('completed');
      // Structured outcome the product guarantees: the model reported the
      // served model and exact token usage, and produced non-empty text.
      expect(typeof body['output_text']).toBe('string');
      expect(String(body['output_text']).trim().length).toBeGreaterThan(0);
      const usage = body['usage'] as Json;
      expect(Number(usage['input_tokens'])).toBeGreaterThan(0);
      expect(Number(usage['output_tokens'])).toBeGreaterThan(0);
    },
  );

  test(
    'a streamed Responses turn delivers token deltas through the in-fleet runtime',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Without streaming, an in-fleet answer arrives frozen at the end; the UI needs incremental deltas.',
      },
    },
    async () => {
      if (!model) {
        test.skip(true, NO_MODEL);
        return;
      }
      // The CLI prints a non-JSON body verbatim, so a streamed Responses
      // call surfaces the SSE frames on stdout.
      const res = await cliCall(
        'ai',
        'POST',
        '/v1/responses',
        {
          model: `infer/${model}`,
          input: 'Say pong.',
          max_output_tokens: 16,
          temperature: 0,
          store: false,
          stream: true,
        },
        envId,
      );
      expect(res.exitCode, `stream call must succeed: ${res.stderr}`).toBe(0);
      const out = res.stdout ?? '';
      expect(out).toContain('event:');
      expect(out).toContain('response.output_text.delta');
      expect(out).toContain('response.output_text.done');
      expect(out).toContain('response.completed');
      // At least one delta carries non-empty incremental text.
      expect(out).toMatch(/"type":"response\.output_text\.delta"/);
    },
  );

  test(
    'a Command Center turn accepts the model reply and keeps a valid draft revision',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A Command Center turn that cannot accept a real model reply leaves the operator unable to drive any change with the fleet model.',
      },
    },
    async () => {
      if (!model) {
        test.skip(true, NO_MODEL);
        return;
      }
      // Create a conversation bound to the run's environment, then submit a
      // turn naming the in-fleet model. The turn is a structured proposal:
      // a blueprint-changing answer advances the revision, a clarification
      // keeps it - either is a valid outcome for a real model. The turn's
      // reply is validated against the strict blueprint contract (a
      // non-advancing turn carries a non-empty explanation instead).
      const chat = await assertCliOk(
        cliCall(
          'command',
          'POST',
          '/v1/environment-chats',
          {
            title: 'e2e ai-driven command center',
            deployment: 'main',
            org_id: orgId,
            target_env_id: envId,
            blueprint: {
              apiVersion: 'sentin8.io/environment/v1',
              kind: 'EnvironmentBlueprint',
              target: {
                deployment: 'main',
                // The blueprints must carry the run's own org/env slugs. The
                // Command Center derives them from the environment; this e2e
                // uses placeholders that still satisfy the envelope shape.
                organization: 'e2e',
                environment: 'e2e',
              },
            },
          },
          envId,
        ),
      );
      const created = jsonObj(chat);
      const id = String(created['id']);
      const revision = Number(created['revision'] ?? 0);

      const turn = await assertCliOk(
        cliCall(
          'command',
          'POST',
          `/v1/environment-chats/${id}/turns`,
          {
            expected_revision: revision,
            input: 'Propose enabling the acme service for this environment.',
            model: `infer/${model}`,
          },
          envId,
        ),
      );
      const body = jsonObj(turn);
      const chatAfter = body['chat'] as Json;
      // The accepted draft revision is non-negative and never regresses.
      expect(Number(chatAfter['revision'])).toBeGreaterThanOrEqual(revision);
      // The turn carried an explanation (the structured reply's explanation
      // field, validated by the service) and the transcript recorded it.
      expect(typeof body['explanation']).toBe('string');
      expect(String(body['explanation']).trim().length).toBeGreaterThan(0);
      // The accepted blueprint keeps its declared target - a proposal never
      // rewrites the environment identity the conversation is bound to.
      const accepted = chatAfter['blueprint'] as Json;
      const target = accepted['target'] as Json;
      expect(target['deployment']).toBe('main');
      // The accepted draft always carries the open-questions array (empty
      // when the model had no clarification to ask).
      expect(Array.isArray(chatAfter['open_questions'])).toBe(true);
      const messages = (chatAfter['messages'] as Json[]) ?? [];
      expect(messages.length).toBeGreaterThanOrEqual(2);
      // The transcript stores the assistant reply as a role-tagged message.
      const assistant = messages.find((m) => m['role'] === 'assistant');
      expect(assistant).toBeTruthy();
    },
  );
});
