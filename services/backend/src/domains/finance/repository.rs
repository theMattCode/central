use std::{sync::Arc, time::Duration};

use chrono::{Datelike, Months, NaiveDate};
use tokio_postgres::{config::Host, error::SqlState, Client, NoTls, Row};
use tracing::{error, info, warn};

use crate::domains::finance::accounts::{
    FinancialAccount, FinancialAccountDraft, FinancialAccountStatus, FinancialAccountStore,
    FinancialAccountType, FinancialAccountWithBalance, OpeningBalance, OpeningBalanceDraft,
};
use crate::domains::finance::balances::{AccountBalance, BalanceForecast};
use crate::domains::finance::contracts::FinanceDataStore;
use crate::domains::finance::ledger::{
    summarize, LedgerEntriesQuery, LedgerEntry, LedgerEntryDraft, LedgerEntryKind,
    LedgerEntryListResponse, RelatedLedgerEntry,
};
use crate::domains::finance::model::{format_amount_minor_units, MoneyAmount};
use crate::error::ApiError;

const DB_CONNECT_MAX_ATTEMPTS: usize = 10;
const DB_CONNECT_RETRY_DELAY: Duration = Duration::from_secs(1);

const FINANCIAL_ACCOUNT_COLUMNS: &str = r#"
  id::text,
  name,
  account_type,
  primary_currency_code,
  display_order,
  status,
  archived_at,
  opening_balance_minor_units,
  opening_balance_date,
  created_at,
  updated_at
"#;

const FINANCIAL_ACCOUNT_ORDER: &str = "status = 'archived', display_order, name, id";

/// Balances on `$1` with a forecast for `$2`, the last day of the same month. Entries before the
/// opening date are already part of the opening balance. The balance columns are null for
/// accounts whose opening balance is missing or applies later.
const SELECT_ACCOUNTS_WITH_BALANCE_SQL: &str = r#"
SELECT {columns}, current_minor_units, month_end_minor_units, has_upcoming_entries
FROM service_finance.financial_accounts AS accounts
LEFT JOIN LATERAL (
  SELECT
    (accounts.opening_balance_minor_units
      + COALESCE(sum(signed_minor_units) FILTER (WHERE transaction_date <= $1), 0)
    )::bigint AS current_minor_units,
    (accounts.opening_balance_minor_units
      + COALESCE(sum(signed_minor_units), 0)
    )::bigint AS month_end_minor_units,
    COALESCE(bool_or(transaction_date > $1), false) AS has_upcoming_entries
  FROM (
    SELECT
      transaction_date,
      CASE
        WHEN entry_kind IN ('income', 'expense_reversal') OR transfer_account_id = accounts.id
          THEN amount_minor_units
        ELSE -amount_minor_units
      END AS signed_minor_units
    FROM service_finance.ledger_entries
    WHERE accounts.id IN (financial_account_id, transfer_account_id)
      AND entry_status = 'confirmed'
      AND transaction_date BETWEEN accounts.opening_balance_date AND $2
  ) AS entries
) AS balances ON accounts.opening_balance_date <= $1
ORDER BY {order}
"#;

/// Final select of every ledger entry query; the queried entry is always aliased `entry` and its
/// category `category`. Each query joins the category itself, because a statement can't read a
/// category it has just written from the table.
const LEDGER_ENTRY_COLUMNS: &str = r#"
  entry.id::text AS id,
  entry.entry_kind,
  entry.transaction_date,
  entry.description,
  category.name AS category,
  entry.note,
  entry.amount_minor_units,
  entry.currency_code,
  entry.financial_account_id::text AS financial_account_id,
  accounts.name AS financial_account_name,
  entry.transfer_account_id::text AS transfer_account_id,
  transfer_accounts.name AS transfer_account_name,
  related.id::text AS related_id,
  related.description AS related_description,
  related.transaction_date AS related_transaction_date,
  entry.created_at,
  entry.updated_at
"#;

const LEDGER_ENTRY_JOINS: &str = r#"
LEFT JOIN service_finance.financial_accounts AS accounts
  ON accounts.id = entry.financial_account_id
LEFT JOIN service_finance.financial_accounts AS transfer_accounts
  ON transfer_accounts.id = entry.transfer_account_id
LEFT JOIN service_finance.ledger_entries AS related
  ON related.id = entry.related_ledger_entry_id
"#;

const SELECT_LEDGER_ENTRIES_SQL: &str = r#"
SELECT {columns}
FROM service_finance.ledger_entries AS entry
LEFT JOIN service_finance.categories AS category ON category.id = entry.category_id
{joins}
WHERE entry.transaction_date >= $1
  AND entry.transaction_date < $2
  AND entry.entry_status = 'confirmed'
ORDER BY entry.transaction_date DESC, entry.created_at DESC, entry.id DESC
"#;

/// The entry and its category are only written if all references are valid: active EUR accounts and
/// a confirmed expense, which stays locked so that it can't change meanwhile. The `*_valid` columns
/// tell which reference was rejected.
const INSERT_LEDGER_ENTRY_SQL: &str = r#"
WITH account AS (
  SELECT id, primary_currency_code
  FROM service_finance.financial_accounts
  WHERE id = $7::text::uuid AND status = 'active' AND primary_currency_code = 'EUR'
),
transfer_account AS (
  SELECT id
  FROM service_finance.financial_accounts
  WHERE id = $8::text::uuid AND status = 'active' AND primary_currency_code = 'EUR'
),
expense AS (
  SELECT id
  FROM service_finance.ledger_entries
  WHERE id = $9::text::uuid AND entry_kind = 'expense' AND entry_status = 'confirmed'
  FOR SHARE
),
validation AS (
  SELECT
    EXISTS (SELECT 1 FROM account) AS account_valid,
    $8::text IS NULL OR EXISTS (SELECT 1 FROM transfer_account) AS transfer_account_valid,
    $9::text IS NULL OR EXISTS (SELECT 1 FROM expense) AS related_entry_valid
),
category AS (
  INSERT INTO service_finance.categories (name)
  SELECT $6::text
  FROM account, validation
  WHERE $6::text IS NOT NULL
    AND validation.transfer_account_valid
    AND validation.related_entry_valid
  ON CONFLICT (
    (COALESCE(parent_category_id, '00000000-0000-0000-0000-000000000000'::uuid)),
    lower(name)
  )
  DO UPDATE SET name = EXCLUDED.name, updated_at = now()
  RETURNING id, name
),
inserted_entry AS (
  INSERT INTO service_finance.ledger_entries (
    entry_kind,
    entry_status,
    source_type,
    financial_account_id,
    transfer_account_id,
    related_ledger_entry_id,
    category_id,
    transaction_date,
    description,
    note,
    amount_minor_units,
    currency_code
  )
  SELECT $1, 'confirmed', 'manual', account.id, $8::text::uuid, $9::text::uuid,
    (SELECT id FROM category), $2, $3, $4, $5, account.primary_currency_code
  FROM account, validation
  WHERE validation.transfer_account_valid AND validation.related_entry_valid
  RETURNING *
)
SELECT validation.*, {columns}
FROM validation
LEFT JOIN inserted_entry AS entry ON true
LEFT JOIN category ON true
{joins}
"#;

/// Like inserting, but an entry may keep an account it already has in the same role even if that
/// account has been archived since. `found` tells an unknown entry apart from invalid references.
/// Reversals lose their link if the entry is no longer an expense. This misses a reversal that
/// another connection links at the same moment; the repository has only one connection.
const UPDATE_LEDGER_ENTRY_SQL: &str = r#"
WITH target AS (
  SELECT id, financial_account_id, transfer_account_id
  FROM service_finance.ledger_entries
  WHERE id = $10::text::uuid AND entry_status = 'confirmed'
  FOR UPDATE
),
account AS (
  SELECT accounts.id, accounts.primary_currency_code
  FROM service_finance.financial_accounts AS accounts, target
  WHERE accounts.id = $7::text::uuid
    AND accounts.primary_currency_code = 'EUR'
    AND (accounts.status = 'active' OR accounts.id = target.financial_account_id)
),
transfer_account AS (
  SELECT accounts.id
  FROM service_finance.financial_accounts AS accounts, target
  WHERE accounts.id = $8::text::uuid
    AND accounts.primary_currency_code = 'EUR'
    AND (accounts.status = 'active' OR accounts.id = target.transfer_account_id)
),
expense AS (
  SELECT id
  FROM service_finance.ledger_entries
  WHERE id = $9::text::uuid
    AND id <> $10::text::uuid
    AND entry_kind = 'expense'
    AND entry_status = 'confirmed'
  FOR SHARE
),
validation AS (
  SELECT
    EXISTS (SELECT 1 FROM target) AS found,
    EXISTS (SELECT 1 FROM account) AS account_valid,
    $8::text IS NULL OR EXISTS (SELECT 1 FROM transfer_account) AS transfer_account_valid,
    $9::text IS NULL OR EXISTS (SELECT 1 FROM expense) AS related_entry_valid
),
category AS (
  INSERT INTO service_finance.categories (name)
  SELECT $6::text
  FROM account, validation
  WHERE $6::text IS NOT NULL
    AND validation.transfer_account_valid
    AND validation.related_entry_valid
  ON CONFLICT (
    (COALESCE(parent_category_id, '00000000-0000-0000-0000-000000000000'::uuid)),
    lower(name)
  )
  DO UPDATE SET name = EXCLUDED.name, updated_at = now()
  RETURNING id, name
),
updated_entry AS (
  UPDATE service_finance.ledger_entries AS entries
  SET
    entry_kind = $1,
    transaction_date = $2,
    description = $3,
    note = $4,
    amount_minor_units = $5,
    category_id = (SELECT id FROM category),
    financial_account_id = account.id,
    transfer_account_id = $8::text::uuid,
    related_ledger_entry_id = $9::text::uuid,
    currency_code = account.primary_currency_code,
    updated_at = now()
  FROM target, account, validation
  WHERE entries.id = target.id
    AND validation.transfer_account_valid
    AND validation.related_entry_valid
  RETURNING entries.*
),
unlinked_reversals AS (
  UPDATE service_finance.ledger_entries AS reversals
  SET related_ledger_entry_id = NULL
  FROM updated_entry
  WHERE reversals.related_ledger_entry_id = updated_entry.id
    AND updated_entry.entry_kind <> 'expense'
)
SELECT validation.*, {columns}
FROM validation
LEFT JOIN updated_entry AS entry ON true
LEFT JOIN category ON true
{joins}
"#;

const DELETE_LEDGER_ENTRY_SQL: &str = r#"
DELETE FROM service_finance.ledger_entries
WHERE id = $1::text::uuid AND entry_status = 'confirmed'
"#;

#[derive(Clone)]
pub struct FinanceRepository {
    client: Arc<Client>,
}

const SELECT_CATEGORY_NAMES_SQL: &str = r#"
SELECT name
FROM service_finance.categories
WHERE status = 'active' AND parent_category_id IS NULL
ORDER BY lower(name)
"#;

impl FinanceRepository {
    pub async fn connect(database_url: &str) -> Result<Self, ApiError> {
        let db_target = redact_database_target(database_url);
        let mut attempt = 1_usize;
        let (client, connection) = loop {
            match tokio_postgres::connect(database_url, NoTls).await {
                Ok(connected) => break connected,
                Err(error) if attempt < DB_CONNECT_MAX_ATTEMPTS => {
                    warn!(
                        attempt,
                        max_attempts = DB_CONNECT_MAX_ATTEMPTS,
                        retry_delay_seconds = DB_CONNECT_RETRY_DELAY.as_secs(),
                        database_target = %db_target,
                        error = %error,
                        error_debug = ?error,
                        "Failed to connect to PostgreSQL database; retrying"
                    );
                    tokio::time::sleep(DB_CONNECT_RETRY_DELAY).await;
                    attempt += 1;
                }
                Err(error) => {
                    return Err(ApiError::Internal(format!(
            "Failed to connect to PostgreSQL database ({db_target}) after {attempt} attempts: {error}"
          )));
                }
            }
        };

        tokio::spawn(async move {
            if let Err(error) = connection.await {
                error!("PostgreSQL connection terminated: {error}");
            }
        });

        info!(
            attempt,
            database_target = %db_target,
            "Connected to PostgreSQL for finance persistence"
        );

        Ok(Self {
            client: Arc::new(client),
        })
    }

    async fn list_ledger_entries(
        &self,
        query: &LedgerEntriesQuery,
    ) -> Result<LedgerEntryListResponse, ApiError> {
        let rows = self
            .client
            .query(
                &ledger_entry_sql(SELECT_LEDGER_ENTRIES_SQL),
                &[&query.start_inclusive, &query.end_exclusive],
            )
            .await
            .map_err(|error| {
                ApiError::Internal(format!(
                    "Failed to list ledger entries from {} to {}: {error}",
                    query.from, query.to
                ))
            })?;

        let entries = rows
            .iter()
            .map(row_to_ledger_entry)
            .collect::<Result<Vec<_>, _>>()?;

        Ok(summarize(query, entries))
    }

    async fn create_ledger_entry(&self, draft: &LedgerEntryDraft) -> Result<LedgerEntry, ApiError> {
        check_reference_ids(draft)?;

        let row = self
            .client
            .query_one(
                &ledger_entry_sql(INSERT_LEDGER_ENTRY_SQL),
                &[
                    &draft.entry_kind.as_str(),
                    &draft.transaction_date,
                    &draft.description,
                    &draft.note,
                    &draft.amount_minor_units,
                    &draft.category,
                    &draft.financial_account_id,
                    &draft.transfer_account_id,
                    &draft.related_ledger_entry_id,
                ],
            )
            .await
            .map_err(|error| {
                ApiError::Internal(format!("Failed to create ledger entry: {error}"))
            })?;

        check_references(&row)?;
        row_to_ledger_entry(&row)
    }

    async fn update_ledger_entry(
        &self,
        id: &str,
        draft: &LedgerEntryDraft,
    ) -> Result<LedgerEntry, ApiError> {
        if !is_uuid(id) {
            return Err(ledger_entry_not_found(id));
        }
        check_reference_ids(draft)?;

        let row = self
            .client
            .query_one(
                &ledger_entry_sql(UPDATE_LEDGER_ENTRY_SQL),
                &[
                    &draft.entry_kind.as_str(),
                    &draft.transaction_date,
                    &draft.description,
                    &draft.note,
                    &draft.amount_minor_units,
                    &draft.category,
                    &draft.financial_account_id,
                    &draft.transfer_account_id,
                    &draft.related_ledger_entry_id,
                    &id,
                ],
            )
            .await
            .map_err(|error| {
                ApiError::Internal(format!("Failed to update ledger entry {id}: {error}"))
            })?;

        if !row.get::<_, bool>("found") {
            return Err(ledger_entry_not_found(id));
        }
        check_references(&row)?;
        row_to_ledger_entry(&row)
    }

    async fn delete_ledger_entry(&self, id: &str) -> Result<(), ApiError> {
        if !is_uuid(id) {
            return Err(ledger_entry_not_found(id));
        }

        let affected_rows = self
            .client
            .execute(DELETE_LEDGER_ENTRY_SQL, &[&id])
            .await
            .map_err(|error| {
                ApiError::Internal(format!("Failed to delete ledger entry {id}: {error}"))
            })?;

        if affected_rows == 0 {
            return Err(ledger_entry_not_found(id));
        }

        Ok(())
    }
}

fn ledger_entry_sql(template: &str) -> String {
    template
        .replace("{columns}", LEDGER_ENTRY_COLUMNS)
        .replace("{joins}", LEDGER_ENTRY_JOINS)
}

fn ledger_entry_not_found(id: &str) -> ApiError {
    ApiError::NotFound(format!("Ledger entry {id} was not found"))
}

fn invalid_account(field: &str) -> ApiError {
    ApiError::BadRequest(format!(
        "Field {field} must reference an active EUR financial account"
    ))
}

fn invalid_related_entry() -> ApiError {
    ApiError::BadRequest("Field relatedLedgerEntryId must reference another expense".to_string())
}

/// A malformed id can't match anything, so it is reported like an unknown one. PostgreSQL would
/// not tell which id it could not parse.
fn check_reference_ids(draft: &LedgerEntryDraft) -> Result<(), ApiError> {
    let is_valid = |id: &Option<String>| id.as_deref().is_none_or(is_uuid);
    if !is_uuid(&draft.financial_account_id) {
        return Err(invalid_account("financialAccountId"));
    }
    if !is_valid(&draft.transfer_account_id) {
        return Err(invalid_account("transferAccountId"));
    }
    if !is_valid(&draft.related_ledger_entry_id) {
        return Err(invalid_related_entry());
    }

    Ok(())
}

/// Reads the `*_valid` columns of an insert or update.
fn check_references(row: &Row) -> Result<(), ApiError> {
    if !row.get::<_, bool>("account_valid") {
        return Err(invalid_account("financialAccountId"));
    }
    if !row.get::<_, bool>("transfer_account_valid") {
        return Err(invalid_account("transferAccountId"));
    }
    if !row.get::<_, bool>("related_entry_valid") {
        return Err(invalid_related_entry());
    }

    Ok(())
}

fn is_uuid(value: &str) -> bool {
    value.len() == 36
        && value.chars().enumerate().all(|(index, char)| match index {
            8 | 13 | 18 | 23 => char == '-',
            _ => char.is_ascii_hexdigit(),
        })
}

fn row_to_ledger_entry(row: &Row) -> Result<LedgerEntry, ApiError> {
    let entry_kind = row.get::<_, &str>("entry_kind");
    let entry_kind = LedgerEntryKind::try_from(entry_kind)
        .map_err(|_| ApiError::Internal(format!("Unsupported ledger entry kind: {entry_kind}")))?;
    let related_ledger_entry =
        row.get::<_, Option<String>>("related_id")
            .map(|id| RelatedLedgerEntry {
                id,
                description: row.get("related_description"),
                transaction_date: row.get("related_transaction_date"),
            });

    Ok(LedgerEntry {
        id: row.get("id"),
        entry_kind,
        transaction_date: row.get("transaction_date"),
        amount: format_amount_minor_units(row.get("amount_minor_units")),
        currency_code: row.get::<_, String>("currency_code").trim().to_string(),
        description: row.get("description"),
        category: row.get("category"),
        note: row.get("note"),
        financial_account_id: row.get("financial_account_id"),
        financial_account_name: row.get("financial_account_name"),
        transfer_account_id: row.get("transfer_account_id"),
        transfer_account_name: row.get("transfer_account_name"),
        related_ledger_entry,
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
    })
}

fn redact_database_target(database_url: &str) -> String {
    let parsed = match database_url.parse::<tokio_postgres::Config>() {
        Ok(config) => config,
        Err(_) => return "<invalid database url>".to_string(),
    };

    let host = parsed
        .get_hosts()
        .first()
        .map(|value| match value {
            Host::Tcp(host) => host.clone(),
            Host::Unix(path) => path.display().to_string(),
        })
        .unwrap_or_else(|| "<unknown-host>".to_string());
    let port = parsed.get_ports().first().copied().unwrap_or(5432);
    let database = parsed.get_dbname().unwrap_or("<unknown-db>");

    format!("{host}:{port}/{database}")
}

#[async_trait::async_trait]
impl FinanceDataStore for FinanceRepository {
    async fn list_ledger_entries(
        &self,
        query: &LedgerEntriesQuery,
    ) -> Result<LedgerEntryListResponse, ApiError> {
        FinanceRepository::list_ledger_entries(self, query).await
    }

    async fn create_ledger_entry(&self, draft: &LedgerEntryDraft) -> Result<LedgerEntry, ApiError> {
        FinanceRepository::create_ledger_entry(self, draft).await
    }

    async fn update_ledger_entry(
        &self,
        id: &str,
        draft: &LedgerEntryDraft,
    ) -> Result<LedgerEntry, ApiError> {
        FinanceRepository::update_ledger_entry(self, id, draft).await
    }

    async fn delete_ledger_entry(&self, id: &str) -> Result<(), ApiError> {
        FinanceRepository::delete_ledger_entry(self, id).await
    }

    async fn list_category_names(&self) -> Result<Vec<String>, ApiError> {
        let rows = self
            .client
            .query(SELECT_CATEGORY_NAMES_SQL, &[])
            .await
            .map_err(|error| ApiError::Internal(format!("Failed to list categories: {error}")))?;

        Ok(rows.iter().map(|row| row.get("name")).collect())
    }
}

#[async_trait::async_trait]
impl FinancialAccountStore for FinanceRepository {
    async fn list_financial_accounts(
        &self,
        date: NaiveDate,
    ) -> Result<Vec<FinancialAccountWithBalance>, ApiError> {
        let month_end = last_day_of_month(date)?;
        let sql = SELECT_ACCOUNTS_WITH_BALANCE_SQL
            .replace("{columns}", FINANCIAL_ACCOUNT_COLUMNS)
            .replace("{order}", FINANCIAL_ACCOUNT_ORDER);
        let rows = self
            .client
            .query(&sql, &[&date, &month_end])
            .await
            .map_err(|error| {
                ApiError::Internal(format!("Failed to list financial accounts: {error}"))
            })?;

        rows.iter()
            .map(|row| {
                let account = row_to_financial_account(row)?;
                let balance = row_to_balance(row, &account.primary_currency_code, month_end);
                Ok(FinancialAccountWithBalance { account, balance })
            })
            .collect()
    }

    async fn create_financial_account(
        &self,
        draft: &FinancialAccountDraft,
    ) -> Result<FinancialAccount, ApiError> {
        // New accounts go to the end of the active order.
        let sql = format!(
            "INSERT INTO service_finance.financial_accounts
               (name, account_type, primary_currency_code, opening_balance_minor_units,
                opening_balance_date, display_order)
             SELECT $1, $2, $3, $4::bigint, $5::date, COALESCE(max(display_order) + 1, 0)
             FROM service_finance.financial_accounts
             WHERE status = 'active'
             RETURNING {FINANCIAL_ACCOUNT_COLUMNS}"
        );
        let (opening_minor_units, opening_date) = opening_balance_columns(draft);
        let row = self
            .client
            .query_one(
                &sql,
                &[
                    &draft.name,
                    &draft.account_type.as_str(),
                    &draft.primary_currency_code,
                    &opening_minor_units,
                    &opening_date,
                ],
            )
            .await
            .map_err(|error| {
                ApiError::Internal(format!("Failed to create financial account: {error}"))
            })?;

        row_to_financial_account(&row)
    }

    async fn update_financial_account(
        &self,
        id: &str,
        draft: &FinancialAccountDraft,
    ) -> Result<FinancialAccount, ApiError> {
        let sql = format!(
            "UPDATE service_finance.financial_accounts
             SET name = $2, account_type = $3, primary_currency_code = $4,
                 opening_balance_minor_units = $5, opening_balance_date = $6, updated_at = now()
             WHERE id = $1::text::uuid
             RETURNING {FINANCIAL_ACCOUNT_COLUMNS}"
        );
        let (opening_minor_units, opening_date) = opening_balance_columns(draft);
        let row = self
            .client
            .query_opt(
                &sql,
                &[
                    &id,
                    &draft.name,
                    &draft.account_type.as_str(),
                    &draft.primary_currency_code,
                    &opening_minor_units,
                    &opening_date,
                ],
            )
            .await
            .map_err(|error| match error.code() {
                // Ledger entries and balance snapshots reference (account id, currency).
                Some(&SqlState::FOREIGN_KEY_VIOLATION) => ApiError::Conflict(
                    "The currency of a financial account with entries can't be changed".to_string(),
                ),
                _ => financial_account_error(id, "update", error),
            })?
            .ok_or_else(|| financial_account_not_found(id))?;

        row_to_financial_account(&row)
    }

    async fn archive_financial_account(&self, id: &str) -> Result<FinancialAccount, ApiError> {
        // Timestamps only move when the status actually changes, which keeps repeats idempotent.
        let sql = format!(
            "UPDATE service_finance.financial_accounts
             SET status = 'archived',
                 archived_at = COALESCE(archived_at, now()),
                 updated_at = CASE WHEN status = 'active' THEN now() ELSE updated_at END
             WHERE id = $1::text::uuid
             RETURNING {FINANCIAL_ACCOUNT_COLUMNS}"
        );
        self.change_financial_account_status(&sql, id, "archive")
            .await
    }

    async fn restore_financial_account(&self, id: &str) -> Result<FinancialAccount, ApiError> {
        let sql = format!(
            "UPDATE service_finance.financial_accounts
             SET status = 'active',
                 archived_at = NULL,
                 display_order = CASE
                   WHEN status = 'archived' THEN (
                     SELECT COALESCE(max(display_order) + 1, 0)
                     FROM service_finance.financial_accounts
                     WHERE status = 'active'
                   )
                   ELSE display_order
                 END,
                 updated_at = CASE WHEN status = 'archived' THEN now() ELSE updated_at END
             WHERE id = $1::text::uuid
             RETURNING {FINANCIAL_ACCOUNT_COLUMNS}"
        );
        self.change_financial_account_status(&sql, id, "restore")
            .await
    }

    async fn reorder_financial_accounts(
        &self,
        account_ids: &[String],
    ) -> Result<Vec<FinancialAccount>, ApiError> {
        // One statement checks that the ids are exactly the active accounts and only then
        // updates, so a stale or partial list never leaves a half-applied order behind.
        const REORDER_SQL: &str = r#"
WITH input AS (
  SELECT id::uuid AS id, (position - 1)::integer AS display_order
  FROM unnest($1::text[]) WITH ORDINALITY AS ids(id, position)
),
active AS (
  SELECT id FROM service_finance.financial_accounts WHERE status = 'active'
),
validation AS (
  SELECT
    (SELECT count(*) FROM input) = (SELECT count(*) FROM active)
    AND (SELECT count(DISTINCT id) FROM input) = (SELECT count(*) FROM input)
    AND NOT EXISTS (SELECT id FROM input EXCEPT SELECT id FROM active) AS is_valid
),
updated AS (
  UPDATE service_finance.financial_accounts AS accounts
  SET display_order = input.display_order,
      updated_at = CASE
        WHEN accounts.display_order <> input.display_order THEN now()
        ELSE accounts.updated_at
      END
  FROM input, validation
  WHERE accounts.id = input.id AND validation.is_valid
  RETURNING accounts.id
)
SELECT is_valid FROM validation
"#;
        let invalid_ids = || {
            ApiError::BadRequest(
                "Field accountIds must contain every active financial account exactly once"
                    .to_string(),
            )
        };

        let is_valid: bool = self
            .client
            .query_one(REORDER_SQL, &[&account_ids])
            .await
            .map_err(|error| match error.code() {
                Some(&SqlState::INVALID_TEXT_REPRESENTATION) => invalid_ids(),
                _ => ApiError::Internal(format!("Failed to reorder financial accounts: {error}")),
            })?
            .get("is_valid");
        if !is_valid {
            return Err(invalid_ids());
        }

        let sql = format!(
            "SELECT {FINANCIAL_ACCOUNT_COLUMNS}
             FROM service_finance.financial_accounts
             ORDER BY {FINANCIAL_ACCOUNT_ORDER}"
        );
        let rows = self.client.query(&sql, &[]).await.map_err(|error| {
            ApiError::Internal(format!("Failed to list financial accounts: {error}"))
        })?;

        rows.iter().map(row_to_financial_account).collect()
    }
}

impl FinanceRepository {
    async fn change_financial_account_status(
        &self,
        sql: &str,
        id: &str,
        action: &str,
    ) -> Result<FinancialAccount, ApiError> {
        let row = self
            .client
            .query_opt(sql, &[&id])
            .await
            .map_err(|error| financial_account_error(id, action, error))?
            .ok_or_else(|| financial_account_not_found(id))?;

        row_to_financial_account(&row)
    }
}

fn financial_account_not_found(id: &str) -> ApiError {
    ApiError::NotFound(format!("Financial account {id} was not found"))
}

/// A malformed id can't match any account, so it is reported like an unknown one.
fn financial_account_error(id: &str, action: &str, error: tokio_postgres::Error) -> ApiError {
    match error.code() {
        Some(&SqlState::INVALID_TEXT_REPRESENTATION) => financial_account_not_found(id),
        _ => ApiError::Internal(format!(
            "Failed to {action} financial account {id}: {error}"
        )),
    }
}

fn opening_balance_columns(draft: &FinancialAccountDraft) -> (Option<i64>, Option<NaiveDate>) {
    draft
        .opening_balance
        .as_ref()
        .map(|opening| (opening.amount_minor_units, opening.date))
        .unzip()
}

fn last_day_of_month(date: NaiveDate) -> Result<NaiveDate, ApiError> {
    date.with_day(1)
        .and_then(|first| first.checked_add_months(Months::new(1)))
        .and_then(|next_month| next_month.pred_opt())
        .ok_or_else(|| ApiError::Internal(format!("Month of {date} is out of supported range")))
}

fn row_to_balance(row: &Row, currency_code: &str, month_end: NaiveDate) -> Option<AccountBalance> {
    let money = |amount_minor_units| MoneyAmount {
        amount: format_amount_minor_units(amount_minor_units),
        currency_code: currency_code.to_string(),
    };
    let current = row.get::<_, Option<i64>>("current_minor_units")?;
    let forecast = row
        .get::<_, Option<i64>>("month_end_minor_units")
        .filter(|_| row.get::<_, Option<bool>>("has_upcoming_entries") == Some(true));

    Some(AccountBalance {
        current: money(current),
        month_end_forecast: forecast.map(|amount_minor_units| BalanceForecast {
            money: money(amount_minor_units),
            date: month_end,
        }),
    })
}

fn row_to_opening_balance(row: &Row) -> Option<OpeningBalance> {
    let amount_minor_units = row.get::<_, Option<i64>>("opening_balance_minor_units")?;
    let date = row.get::<_, Option<NaiveDate>>("opening_balance_date")?;

    Some(OpeningBalance::from(&OpeningBalanceDraft {
        amount_minor_units,
        date,
    }))
}

fn row_to_financial_account(row: &Row) -> Result<FinancialAccount, ApiError> {
    let account_type =
        FinancialAccountType::try_from(row.get::<_, &str>("account_type")).map_err(|_| {
            ApiError::Internal(format!(
                "Unsupported financial account type: {}",
                row.get::<_, &str>("account_type")
            ))
        })?;

    Ok(FinancialAccount {
        id: row.get("id"),
        name: row.get("name"),
        account_type,
        primary_currency_code: row
            .get::<_, String>("primary_currency_code")
            .trim()
            .to_string(),
        display_order: row.get("display_order"),
        status: FinancialAccountStatus::try_from(row.get::<_, &str>("status"))?,
        archived_at: row.get("archived_at"),
        opening_balance: row_to_opening_balance(row),
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
    })
}
