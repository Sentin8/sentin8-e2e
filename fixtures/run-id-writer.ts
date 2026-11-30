// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/run-id-writer.ts - side-effect module, imported ONLY by
// tests/ui/global-setup.ts as its FIRST import.
//
// Playwright runs globalSetup in a separate Node process from the test workers,
// so an import-time constant would differ between processes ("split-brain" run
// ids: the storage-state session belongs to the global setup's persona while
// workers compute a different email). This module body runs before any other
// global-setup import resolves the state modules, so it writes the
// authoritative run id to disk; worker processes read it back through
// fixtures/testdata.ts (the engine's run-id contract, engine DESIGN.md §3).

import { writeRunId } from '@sentin8/e2e-engine/run-id';

writeRunId();
