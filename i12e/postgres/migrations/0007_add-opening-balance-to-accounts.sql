ALTER TABLE service_finance.financial_accounts
  ADD COLUMN opening_balance_minor_units BIGINT NULL,
  ADD COLUMN opening_balance_date DATE NULL,
  -- Allowed: amount and date both set, or both NULL. Not allowed: only one of them.
  ADD CONSTRAINT financial_accounts_opening_balance_check CHECK (
    (opening_balance_minor_units IS NULL) = (opening_balance_date IS NULL)
  );
