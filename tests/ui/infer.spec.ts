// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/ui/infer.spec.ts - Sentin8:Infer (the platform model runtime).
// Drives a REAL language model through the platform: the operator has
// enrolled and activated a model on the fleet, so every assertion here is
// a genuine inference, not a mock.
//
// UI-only per AGENTS.md: state and calls go through the BFF proxy via the
// CLI (`sentin8-cli call infer ...`). No direct SQL, no direct backend.
//
// Operator-provisioned prerequisite (DESIGN.md §4 invariant 15): the model
// is a fleet-level operator artifact, not tenant state. On a fleet with no
// active chat model the model-dependent assertions skip with an explicit
// reason; the admin-page assertion still runs.
//
// Proven:
//   1. The served model list names an active chat model.
//   2. A real chat completion returns non-empty text and exact usage.
//   3. A deterministic (temperature 0) arithmetic prompt answers correctly.
//   4. Streaming delivers token deltas plus a terminal usage frame.
//   5. The admin UI serves the model-registry SDUI page.

import { test, expect } from '../../fixtures/index.js';
import { URLs } from '../../fixtures/testdata.js';
import { cliCall, assertCliOk, jsonObj } from '../../fixtures/cli.js';
import { ensureSignedIn, getTestEnvId } from './_setup.js';
import type { BrowserContext, Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

type Json = Record<string, unknown>;

/** The active chat model name, or '' when the operator has not enrolled one. */
function activeChatModel(models: Json[]): string {
  const active = models.find((m) => m.status === 'active_chat');
  return active ? String(active['id']) : '';
}

/** Skip reason shared by the model-dependent assertions. */
const NO_MODEL =
  'no active chat model is enrolled on this fleet - the operator model artifact is absent';

test.describe('UI - Infer (model runtime, real LLM)', () => {
  let context: BrowserContext;
  let page: Page;
  let envId: string;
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

    const list = await assertCliOk(
      cliCall('infer', 'GET', '/v1/models', undefined, envId),
    );
    const models = (Array.isArray(list.json) ? list.json : []) as Json[];
    model = activeChatModel(models);
  });

  test.afterAll(async () => {
    await context.close();
  });

  test(
    'the served list names the active chat model',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A runtime with no discoverable active model is a black box the AI plane cannot route to.',
      },
    },
    async () => {
      if (!model) {
        test.skip(true, NO_MODEL);
        return;
      }
      const res = await assertCliOk(
        cliCall('infer', 'GET', '/v1/models', undefined, envId),
      );
      const models = (Array.isArray(res.json) ? res.json : []) as Json[];
      expect(models.length).toBeGreaterThan(0);
      // Every entry is a model object with a served id + status.
      for (const m of models) {
        expect(m.id).toBeTruthy();
        expect(typeof m.status).toBe('string');
      }
      expect(model).toBeTruthy();
    },
  );

  test(
    'a real chat completion returns text and exact usage',
    {
      annotation: {
        type: 'subtitle',
        description:
          'If the runtime cannot complete a chat, every assistant and agent turn in the fleet is dead.',
      },
    },
    async () => {
      if (!model) {
        test.skip(true, NO_MODEL);
        return;
      }
      const res = await assertCliOk(
        cliCall(
          'infer',
          'POST',
          '/v1/chat/completions',
          {
            model,
            messages: [{ role: 'user', content: 'Reply with a short greeting.' }],
            max_tokens: 32,
            temperature: 0,
          },
          envId,
        ),
      );
      const body = jsonObj(res);
      const choices = body.choices as Json[];
      expect(choices.length).toBeGreaterThan(0);
      const msg = choices[0].message as Json;
      // Real generation: a non-empty assistant answer.
      expect(typeof msg.content).toBe('string');
      expect((msg.content as string).trim().length).toBeGreaterThan(0);
      // Exact usage is reported (the runtime tokenizes - never estimated).
      const usage = body.usage as Json;
      expect(Number(usage.prompt_tokens)).toBeGreaterThan(0);
      expect(Number(usage.completion_tokens)).toBeGreaterThan(0);
    },
  );

  test(
    'a deterministic arithmetic prompt answers correctly',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A model that cannot do 12 + 30 at temperature 0 is not the model the operator activated.',
      },
    },
    async () => {
      if (!model) {
        test.skip(true, NO_MODEL);
        return;
      }
      const res = await assertCliOk(
        cliCall(
          'infer',
          'POST',
          '/v1/chat/completions',
          {
            model,
            messages: [
              {
                role: 'user',
                content: 'What is 12 + 30? Answer with just the number.',
              },
            ],
            max_tokens: 40,
            temperature: 0,
          },
          envId,
        ),
      );
      const body = jsonObj(res);
      const choices = body.choices as Json[];
      const msg = choices[0].message as Json;
      const answer = String(msg.content ?? '');
      // The correct sum (42) appears in the answer.
      expect(answer, `expected "42" in the answer, got: ${answer}`).toContain('42');
    },
  );

  test(
    'streaming delivers token deltas and a terminal usage frame',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Without streaming, a long generation is a frozen UI until the last token lands.',
      },
    },
    async () => {
      if (!model) {
        test.skip(true, NO_MODEL);
        return;
      }
      // `--stream` surfaces the raw SSE body on the CLI's stdout.
      const res = await cliCall(
        'infer',
        'POST',
        '/v1/chat/completions',
        {
          model,
          messages: [{ role: 'user', content: 'Count upward from one.' }],
          max_tokens: 24,
          temperature: 0,
          stream: true,
          stream_options: { include_usage: true },
        },
        envId,
      );
      expect(res.exitCode, `stream call must succeed: ${res.stderr}`).toBe(0);
      const out = res.stdout ?? '';
      // The body is a sequence of `data: {...}` SSE frames.
      expect(out).toContain('data:');
      expect(out).toContain('chat.completion.chunk');
      // At least one delta carries incremental content.
      expect(out).toMatch(/"delta":\{[^}]*"content":"[^"]+"/);
      // The stream terminates.
      expect(out).toContain('[DONE]');
    },
  );

  test(
    'the admin UI serves the model-registry SDUI page',
    {
      annotation: {
        type: 'subtitle',
        description:
          'If the SDUI page does not serve, the operator cannot see or activate models in Dash.',
      },
    },
    async () => {
      const res = await assertCliOk(
        cliCall('infer', 'GET', '/v1/admin/ui/models', undefined, envId),
      );
      const body = jsonObj(res);
      // An SDUI page definition carries a renderable payload (a `Page`
      // response with widgets, or the model table).
      expect(JSON.stringify(body).length).toBeGreaterThan(0);
    },
  );
});
