ALTER TABLE service_finance.ledger_entries
  -- The two accounts already describe a transfer.
  ALTER COLUMN description DROP NOT NULL,
  ADD CONSTRAINT ledger_entries_description_required_check CHECK (
    description IS NOT NULL OR entry_kind = 'transfer'
  ),
  ADD CONSTRAINT ledger_entries_related_entry_kind_check CHECK (
    related_ledger_entry_id IS NULL OR entry_kind = 'expense_reversal'
  ),
  -- A reversal outlives the expense it refers to.
  DROP CONSTRAINT ledger_entries_related_ledger_entry_id_fkey,
  ADD CONSTRAINT ledger_entries_related_ledger_entry_id_fkey
    FOREIGN KEY (related_ledger_entry_id) REFERENCES service_finance.ledger_entries(id) ON DELETE SET NULL;

CREATE INDEX idx_finance_ledger_entries_transfer_account_date
  ON service_finance.ledger_entries (transfer_account_id, transaction_date DESC, id DESC)
  WHERE entry_status = 'confirmed' AND transfer_account_id IS NOT NULL;

CREATE INDEX idx_finance_ledger_entries_related_entry
  ON service_finance.ledger_entries (related_ledger_entry_id)
  WHERE related_ledger_entry_id IS NOT NULL;
