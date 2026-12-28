use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

use crate::error::ApiError;

const CURRENCY_CODE: &str = "EUR";
const MAX_AMOUNT_MINOR_UNITS: i64 = 99_999_999_999;

#[derive(Debug, Deserialize, Clone)]
pub struct TransactionsQueryInput {
    pub from: Option<String>,
    pub to: Option<String>,
}

#[derive(Debug, Clone)]
pub struct TransactionsQuery {
    pub from: String,
    pub to: String,
    pub start_inclusive: NaiveDate,
    pub end_exclusive: NaiveDate,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum TransactionDirection {
    Income,
    Expense,
}

impl TransactionDirection {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Income => "income",
            Self::Expense => "expense",
        }
    }
}

impl TryFrom<String> for TransactionDirection {
    type Error = ApiError;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        match value.as_str() {
            "income" => Ok(Self::Income),
            "expense" => Ok(Self::Expense),
            _ => Err(ApiError::Internal(format!(
                "Stored transaction direction has unsupported value: {value}"
            ))),
        }
    }
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TransactionInput {
    pub direction: Option<TransactionDirection>,
    pub transaction_date: Option<NaiveDate>,
    pub amount: Option<String>,
    pub description: Option<String>,
    pub category: Option<String>,
    pub note: Option<String>,
    pub financial_account_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TransactionDraft {
    pub direction: TransactionDirection,
    pub transaction_date: NaiveDate,
    pub amount_minor_units: i64,
    pub description: String,
    pub category: Option<String>,
    pub note: Option<String>,
    pub financial_account_id: String,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MoneyAmount {
    pub amount: String,
    pub currency_code: String,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TransactionResponse {
    pub id: String,
    pub direction: TransactionDirection,
    pub transaction_date: NaiveDate,
    pub amount: String,
    pub currency_code: String,
    pub description: String,
    pub category: Option<String>,
    pub note: Option<String>,
    pub financial_account_id: String,
    pub financial_account_name: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TransactionSummary {
    pub income_total: MoneyAmount,
    pub expense_total: MoneyAmount,
    pub net_total: MoneyAmount,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TransactionListResponse {
    pub from: String,
    pub to: String,
    pub summary: TransactionSummary,
    pub transactions: Vec<TransactionResponse>,
}

impl TransactionsQueryInput {
    pub fn into_transactions_query(self) -> Result<TransactionsQuery, ApiError> {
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

        Ok(TransactionsQuery {
            from: from.to_string(),
            to: to.to_string(),
            start_inclusive: from,
            end_exclusive,
        })
    }
}

impl TransactionInput {
    pub fn into_draft(self) -> Result<TransactionDraft, ApiError> {
        let direction = self
            .direction
            .ok_or_else(|| ApiError::BadRequest("Missing required field: direction".to_string()))?;
        let transaction_date = self.transaction_date.ok_or_else(|| {
            ApiError::BadRequest("Missing required field: transactionDate".to_string())
        })?;
        let amount = self
            .amount
            .ok_or_else(|| ApiError::BadRequest("Missing required field: amount".to_string()))?;
        let description = clean_required_text(self.description, "description")?;
        let category = clean_optional_text(self.category, "category")?;
        let note = clean_optional_text(self.note, "note")?;
        let financial_account_id =
            clean_required_text(self.financial_account_id, "financialAccountId")?;

        Ok(TransactionDraft {
            direction,
            transaction_date,
            amount_minor_units: parse_amount_minor_units(&amount)?,
            description,
            category,
            note,
            financial_account_id,
        })
    }
}

pub fn format_amount_minor_units(amount_minor_units: i64) -> String {
    let sign = if amount_minor_units < 0 { "-" } else { "" };
    let absolute = amount_minor_units.abs();
    format!("{sign}{}.{:02}", absolute / 100, absolute % 100)
}

pub fn money(amount_minor_units: i64) -> MoneyAmount {
    MoneyAmount {
        amount: format_amount_minor_units(amount_minor_units),
        currency_code: CURRENCY_CODE.to_string(),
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

/// Accepts only the exact form `YYYY-MM-DD`; chrono alone also accepts shorter and signed years.
pub(in crate::domains::finance) fn parse_iso_date(value: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .ok()
        .filter(|date| value.len() == 10 && date.to_string() == value)
}

pub(in crate::domains::finance) fn clean_required_text(
    input: Option<String>,
    field: &str,
) -> Result<String, ApiError> {
    let value = input
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| ApiError::BadRequest(format!("Missing required field: {field}")))?;
    Ok(value)
}

fn clean_optional_text(input: Option<String>, field: &str) -> Result<Option<String>, ApiError> {
    match input.map(|value| value.trim().to_string()) {
        Some(value) if value.is_empty() => Err(ApiError::BadRequest(format!(
            "Field {field} must not be blank when provided"
        ))),
        Some(value) => Ok(Some(value)),
        None => Ok(None),
    }
}

fn parse_amount_minor_units(input: &str) -> Result<i64, ApiError> {
    parse_unsigned_minor_units(input.trim())
        .filter(|amount| *amount > 0)
        .ok_or_else(invalid_amount)
}

/// Like the amount of a transaction, but zero and a leading minus are allowed.
pub(in crate::domains::finance) fn parse_signed_minor_units(
    input: &str,
    field: &str,
) -> Result<i64, ApiError> {
    let value = input.trim();
    let amount = match value.strip_prefix('-') {
        Some(absolute) => parse_unsigned_minor_units(absolute).map(|amount| -amount),
        None => parse_unsigned_minor_units(value),
    };

    amount.ok_or_else(|| {
        ApiError::BadRequest(format!(
            "Field {field} must be between -999999999.99 and 999999999.99 with up to 2 decimal places and no thousands separators"
        ))
    })
}

/// Parses digits with up to two decimal places; `None` if malformed or above the maximum.
fn parse_unsigned_minor_units(value: &str) -> Option<i64> {
    let is_digits = |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
    let (major, fraction) = value.split_once('.').unwrap_or((value, "0"));
    if !is_digits(major) || !is_digits(fraction) || fraction.len() > 2 {
        return None;
    }

    let major = major.parse::<i64>().ok()?;
    let minor = format!("{fraction:0<2}").parse::<i64>().ok()?;
    let total = major.checked_mul(100)?.checked_add(minor)?;

    (total <= MAX_AMOUNT_MINOR_UNITS).then_some(total)
}

fn invalid_amount() -> ApiError {
    ApiError::BadRequest(
        "Field amount must be between 0.01 and 999999999.99 with up to 2 decimal places and no thousands separators"
            .to_string(),
    )
}

pub fn summarize(
    query: &TransactionsQuery,
    transactions: Vec<TransactionResponse>,
) -> TransactionListResponse {
    let income_minor_units = transactions
        .iter()
        .filter(|transaction| transaction.direction == TransactionDirection::Income)
        .map(|transaction| parse_response_amount(&transaction.amount))
        .sum::<i64>();
    let expense_minor_units = transactions
        .iter()
        .filter(|transaction| transaction.direction == TransactionDirection::Expense)
        .map(|transaction| parse_response_amount(&transaction.amount))
        .sum::<i64>();

    TransactionListResponse {
        from: query.from.clone(),
        to: query.to.clone(),
        summary: TransactionSummary {
            income_total: money(income_minor_units),
            expense_total: money(expense_minor_units),
            net_total: money(income_minor_units - expense_minor_units),
        },
        transactions,
    }
}

fn parse_response_amount(amount: &str) -> i64 {
    parse_amount_minor_units(amount).unwrap_or(0)
}

#[cfg(test)]
#[path = "model_tests.rs"]
mod tests;
