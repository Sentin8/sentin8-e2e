// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/strictpage.ts - console-error / HTTP-error assertions for UI tests.
//
// The recorder lives in the shared engine so every suite asserts the same way.
// This module re-exports it under the suite's historical path.

export { StrictPage, type PageFailure, type StrictPageOptions } from '@sentin8/e2e-engine/strictpage';
