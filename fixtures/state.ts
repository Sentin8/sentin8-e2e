// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/state.ts - cross-suite state shared via .e2e-state.json.
//
// The persistence engine (atomic write, empty-value merge rule, loudly-failing
// preconditions) lives in the shared engine. This module keeps the platform
// suite's historical API and its typed id set so specs and the bidirectional
// proof suites keep importing one place.

import { StateStore } from '@sentin8/e2e-engine/state';

/** The suite's cross-group state: the ids and tokens earlier groups produce. */
export interface E2EState {
  cliSignedIn?: boolean;
  cliUserEmail?: string;
  authUserId?: string;
  authRoleId?: string;
  authGroupId?: string;
  authApiKey?: string;
  authApplicationId?: string;
  authConnectionId?: string;
  sysOrgId?: string;
  sysEnvId?: string;
  appListingId?: string;
  appInstanceId?: string;
  storageObjectPath?: string;
  funcModuleId?: string;
  cronScheduleId?: string;
  flowWorkflowId?: string;
  statPropertyId?: string;
  statAccountId?: string;
  postGatewayId?: string;
  busStreamFamily?: string;
  busMessageId?: string;
  dbTableId?: string;
}

const store = new StateStore();

/**
 * Load the current cross-group state.
 *
 * @returns The state (empty when nothing has been written yet).
 */
export async function loadState(): Promise<E2EState> {
  return store.load() as E2EState;
}

/**
 * Persist the whole state.
 *
 * @param state - The state to write.
 */
export async function saveState(state: E2EState): Promise<void> {
  store.save(state);
}

/**
 * Merge a partial update into the state (empty values never overwrite).
 *
 * @param partial - The values to merge.
 * @returns The merged state.
 */
export async function updateState(partial: Partial<E2EState>): Promise<E2EState> {
  return store.update(partial) as E2EState;
}

/** Delete the state file. */
export async function resetState(): Promise<void> {
  store.reset();
}

/**
 * Read the state through the in-memory cache.
 *
 * @returns The state.
 */
export async function getState(): Promise<E2EState> {
  return store.load() as E2EState;
}

/**
 * Merge a partial update (cache-backed).
 *
 * @param partial - The values to merge.
 * @returns The merged state.
 */
export async function setState(partial: Partial<E2EState>): Promise<E2EState> {
  return store.update(partial) as E2EState;
}
