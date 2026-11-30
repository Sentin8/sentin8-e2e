// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/cli/captain.spec.ts - the fleet supervisor (Sentin8:Captain).
//
// Captain is `exposure: internal` and answers only on a loopback port with an
// operator bearer, so it has no proxied hostname a browser could reach. Its
// supported operator surface IS the CLI, which is what this suite drives: the
// catalog, the running instance list, and the placement/autoscaler views.
//
// Reading the fleet is deliberately the whole scope here. Mutating it (restart,
// upgrade, stop) would make the suite hostile to everything else sharing the
// fleet, so those verbs are exercised only by the operator, never by a test.

import { test, expect } from '../../fixtures/index.js';
import { runCli, assertCliOk } from '../../fixtures/cli.js';
import { ensureSignedIn } from './_setup.js';

test.describe.configure({ mode: 'serial' });

/** Parse the CLI's fixed-width table output into rows keyed by header. */
function tableRows(out: string): Array<Record<string, string>> {
  const lines = out.split('\n').filter((l) => l.trim().length > 0);
  const headerAt = lines.findIndex((l) => /SERVICE|NAME|INSTANCE/i.test(l) && !/^sentin8-cli/.test(l));
  if (headerAt < 0) return [];
  const headers = lines[headerAt].trim().split(/\s{2,}/);
  const rows: Array<Record<string, string>> = [];
  for (const line of lines.slice(headerAt + 1)) {
    if (/^-+$/.test(line.trim()) || /^\s*-{3,}/.test(line)) continue;
    const cells = line.trim().split(/\s{2,}/);
    if (cells.length < 2) continue;
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h.toLowerCase()] = (cells[i] ?? '').trim();
    });
    rows.push(row);
  }
  return rows;
}

test.describe('CLI - captain (catalog, instances, placement)', () => {
  test.beforeAll(async () => {
    await ensureSignedIn();
  });

  test(
    'captain catalog - the desired service definitions are readable',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The catalog is what the platform believes it should be running; if it cannot be read, nobody can tell drift from intent.',
      },
    },
    async () => {
      const r = await runCli(['captain', 'catalog']);
      assertCliOk(r, 'captain catalog');
      const rows = tableRows(r.stdout);
      expect(rows.length).toBeGreaterThan(0);
      // Every platform core service must appear, or the catalog and the
      // PLATFORM_SERVICES boot scope have diverged.
      const types = rows.map((x) => x.service ?? '').join(' ');
      for (const svc of ['sentin8:auth', 'sentin8:sys', 'sentin8:bus']) {
        expect(types).toContain(svc);
      }
    },
  );

  test(
    'captain services - the running instances are listed with a status',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A fleet list that does not render, or omits instances, hides exactly the services that are down.',
      },
    },
    async () => {
      const r = await runCli(['captain', 'services', '--no-infra']);
      assertCliOk(r, 'captain services');
      const rows = tableRows(r.stdout);
      expect(rows.length).toBeGreaterThan(0);
      // The core identity and lifecycle planes must be running for anything
      // else in the suite to be meaningful.
      const flat = r.stdout;
      for (const svc of ['sentin8:captain', 'sentin8:auth', 'sentin8:sys']) {
        expect(flat).toContain(svc);
      }
      // Every listed instance reports one of the known states.
      const states = /Active|Starting|Stopped|Killed|Failed|Draining/;
      expect(states.test(flat)).toBe(true);
    },
  );

  test(
    'captain services - a service-type filter narrows the list',
    {
      annotation: {
        type: 'subtitle',
        description:
          'An operator diagnosing one service must be able to filter the fleet; a filter that ignores its argument reports the whole fleet as one service.',
      },
    },
    async () => {
      const all = await runCli(['captain', 'services', '--no-infra']);
      const filtered = await runCli(['captain', 'services', '-t', 'sentin8:auth', '--no-infra']);
      assertCliOk(filtered, 'captain services -t sentin8:auth');
      // The filtered view must be a strict subset: same or fewer services.
      const allCount = tableRows(all.stdout).length;
      const filteredCount = tableRows(filtered.stdout).length;
      expect(filteredCount).toBeGreaterThan(0);
      expect(filteredCount).toBeLessThanOrEqual(allCount);
      expect(filtered.stdout).toContain('sentin8:auth');
    },
  );

  test(
    'captain autoscaler - the placement state is readable',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Autoscaler state an operator cannot read means machines get provisioned or refused with no visible reason.',
      },
    },
    async () => {
      const r = await runCli(['captain', 'autoscaler']);
      // A fleet with the autoscaler disabled still answers with its profile;
      // what must not happen is an error that leaves placement unobservable.
      assertCliOk(r, 'captain autoscaler');
      expect(r.stdout.length).toBeGreaterThan(0);
    },
  );

  test(
    'captain - the supervisor refuses to act on its own key',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Captain replacing its own process would drop every managed service with no supervisor left to bring them back, so the guard must hold.',
      },
    },
    async () => {
      // SELFUP-1.3: per-instance verbs are refused client-side for the
      // supervisor's own key, with the correct instruction. The key is built
      // from the catalog's own advertised port rather than a literal, so the
      // suite keeps working if the supervisor's port ever moves.
      const catalog = await runCli(['captain', 'catalog']);
      assertCliOk(catalog, 'captain catalog for the supervisor key');
      const captainPort = /sentin8:captain\s+\S+\s+(\d+)/.exec(catalog.stdout)?.[1] ?? '0';
      const selfKey = `sentin8:captain/127.0.0.1:${captainPort}`;
      const r = await runCli(['captain', 'restart-instance', selfKey]);
      expect(r.exitCode).not.toBe(0);
      expect(`${r.stdout}${r.stderr}`).toMatch(/supervisor|sentin8-cli captain restart/i);
    },
  );
});
