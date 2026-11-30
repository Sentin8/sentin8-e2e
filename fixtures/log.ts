// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/log.ts - the platform suite's step log.
//
// The implementation lives in the shared engine; this module re-exports it so
// the suite's existing imports keep working while there is exactly one
// implementation (the engine's "shared capability fixes reach every suite by
// version, not by copy" rule).

export { logStep, setCaptionSink, fmtTimestamp, type CaptionSink } from '@sentin8/e2e-engine/log';
