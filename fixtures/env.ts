// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/env.ts - the platform suite's tree-root configuration.
//
// The loader lives in the shared engine and resolves the tree root by IDENTITY
// (`SENTIN8_REPO_ROOT` then a cwd walk-up), never by module depth - this module
// lives inside a checkout, but the engine it calls must also resolve correctly
// when linked into another suite's `node_modules` (engine DESIGN.md invariant 3).
//
// This module keeps the suite's historical names (`platformDomain`, `treeRoot`)
// as thin aliases so specs and the Playwright config import one place.

import { domain, loadTreeEnv, treeRoot as engineTreeRoot, cliBin, fleetTls } from '@sentin8/e2e-engine/config';

// Load the fleet's own `.env` once at import time, exactly as before.
loadTreeEnv();

/**
 * The platform root domain the suite and the fleet target.
 *
 * @returns The domain from the environment or the tree-root `.env`.
 */
export function platformDomain(): string {
  return domain();
}

/**
 * The resolved tree root (the repo-group parent).
 *
 * @returns The absolute tree-root path.
 */
export function treeRoot(): string {
  return engineTreeRoot();
}

/**
 * Whether the suite hides its browsers.
 *
 * One resolution point for every browser launch: the Playwright project,
 * the ad-hoc harness, the UI global setup, and the CLI device-flow
 * approval all read this, so `PLAYWRIGHT_HEADLESS=true` hides the window
 * everywhere and an unset value keeps it visible (failures observable).
 *
 * @returns True when the browser window must be hidden.
 */
export function playwrightHeadless(): boolean {
  return (process.env.PLAYWRIGHT_HEADLESS ?? 'false') === 'true';
}

// Re-exported so a caller can reach the binary path and posture from one place.
export { cliBin, fleetTls };
