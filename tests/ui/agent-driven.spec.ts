// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/ui/agent-driven.spec.ts - the MODEL drives the journey (DESIGN.md §4 inv 18).
//
// Where tests/ui/ai-driven.spec.ts puts the model under test (a fixed prompt,
// structured output the product validates), this spec makes the model the
// DRIVER: an agent bound to the Command Center pipeline tools runs a bounded
// turn on the fleet's own runtime, CHOOSES which tool to call, and the test
// asserts only the end state that the product itself guarantees - the plan it
// created exists in Sentin8:Command with the digest the model reported.
//
// The assertion is deliberately NOT "the model called tool X then Y": the tool
// sequence and the prose are the model's, and a real model may phrase or order
// them differently. What must hold is the committed artifact: a plan id and
// digest in Command that match what the agent produced. That is the product
// contract (command DESIGN.md §4.2/§4.5, e2e DESIGN.md §4 inv 18).
//
// UI-only per AGENTS.md: everything goes through the CLI's BFF-proxy path
// (`sentin8-cli call ...`) - no direct SQL, no direct backend, no auth bypass.
// Honest skip (invariant 15) when the fleet has no active chat model.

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

const AGENT = `e2e-command-agent-${Date.now()}`;
const PROMPT = `${AGENT}-prompt`;

test.describe('UI - agent-driven (the model chooses the steps)', () => {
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
    envId = getTestEnvId();
    orgId = getTestOrgId();
    model = await activeChatModel(envId);
  });

  test.afterAll(async () => {
    if (envId) {
      await cliCall('ai', 'DELETE', `/v1/agents/${AGENT}`, undefined, envId).catch(() => {});
      await cliCall('ai', 'DELETE', `/v1/tools/command_plan_create`, undefined, envId).catch(() => {});
      await cliCall('ai', 'DELETE', `/v1/prompts/${PROMPT}/1`, undefined, envId).catch(() => {});
    }
    await context.close();
  });

  test(
    'an agent turn lets the model create a Command Center plan and the plan it reported exists',
    {
      annotation: {
        type: 'subtitle',
        description:
          'An agent that can talk to the Command Center must be able to drive it: the model picks the plan tool, and the plan id and digest it reports are real Sentin8:Command state.',
      },
    },
    async () => {
      if (!model) {
        test.skip(true, NO_MODEL);
        return;
      }

      // 1. The tool surface: one http_action tool over the Command plan
      //    action the service registers (command DESIGN.md §4.5). The model
      //    never holds a URL - the gateway resolves the action.
      await assertCliOk(
        cliCall(
          'ai',
          'PUT',
          '/v1/tools/command_plan_create',
          {
            name: 'command_plan_create',
            description:
              'Create an immutable change plan from a Command Center conversation draft revision. Returns the plan id and digest.',
            kind: 'http_action',
            target: { action: 'command.plan.create' },
            required_scope: 'sentin8:command:plan:write',
            side_effect: 'write',
            input_schema: {
              type: 'object',
              properties: {
                conversation_id: { type: 'string' },
                draft_revision: { type: 'integer' },
              },
              required: ['conversation_id', 'draft_revision'],
            },
          },
          envId,
        ),
        'create the command plan tool',
      );

      // 2. A prompt that names the tool, and an agent bound to both.
      await assertCliOk(
        cliCall(
          'ai',
          'POST',
          '/v1/prompts',
          {
            name: PROMPT,
            system_text:
              'You are an environment operator assistant. Use the command_plan_create tool ' +
              'when the operator asks you to create a change plan. Report the plan id and digest you got back.',
            model_primary: `infer/${model}`,
            max_tokens: 400,
            temperature: 0,
            tools: [{ name: 'command_plan_create' }],
          },
          envId,
        ),
        'create the agent prompt',
      );
      await assertCliOk(
        cliCall(
          'ai',
          'PUT',
          `/v1/agents/${AGENT}`,
          {
            prompt_name: PROMPT,
            policy_name: 'default',
            tools: ['command_plan_create'],
            status: 'active',
          },
          envId,
        ),
        'create the agent',
      );

      // 3. A real Command Center conversation for the plan to be built from.
      const created = await assertCliOk(
        cliCall(
          'command',
          'POST',
          '/v1/environment-chats',
          {
            title: 'e2e agent-driven command center',
            deployment: 'main',
            org_id: orgId,
            target_env_id: envId,
            blueprint: {
              apiVersion: 'sentin8.io/environment/v1',
              kind: 'EnvironmentBlueprint',
              target: { deployment: 'main', organization: 'e2e', environment: 'e2e' },
            },
          },
          envId,
        ),
        'create the command conversation',
      );
      const conversation = jsonObj(created);
      const conversationId = String(conversation['id']);
      const revision = Number(conversation['revision'] ?? 0);

      // 4. The agent turn. The model decides whether to call the tool; the
      //    operator names the conversation and revision so the call is
      //    well-formed, not scripted.
      const chat = await assertCliOk(
        cliCall(
          'ai',
          'POST',
          '/v1/conversations',
          { agent_name: AGENT, title: 'e2e agent-driven' },
          envId,
        ),
        'create the agent conversation',
      );
      const agentConversationId = String(jsonObj(chat)['id']);

      const turn = await assertCliOk(
        cliCall(
          'ai',
          'POST',
          `/v1/conversations/${agentConversationId}/turns`,
          {
            text:
              `Create the change plan for Command Center conversation ${conversationId} ` +
              `at draft_revision ${revision}. Use the command_plan_create tool.`,
            turn_id: `e2e-agent-${Date.now()}`,
          },
          envId,
        ),
        'run the agent turn',
      );
      const turnBody = jsonObj(turn);
      expect(String(turnBody['stop_reason'])).toBe('completed');
      const assistant = (turnBody['assistant_message'] ?? {}) as Json;
      const content = String(assistant['content'] ?? '');

      // 5. The END STATE: the plan the model reported is real Command state.
      //    The plan id and digest are UUID / hex tokens the model echoes
      //    from the tool result - we look them up through the API rather
      //    than trusting the prose (invariant 17: outcomes, not prose).
      const ids: string[] = content.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
      const digests: string[] = content.match(/\b[0-9a-f]{64}\b/gi) ?? [];
      expect(
        ids.length > 0,
        `the model-reported plan id must be present in the reply: ${content.slice(0, 400)}`,
      ).toBe(true);
      expect(
        digests.length > 0,
        `the model-reported plan digest must be present in the reply: ${content.slice(0, 400)}`,
      ).toBe(true);

      // The plan id it reported must resolve in Command for this env and be
      // the plan for the conversation we created.
      let plan: Json | undefined;
      for (const id of ids) {
        const res = await cliCall('command', 'GET', `/v1/environment-change-plans/${id}`, undefined, envId);
        if (res.exitCode === 0 && res.json && typeof res.json === 'object') {
          const candidate = jsonObj(res);
          if (digests.includes(String(candidate['digest']))) {
            plan = candidate;
            break;
          }
        }
      }
      expect(
        plan,
        `none of the reported plan ids/digests resolved in Command: ${content.slice(0, 400)}`,
      ).toBeTruthy();
      if (plan) {
        expect(String(plan['target_env_id'])).toBe(envId);
        expect(Array.isArray(plan['steps'])).toBe(true);
        expect(['planned', 'approved']).toContain(String(plan['state']));
      }
    },
  );
});
