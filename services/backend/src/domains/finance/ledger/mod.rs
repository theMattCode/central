use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

use crate::domains::finance::model::{
    clean_optional_text, clean_required_text, money, parse_amount_minor_units, parse_iso_date,
    MoneyAmount,
};
use crate::error::ApiError;

#[cfg(test)]
mod model_tests;

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LedgerEntryKind {
    Income,
    Expense,
    /// Undoes all or part of an expense, for example a refund.
    ExpenseReversal,
    Transfer,
}

impl LedgerEntryKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Income => "income",
            Self::Expense => "expense",
            Self::ExpenseReversal => "expense_reversal",
            Self::Transfer => "transfer",
        }
    }
}

impl TryFrom<&str> for LedgerEntryKind {
    type Error = ApiError;

    fn try_from(value: &str) -> Result<Self, Self::Error> {
        match value {
            "income" => Ok(Self::Income),
            "expense" => Ok(Self::Expense),
            "expense_reversal" => Ok(Self::ExpenseReversal),
            "transfer" => Ok(Self::Transfer),
            _ => Err(ApiError::BadRequest(
                "Field entryKind must be one of: income, expense, expense_reversal, transfer"
                    .to_string(),
            )),
        }
    }
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LedgerEntry {
    pub id: String,
    pub entry_kind: LedgerEntryKind,
    pub transaction_date: NaiveDate,
    pub amount: String,
    pub currency_code: String,
    /// Only transfers can have none.
    pub description: Option<String>,
    pub category: Option<String>,
    pub note: Option<String>,
    /// The source account of a transfer.
    pub financial_account_id: String,
    pub financial_account_name: String,
    /// The destination account of a transfer.
    pub transfer_account_id: Option<String>,
    pub transfer_account_name: Option<String>,
    /// The expense an expense reversal refers to.
    pub related_ledger_entry: Option<RelatedLedgerEntry>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RelatedLedgerEntry {
    pub id: String,
    pub description: Option<String>,
    pub transaction_date: NaiveDate,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LedgerEntryDraft {
    pub entry_kind: LedgerEntryKind,
    pub transaction_date: NaiveDate,
    pub amount_minor_units: i64,
    pub description: Option<String>,
    pub category: Option<String>,
    pub note: Option<String>,
    pub financial_account_id: String,
    pub transfer_account_id: Option<String>,
    pub related_ledger_entry_id: Option<String>,
}

/// Raw request body. Fields are optional strings so that every validation error becomes a
/// `400` with the API error shape instead of a deserialization rejection.
#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LedgerEntryInput {
    pub entry_kind: Option<String>,
    pub transaction_date: Option<String>,
    pub amount: Option<String>,
    pub description: Option<String>,
    pub category: Option<String>,
    pub note: Option<String>,
    pub financial_account_id: Option<String>,
    pub transfer_account_id: Option<String>,
    pub related_ledger_entry_id: Option<String>,
}

impl LedgerEntryInput {
    /// Like `into_draft`, but income and expenses need a category. Entries from before that rule
    /// stay editable without one.
    pub fn into_new_draft(self) -> Result<LedgerEntryDraft, ApiError> {
        let draft = self.into_draft()?;
        let needs_category = matches!(
            draft.entry_kind,
            LedgerEntryKind::Income | LedgerEntryKind::Expense
        );
        if needs_category && draft.category.is_none() {
            return Err(ApiError::BadRequest(
                "Missing required field: category".to_string(),
            ));
        }

        Ok(draft)
    }

    pub fn into_draft(self) -> Result<LedgerEntryDraft, ApiError> {
        let entry_kind = clean_required_text(self.entry_kind, "entryKind")?;
        let entry_kind = LedgerEntryKind::try_from(entry_kind.as_str())?;
        let is_transfer = entry_kind == LedgerEntryKind::Transfer;
        let transaction_date = clean_required_text(self.transaction_date, "transactionDate")?;
        let transaction_date = parse_iso_date(&transaction_date).ok_or_else(|| {
            ApiError::BadRequest(
                "Field transactionDate must be formatted as YYYY-MM-DD".to_string(),
            )
        })?;
        let amount = clean_required_text(self.amount, "amount")?;
        let financial_account_id =
            clean_required_text(self.financial_account_id, "financialAccountId")?;

        let description = if is_transfer {
            clean_optional_text(self.description, "description")?
        } else {
            Some(clean_required_text(self.description, "description")?)
        };
        let category = if is_transfer {
            reject_field(self.category, "category", entry_kind)?
        } else {
            clean_optional_text(self.category, "category")?
        };
        let transfer_account_id = if is_transfer {
            Some(clean_required_text(
                self.transfer_account_id,
                "transferAccountId",
            )?)
        } else {
            reject_field(self.transfer_account_id, "transferAccountId", entry_kind)?
        };
        if transfer_account_id
            .as_ref()
            .is_some_and(|id| id.eq_ignore_ascii_case(&financial_account_id))
        {
            return Err(ApiError::BadRequest(
                "Field transferAccountId must differ from financialAccountId".to_string(),
            ));
        }
        let related_ledger_entry_id = if entry_kind == LedgerEntryKind::ExpenseReversal {
            clean_optional_text(self.related_ledger_entry_id, "relatedLedgerEntryId")?
        } else {
            reject_field(
                self.related_ledger_entry_id,
                "relatedLedgerEntryId",
                entry_kind,
            )?
        };

        Ok(LedgerEntryDraft {
            entry_kind,
            transaction_date,
            amount_minor_units: parse_amount_minor_units(&amount)?,
            description,
            category,
            note: clean_optional_text(self.note, "note")?,
            financial_account_id,
            transfer_account_id,
            related_ledger_entry_id,
        })
    }
}

/// Always `None`, or an error if the field has a value.
fn reject_field(
    input: Option<String>,
    field: &str,
    entry_kind: LedgerEntryKind,
) -> Result<Option<String>, ApiError> {
    match input {
        Some(_) => Err(ApiError::BadRequest(format!(
            "Field {field} is not allowed for entry kind {}",
            entry_kind.as_str()
        ))),
        None => Ok(None),
    }
}

#[derive(Debug, Deserialize, Clone)]
pub struct LedgerEntriesQueryInput {
    pub from: Option<String>,
    pub to: Option<String>,
}

#[derive(Debug, Clone)]
pub struct LedgerEntriesQuery {
    pub from: String,
    pub to: String,
    pub start_inclusive: NaiveDate,
    pub end_exclusive: NaiveDate,
}

impl LedgerEntriesQueryInput {
    pub fn into_query(self) -> Result<LedgerEntriesQuery, ApiError> {
        let from = required_iso_date(self.from, "from")?;
        let to = required_iso_date(self.to, "to")?;

        if to < from {
            return Err(ApiError::BadRequest(
                "Query parameter to must not be before from".to_string(),
            ));
        }

        let end_exclusive = to.succ_opt().ok_or_else(|| {
            ApiError::BadRequest("Query parameter to is out of supported range".to_string())
        })?;

        Ok(LedgerEntriesQuery {
            from: from.to_string(),
            to: to.to_string(),
            start_inclusive: from,
            end_exclusive,
        })
    }
}

fn required_iso_date(input: Option<String>, field: &str) -> Result<NaiveDate, ApiError> {
    let value = input
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            ApiError::BadRequest(format!("Missing required query parameter: {field}"))
        })?;

    parse_iso_date(&value).ok_or_else(|| {
        ApiError::BadRequest(format!(
            "Query parameter {field} must be formatted as YYYY-MM-DD"
        ))
    })
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LedgerSummary {
    pub income_total: MoneyAmount,
    /// Expenses minus their reversals; negative if the reversals exceed the expenses.
    pub expense_total: MoneyAmount,
    pub net_total: MoneyAmount,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LedgerEntryListResponse {
    pub from: String,
    pub to: String,
    pub summary: LedgerSummary,
    pub entries: Vec<LedgerEntry>,
}

pub fn summarize(query: &LedgerEntriesQuery, entries: Vec<LedgerEntry>) -> LedgerEntryListResponse {
    let mut income_minor_units = 0;
    let mut expense_minor_units = 0;
    for entry in &entries {
        let amount_minor_units = parse_amount_minor_units(&entry.amount).unwrap_or(0);
        match entry.entry_kind {
            LedgerEntryKind::Income => income_minor_units += amount_minor_units,
            LedgerEntryKind::Expense => expense_minor_units += amount_minor_units,
            LedgerEntryKind::ExpenseReversal => expense_minor_units -= amount_minor_units,
            LedgerEntryKind::Transfer => {}
        }
    }

    LedgerEntryListResponse {
        from: query.from.clone(),
        to: query.to.clone(),
        summary: LedgerSummary {
            income_total: money(income_minor_units),
            expense_total: money(expense_minor_units),
            net_total: money(income_minor_units - expense_minor_units),
        },
        entries,
    }
}
