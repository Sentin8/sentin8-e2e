// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/index.ts - barrel export for the sentin8 platform e2e fixtures.

export * from './testdata.js';
export * from './state.js';
export * from './cli.js';
export * from './registry.js';
export * from './log.js';
export * from './harness.js';
export { StrictPage } from './strictpage.js';

// The narrator: Playwright's `test`/`expect` plus the live overlay and the
// subtitle rule. A spec imports it from here so the suite has one test export.
export { test, expect } from '@sentin8/e2e-engine/observer';