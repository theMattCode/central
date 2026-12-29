import { createServerFn } from '@tanstack/solid-start';
import {
  LEDGER_ENTRY_KINDS,
  type LedgerEntry,
  type LedgerEntryInput,
  type LedgerEntryKind,
} from '@/domain/finance/transactions/model.ts';
import { assertSuccess, fetchJson } from '@/utils/backend.ts';
import { getLedgerEntriesURL } from '@/domain/finance/financeClient.ts';

type LedgerEntryIdInput = {
  id: string;
};

type UpdateLedgerEntryInput = LedgerEntryInput & LedgerEntryIdInput;

export function getLedgerEntryURL(id: string): URL {
  const url = getLedgerEntriesURL();
  url.pathname = `${url.pathname}/${encodeURIComponent(id)}`;
  return url;
}

/** Shape check for server function input; the backend owns the business validation. */
export function validateLedgerEntryInput(input: unknown): LedgerEntryInput {
  const value = (input ?? {}) as Partial<Record<keyof LedgerEntryInput, unknown>>;
  if (
    !LEDGER_ENTRY_KINDS.includes(value.entryKind as LedgerEntryKind) ||
    typeof value.transactionDate !== 'string' ||
    typeof value.amount !== 'string' ||
    !isOptionalString(value.description) ||
    !isOptionalString(value.category) ||
    !isOptionalString(value.note) ||
    typeof value.financialAccountId !== 'string' ||
    !value.financialAccountId ||
    !isOptionalString(value.transferAccountId) ||
    (value.entryKind === 'transfer' && !value.transferAccountId) ||
    !isOptionalString(value.relatedLedgerEntryId)
  ) {
    throw new Error('Invalid ledger entry payload.');
  }

  return {
    entryKind: value.entryKind as LedgerEntryKind,
    transactionDate: value.transactionDate,
    amount: value.amount,
    description: value.description,
    category: value.category,
    note: value.note,
    financialAccountId: value.financialAccountId,
    transferAccountId: value.transferAccountId,
    relatedLedgerEntryId: value.relatedLedgerEntryId,
  };
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function validateLedgerEntryIdInput(input: unknown): LedgerEntryIdInput {
  const value = (input ?? {}) as Partial<Record<keyof LedgerEntryIdInput, unknown>>;
  if (typeof value.id !== 'string' || !value.id) {
    throw new Error('Invalid ledger entry payload.');
  }

  return { id: value.id };
}

function validateUpdateLedgerEntryInput(input: unknown): UpdateLedgerEntryInput {
  return { ...validateLedgerEntryIdInput(input), ...validateLedgerEntryInput(input) };
}

async function requestCreateLedgerEntry(input: LedgerEntryInput): Promise<LedgerEntry> {
  return fetchJson<LedgerEntry>(getLedgerEntriesURL(), {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

async function requestUpdateLedgerEntry(input: UpdateLedgerEntryInput): Promise<LedgerEntry> {
  const { id, ...entry } = input;

  return fetchJson<LedgerEntry>(getLedgerEntryURL(id), {
    method: 'PUT',
    body: JSON.stringify(entry),
  });
}

async function requestDeleteLedgerEntry(input: LedgerEntryIdInput): Promise<void> {
  const response = await fetch(getLedgerEntryURL(input.id), { method: 'DELETE' });
  await assertSuccess(response);
}

export const createLedgerEntry = createServerFn({ method: 'POST' })
  .validator(validateLedgerEntryInput)
  .handler(async ({ data }) => requestCreateLedgerEntry(data));

export const updateLedgerEntry = createServerFn({ method: 'POST' })
  .validator(validateUpdateLedgerEntryInput)
  .handler(async ({ data }) => requestUpdateLedgerEntry(data));

export const deleteLedgerEntry = createServerFn({ method: 'POST' })
  .validator(validateLedgerEntryIdInput)
  .handler(async ({ data }) => requestDeleteLedgerEntry(data));
