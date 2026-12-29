use chrono::NaiveDate;
use serde::Serialize;

use crate::error::ApiError;

const CURRENCY_CODE: &str = "EUR";
const MAX_AMOUNT_MINOR_UNITS: i64 = 99_999_999_999;

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MoneyAmount {
    pub amount: String,
    pub currency_code: String,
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

pub(in crate::domains::finance) fn clean_optional_text(
    input: Option<String>,
    field: &str,
) -> Result<Option<String>, ApiError> {
    match input.map(|value| value.trim().to_string()) {
        Some(value) if value.is_empty() => Err(ApiError::BadRequest(format!(
            "Field {field} must not be blank when provided"
        ))),
        Some(value) => Ok(Some(value)),
        None => Ok(None),
    }
}

pub(in crate::domains::finance) fn parse_amount_minor_units(input: &str) -> Result<i64, ApiError> {
    parse_unsigned_minor_units(input.trim())
        .filter(|amount| *amount > 0)
        .ok_or_else(invalid_amount)
}

/// Like the amount of a ledger entry, but zero and a leading minus are allowed.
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

#[cfg(test)]
#[path = "model_tests.rs"]
mod tests;
