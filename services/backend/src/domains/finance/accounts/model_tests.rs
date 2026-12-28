use chrono::{NaiveDate, Utc};

use super::{
    FinancialAccountInput, FinancialAccountOrderInput, FinancialAccountType,
    FinancialAccountsQueryInput, OpeningBalanceDraft, OpeningBalanceInput,
};

fn input(name: &str, account_type: &str, currency: &str) -> FinancialAccountInput {
    FinancialAccountInput {
        name: Some(name.to_string()),
        account_type: Some(account_type.to_string()),
        primary_currency_code: Some(currency.to_string()),
        opening_balance: None,
    }
}

fn input_with_opening_balance(amount: Option<&str>, date: Option<&str>) -> FinancialAccountInput {
    FinancialAccountInput {
        opening_balance: Some(OpeningBalanceInput {
            amount: amount.map(str::to_string),
            date: date.map(str::to_string),
        }),
        ..input("Girokonto", "bank", "EUR")
    }
}

#[test]
fn draft_trims_name_and_currency() {
    let draft = input("  Girokonto  ", "bank", " EUR ")
        .into_draft()
        .expect("valid input");

    assert_eq!(draft.name, "Girokonto");
    assert_eq!(draft.account_type, FinancialAccountType::Bank);
    assert_eq!(draft.primary_currency_code, "EUR");
}

#[test]
fn draft_accepts_every_account_type() {
    for (raw, expected) in [
        ("cash", FinancialAccountType::Cash),
        ("bank", FinancialAccountType::Bank),
        ("credit", FinancialAccountType::Credit),
        ("loan", FinancialAccountType::Loan),
        ("investment", FinancialAccountType::Investment),
    ] {
        let draft = input("Account", raw, "EUR")
            .into_draft()
            .expect("valid account type");

        assert_eq!(draft.account_type, expected);
    }
}

#[test]
fn draft_rejects_blank_name() {
    let error = input("   ", "cash", "EUR")
        .into_draft()
        .expect_err("blank name");

    assert_eq!(error.to_string(), "Missing required field: name");
}

#[test]
fn draft_rejects_name_longer_than_100_characters() {
    let error = input(&"ä".repeat(101), "cash", "EUR")
        .into_draft()
        .expect_err("name too long");

    assert_eq!(
        error.to_string(),
        "Field name must be at most 100 characters"
    );
}

#[test]
fn draft_accepts_name_with_exactly_100_characters() {
    let draft = input(&"ä".repeat(100), "cash", "EUR")
        .into_draft()
        .expect("100 characters are allowed");

    assert_eq!(draft.name.chars().count(), 100);
}

#[test]
fn draft_rejects_unknown_account_type() {
    let error = input("Savings", "savings", "EUR")
        .into_draft()
        .expect_err("unknown type");

    assert_eq!(
        error.to_string(),
        "Field accountType must be one of: cash, bank, credit, loan, investment"
    );
}

#[test]
fn draft_rejects_missing_account_type() {
    let error = FinancialAccountInput {
        account_type: None,
        ..input("Wallet", "cash", "EUR")
    }
    .into_draft()
    .expect_err("missing type");

    assert_eq!(error.to_string(), "Missing required field: accountType");
}

#[test]
fn draft_rejects_currency_that_is_not_three_uppercase_letters() {
    for currency in ["eur", "EU", "EURO", "E1R", ""] {
        let error = input("Wallet", "cash", currency)
            .into_draft()
            .expect_err("invalid currency");

        assert!(
            error.to_string().contains("primaryCurrencyCode"),
            "{currency:?} gave {error}"
        );
    }
}

#[test]
fn order_input_returns_account_ids_in_order() {
    let ids = FinancialAccountOrderInput {
        account_ids: Some(vec!["b".to_string(), "a".to_string()]),
    }
    .into_account_ids()
    .expect("valid order");

    assert_eq!(ids, ["b", "a"]);
}

#[test]
fn order_input_rejects_missing_account_ids() {
    let error = FinancialAccountOrderInput { account_ids: None }
        .into_account_ids()
        .expect_err("missing ids");

    assert_eq!(error.to_string(), "Missing required field: accountIds");
}

#[test]
fn order_input_rejects_duplicate_account_ids() {
    let error = FinancialAccountOrderInput {
        account_ids: Some(vec!["a".to_string(), "b".to_string(), "a".to_string()]),
    }
    .into_account_ids()
    .expect_err("duplicate ids");

    assert_eq!(
        error.to_string(),
        "Field accountIds must not contain duplicates"
    );
}

#[test]
fn draft_without_opening_balance_has_none() {
    let draft = input("Girokonto", "bank", "EUR")
        .into_draft()
        .expect("valid input");

    assert_eq!(draft.opening_balance, None);
}

#[test]
fn draft_accepts_signed_opening_balances() {
    for (amount, amount_minor_units) in [
        ("0", 0),
        ("-0.01", -1),
        ("12.5", 1_250),
        (" -1234.50 ", -123_450),
        ("999999999.99", 99_999_999_999),
        ("-999999999.99", -99_999_999_999),
    ] {
        let draft = input_with_opening_balance(Some(amount), Some("2026-12-28"))
            .into_draft()
            .unwrap_or_else(|error| panic!("{amount:?}: {error}"));

        assert_eq!(
            draft.opening_balance,
            Some(OpeningBalanceDraft {
                amount_minor_units,
                date: NaiveDate::from_ymd_opt(2026, 12, 28).expect("valid date"),
            }),
            "{amount:?}"
        );
    }
}

#[test]
fn draft_rejects_invalid_opening_balance_amounts() {
    for amount in [
        "",
        "-",
        "+1",
        "--1",
        "1,50",
        "1.234",
        // Cockpit sends these for `1.234,50` and `1.234.567`.
        "1.234.50",
        "1.234.567",
        "1.",
        ".5",
        "abc",
        "1000000000",
        "-1000000000",
        "99999999999999999999",
    ] {
        let error = input_with_opening_balance(Some(amount), Some("2026-12-28"))
            .into_draft()
            .expect_err(amount);

        assert!(
            error.to_string().contains("openingBalance.amount"),
            "{amount:?} gave {error}"
        );
    }
}

#[test]
fn draft_rejects_missing_opening_balance_amount() {
    let error = input_with_opening_balance(None, Some("2026-12-28"))
        .into_draft()
        .expect_err("missing amount");

    assert_eq!(
        error.to_string(),
        "Missing required field: openingBalance.amount"
    );
}

#[test]
fn draft_rejects_missing_or_invalid_opening_balance_date() {
    for date in [
        None,
        Some(""),
        Some("28.12.2026"),
        Some("2026-02-30"),
        Some("26-1-1"),
        Some("+12345-01-01"),
        Some("-9999-01-01"),
    ] {
        let error = input_with_opening_balance(Some("1"), date)
            .into_draft()
            .expect_err("invalid date");

        assert!(
            error.to_string().contains("openingBalance.date"),
            "{date:?} gave {error}"
        );
    }
}

#[test]
fn accounts_query_uses_the_given_date() {
    let date = FinancialAccountsQueryInput {
        date: Some("2026-12-28".to_string()),
    }
    .into_date()
    .expect("valid date");

    assert_eq!(date.to_string(), "2026-12-28");
}

#[test]
fn accounts_query_rejects_malformed_dates() {
    for date in ["", "today", "2026-02-30", "+12345-01-01", "-9999-01-01"] {
        FinancialAccountsQueryInput {
            date: Some(date.to_string()),
        }
        .into_date()
        .expect_err(date);
    }
}

#[test]
fn accounts_query_without_a_date_uses_the_current_utc_date() {
    let before = Utc::now().date_naive();
    let date = FinancialAccountsQueryInput { date: None }
        .into_date()
        .expect("default date");
    let after = Utc::now().date_naive();

    assert!(date == before || date == after, "{date}");
}
