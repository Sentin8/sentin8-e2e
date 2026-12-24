// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Sentin8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/testdata.ts - the platform suite's URLs, personas, and run id.
//
// URL derivation and the run-id rule live in the shared engine; this module
// keeps the platform suite's historical names (`URLs`, `bff8AppURL`,
// `app8RuntimeURL`) so specs import one place. Every URL is DERIVED from
// `SENTIN8_DOMAIN` - there is no fallback literal (engine DESIGN.md invariant 2).
//
// Note: the two app-URL helpers keep their historical names but now emit the
// CORRECT BFF host (`bff.`, not `bff8.`). The platform composes
// `format!("bff.{host}")` and the BFF strips that prefix, so `bff8` addressed a
// host the platform never creates (engine DESIGN.md invariant 5).

import { domain, cliBin } from '@sentin8/e2e-engine/config';
import { appBffUrl, appUrl, serviceUrl } from '@sentin8/e2e-engine/urls';
import { currentRunId, readRunId, writeRunId } from '@sentin8/e2e-engine/run-id';

/** The platform root domain (from `SENTIN8_DOMAIN` - required). */
export const DOMAIN = domain();

// ── Platform service URLs ──────────────────────────────────────────────

/**
 * The platform's service URLs. Each is `https://{service}.ops.sys.{domain}`,
 * derived by the engine so there is one derivation implementation.
 */
export const URLs = {
  auth: serviceUrl('auth'),
  dash: serviceUrl('dash'),
  sys: serviceUrl('sys'),
  app: serviceUrl('app'),
  db: serviceUrl('db'),
  storage: serviceUrl('storage'),
  func: serviceUrl('func'),
  cron: serviceUrl('cron'),
  flow: serviceUrl('flow'),
  stat: serviceUrl('stat'),
  bus: serviceUrl('bus'),
  post: serviceUrl('post'),
  acme: serviceUrl('acme'),
  push: serviceUrl('push'),
  sign: serviceUrl('sign'),
  sms: serviceUrl('sms'),
  bff: `https://bff.${serviceUrl('dash').replace(/^https:\/\//, '')}`,
} as const;

// ── Run id ─────────────────────────────────────────────────────────────
//
// ONE id per RUN, shared by every process in it. The global setup persists a
// fresh id first (tests/ui/global-setup.ts imports fixtures/run-id-writer.ts as
// its first import); every other process reads it here. A lone single-process
// run falls back to a generated id.

export { writeRunId, readRunId };

/** The run id: the persisted one, else a fresh one. */
export const RUN_ID = currentRunId();

/**
 * Append the run id to a base string.
 *
 * @param base - The base string.
 * @returns The run-scoped string.
 */
export function withRunID(base: string): string {
  return `${base}${RUN_ID}`;
}

/**
 * Build a run-scoped email address.
 *
 * @param base - The local part before the run id.
 * @returns The run-scoped email.
 */
export function emailWithRunID(base: string): string {
  return `${base}+${RUN_ID}@a.co`;
}

// ── App URL helpers ────────────────────────────────────────────────────

/**
 * BFF URL for an app instance: `https://bff.{app}.{env}.{org-domain}`.
 *
 * @param envSlug - The environment slug.
 * @param orgSlug - The org slug or qualified domain.
 * @param subdomain - The app instance subdomain.
 * @param domainRoot - The platform root domain.
 * @returns The app's BFF URL.
 */
export function bff8AppURL(envSlug: string, orgSlug: string, subdomain: string, domainRoot: string = DOMAIN): string {
  return appBffUrl(subdomain, envSlug, orgSlug, domainRoot);
}

/**
 * App runtime URL: `https://{app}.{env}.{org-domain}`.
 *
 * @param envSlug - The environment slug.
 * @param orgSlug - The org slug or qualified domain.
 * @param subdomain - The app instance subdomain.
 * @param domainRoot - The platform root domain.
 * @returns The app runtime URL.
 */
export function app8RuntimeURL(envSlug: string, orgSlug: string, subdomain: string, domainRoot: string = DOMAIN): string {
  return appUrl(subdomain, envSlug, orgSlug, domainRoot);
}

// ── Personas ───────────────────────────────────────────────────────────

/** A test persona. */
export interface Persona {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}

/** The platform suite's personas, unique per run. */
export const Personas: Record<'admin', Persona> = {
  admin: {
    firstName: 'Test',
    lastName: 'Operator',
    email: `test-operator+${RUN_ID}@a.co`,
    password: 'Test1234!',
  },
} as const;

// ── CLI binary path ────────────────────────────────────────────────────

/** Path to the built sentin8-cli binary (resolved by the engine, tree-relative). */
export const CLI_BIN = cliBin();
