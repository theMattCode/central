use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

use crate::domains::finance::balances::AccountBalance;
use crate::domains::finance::model::{
    clean_required_text, format_amount_minor_units, parse_signed_minor_units,
};
use crate::error::ApiError;

#[cfg(test)]
mod model_tests;

const MAX_NAME_CHARS: usize = 100;

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FinancialAccountType {
    Cash,
    Bank,
    Credit,
    Loan,
    Investment,
}

impl FinancialAccountType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Cash => "cash",
            Self::Bank => "bank",
            Self::Credit => "credit",
            Self::Loan => "loan",
            Self::Investment => "investment",
        }
    }
}

impl TryFrom<&str> for FinancialAccountType {
    type Error = ApiError;

    fn try_from(value: &str) -> Result<Self, Self::Error> {
        match value {
            "cash" => Ok(Self::Cash),
            "bank" => Ok(Self::Bank),
            "credit" => Ok(Self::Credit),
            "loan" => Ok(Self::Loan),
            "investment" => Ok(Self::Investment),
            _ => Err(ApiError::BadRequest(
                "Field accountType must be one of: cash, bank, credit, loan, investment"
                    .to_string(),
            )),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FinancialAccountStatus {
    Active,
    Archived,
}

impl TryFrom<&str> for FinancialAccountStatus {
    type Error = ApiError;

    fn try_from(value: &str) -> Result<Self, Self::Error> {
        match value {
            "active" => Ok(Self::Active),
            "archived" => Ok(Self::Archived),
            _ => Err(ApiError::Internal(format!(
                "Unsupported financial account status: {value}"
            ))),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FinancialAccount {
    pub id: String,
    pub name: String,
    pub account_type: FinancialAccountType,
    pub primary_currency_code: String,
    pub display_order: i32,
    pub status: FinancialAccountStatus,
    pub archived_at: Option<DateTime<Utc>>,
    pub opening_balance: Option<OpeningBalance>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Balance of an account at the start of `date`, in the account's currency. Debts are negative.
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OpeningBalance {
    pub amount: String,
    pub date: NaiveDate,
}

impl From<&OpeningBalanceDraft> for OpeningBalance {
    fn from(draft: &OpeningBalanceDraft) -> Self {
        Self {
            amount: format_amount_minor_units(draft.amount_minor_units),
            date: draft.date,
        }
    }
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FinancialAccountWithBalance {
    #[serde(flatten)]
    pub account: FinancialAccount,
    /// Missing without an opening balance and before its date.
    pub balance: Option<AccountBalance>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FinancialAccountWithBalanceListResponse {
    pub accounts: Vec<FinancialAccountWithBalance>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FinancialAccountListResponse {
    pub accounts: Vec<FinancialAccount>,
}

#[derive(Debug, Deserialize, Clone)]
pub struct FinancialAccountsQueryInput {
    pub date: Option<String>,
}

impl FinancialAccountsQueryInput {
    /// The date the balances are computed for; the current UTC date if there is none.
    pub fn into_date(self) -> Result<NaiveDate, ApiError> {
        match self.date {
            Some(date) => parse_iso_date(&date).ok_or_else(|| {
                ApiError::BadRequest(
                    "Query parameter date must be formatted as YYYY-MM-DD".to_string(),
                )
            }),
            None => Ok(Utc::now().date_naive()),
        }
    }
}

/// Raw request body. Fields are optional strings so that every validation error becomes a
/// `400` with the API error shape instead of a deserialization rejection.
#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FinancialAccountInput {
    pub name: Option<String>,
    pub account_type: Option<String>,
    pub primary_currency_code: Option<String>,
    pub opening_balance: Option<OpeningBalanceInput>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OpeningBalanceInput {
    pub amount: Option<String>,
    pub date: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpeningBalanceDraft {
    pub amount_minor_units: i64,
    pub date: NaiveDate,
}

impl OpeningBalanceInput {
    fn into_draft(self) -> Result<OpeningBalanceDraft, ApiError> {
        const AMOUNT_FIELD: &str = "openingBalance.amount";
        const DATE_FIELD: &str = "openingBalance.date";

        let amount = clean_required_text(self.amount, AMOUNT_FIELD)?;
        let date = clean_required_text(self.date, DATE_FIELD)?;

        Ok(OpeningBalanceDraft {
            amount_minor_units: parse_signed_minor_units(&amount, AMOUNT_FIELD)?,
            date: parse_iso_date(&date).ok_or_else(|| {
                ApiError::BadRequest(format!(
                    "Field {DATE_FIELD} must be formatted as YYYY-MM-DD"
                ))
            })?,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FinancialAccountDraft {
    pub name: String,
    pub account_type: FinancialAccountType,
    pub primary_currency_code: String,
    pub opening_balance: Option<OpeningBalanceDraft>,
}

impl FinancialAccountInput {
    pub fn into_draft(self) -> Result<FinancialAccountDraft, ApiError> {
        let name = clean_required_text(self.name, "name")?;
        if name.chars().count() > MAX_NAME_CHARS {
            return Err(ApiError::BadRequest(format!(
                "Field name must be at most {MAX_NAME_CHARS} characters"
            )));
        }
        let account_type = clean_required_text(self.account_type, "accountType")?;
        let primary_currency_code = parse_currency_code(self.primary_currency_code)?;
        let opening_balance = self
            .opening_balance
            .map(OpeningBalanceInput::into_draft)
            .transpose()?;

        Ok(FinancialAccountDraft {
            name,
            account_type: FinancialAccountType::try_from(account_type.as_str())?,
            primary_currency_code,
            opening_balance,
        })
    }
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FinancialAccountOrderInput {
    pub account_ids: Option<Vec<String>>,
}

impl FinancialAccountOrderInput {
    /// Checks the shape only; whether the ids are exactly the active accounts is up to the store.
    pub fn into_account_ids(self) -> Result<Vec<String>, ApiError> {
        let account_ids = self.account_ids.ok_or_else(|| {
            ApiError::BadRequest("Missing required field: accountIds".to_string())
        })?;
        let unique = account_ids.iter().collect::<std::collections::HashSet<_>>();
        if unique.len() != account_ids.len() {
            return Err(ApiError::BadRequest(
                "Field accountIds must not contain duplicates".to_string(),
            ));
        }

        Ok(account_ids)
    }
}

fn parse_currency_code(input: Option<String>) -> Result<String, ApiError> {
    let value = clean_required_text(input, "primaryCurrencyCode")?;
    if value.len() != 3 || !value.bytes().all(|byte| byte.is_ascii_uppercase()) {
        return Err(ApiError::BadRequest(
            "Field primaryCurrencyCode must be an ISO 4217 code like EUR".to_string(),
        ));
    }

    Ok(value)
}

/// Accepts only four-digit years, which chrono alone does not enforce.
fn parse_iso_date(value: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .ok()
        .filter(|date| date.to_string() == value)
}

#[async_trait::async_trait]
pub trait FinancialAccountStore: Send + Sync {
    /// Lists all accounts with their balance on `date`.
    async fn list_financial_accounts(
        &self,
        date: NaiveDate,
    ) -> Result<Vec<FinancialAccountWithBalance>, ApiError>;

    async fn create_financial_account(
        &self,
        draft: &FinancialAccountDraft,
    ) -> Result<FinancialAccount, ApiError>;

    async fn update_financial_account(
        &self,
        id: &str,
        draft: &FinancialAccountDraft,
    ) -> Result<FinancialAccount, ApiError>;

    /// Idempotent: archiving an archived account returns it unchanged.
    async fn archive_financial_account(&self, id: &str) -> Result<FinancialAccount, ApiError>;

    /// Idempotent: restoring an active account returns it unchanged. A restored account is
    /// appended to the end of the active order.
    async fn restore_financial_account(&self, id: &str) -> Result<FinancialAccount, ApiError>;

    /// Sets the display order of all active accounts to their position in `account_ids`, which
    /// must contain every active account exactly once. Returns all accounts in list order.
    async fn reorder_financial_accounts(
        &self,
        account_ids: &[String],
    ) -> Result<Vec<FinancialAccount>, ApiError>;
}
