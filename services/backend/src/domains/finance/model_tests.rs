use chrono::NaiveDate;

use super::{
    format_amount_minor_units, money, TransactionDirection, TransactionInput,
    TransactionsQueryInput,
};

#[test]
fn date_range_query_parses_iso_dates() {
    let query = TransactionsQueryInput {
        from: Some("2026-05-01".to_string()),
        to: Some("2026-05-31".to_string()),
    }
    .into_transactions_query()
    .expect("valid range");

    assert_eq!(query.from, "2026-05-01");
    assert_eq!(query.to, "2026-05-31");
    assert_eq!(
        query.start_inclusive,
        NaiveDate::from_ymd_opt(2026, 5, 1).unwrap()
    );
    assert_eq!(
        query.end_exclusive,
        NaiveDate::from_ymd_opt(2026, 6, 1).unwrap()
    );
}

#[test]
fn date_range_query_rejects_missing_from() {
    let error = TransactionsQueryInput {
        from: None,
        to: Some("2026-05-31".to_string()),
    }
    .into_transactions_query()
    .expect_err("missing from rejected");

    assert_eq!(error.code(), "bad_request");
}

#[test]
fn date_range_query_rejects_inverted_range() {
    let error = TransactionsQueryInput {
        from: Some("2026-05-31".to_string()),
        to: Some("2026-05-01".to_string()),
    }
    .into_transactions_query()
    .expect_err("inverted range rejected");

    assert_eq!(error.code(), "bad_request");
}

#[test]
fn date_range_query_rejects_invalid_format() {
    let error = TransactionsQueryInput {
        from: Some("2026-05".to_string()),
        to: Some("2026-05-31".to_string()),
    }
    .into_transactions_query()
    .expect_err("invalid format rejected");

    assert_eq!(error.code(), "bad_request");
}

#[test]
fn date_range_query_rejects_abbreviated_dates() {
    let error = TransactionsQueryInput {
        from: Some("26-5-1".to_string()),
        to: Some("2026-05-31".to_string()),
    }
    .into_transactions_query()
    .expect_err("abbreviated date rejected");

    assert_eq!(error.code(), "bad_request");
}

#[test]
fn transaction_input_parses_amount_to_minor_units() {
    let draft = TransactionInput {
        direction: Some(TransactionDirection::Expense),
        transaction_date: Some(NaiveDate::from_ymd_opt(2026, 5, 5).unwrap()),
        amount: Some("12.3".to_string()),
        description: Some(" Groceries ".to_string()),
        category: Some(" Food ".to_string()),
        note: None,
        financial_account_id: Some(" 0193-account ".to_string()),
    }
    .into_draft()
    .expect("valid transaction");

    assert_eq!(draft.amount_minor_units, 1230);
    assert_eq!(draft.description, "Groceries");
    assert_eq!(draft.category.as_deref(), Some("Food"));
}

#[test]
fn transaction_input_rejects_invalid_amounts() {
    for amount in [
        "0",
        "0.00",
        "-5",
        "+5",
        "12.345",
        "1.234.50",
        "1.234.567",
        "1000000000",
    ] {
        let error = TransactionInput {
            direction: Some(TransactionDirection::Expense),
            transaction_date: Some(NaiveDate::from_ymd_opt(2026, 5, 5).unwrap()),
            amount: Some(amount.to_string()),
            description: Some("Groceries".to_string()),
            category: None,
            note: None,
            financial_account_id: Some("0193-account".to_string()),
        }
        .into_draft()
        .expect_err(amount);

        assert_eq!(error.code(), "bad_request");
        assert!(
            error.to_string().contains("no thousands separators"),
            "{amount:?} gave {error}"
        );
    }
}

#[test]
fn amount_formatting_keeps_two_decimal_places() {
    assert_eq!(format_amount_minor_units(1200), "12.00");
    assert_eq!(format_amount_minor_units(1234), "12.34");
    assert_eq!(money(-1234).amount, "-12.34");
}

#[test]
fn transaction_input_keeps_trimmed_financial_account_id() {
    let draft = TransactionInput {
        direction: Some(TransactionDirection::Income),
        transaction_date: Some(NaiveDate::from_ymd_opt(2026, 5, 5).unwrap()),
        amount: Some("10".to_string()),
        description: Some("Salary".to_string()),
        category: None,
        note: None,
        financial_account_id: Some(" 0193-account ".to_string()),
    }
    .into_draft()
    .expect("valid transaction");

    assert_eq!(draft.financial_account_id, "0193-account");
}

#[test]
fn transaction_input_requires_financial_account_id() {
    let error = TransactionInput {
        direction: Some(TransactionDirection::Income),
        transaction_date: Some(NaiveDate::from_ymd_opt(2026, 5, 5).unwrap()),
        amount: Some("10".to_string()),
        description: Some("Salary".to_string()),
        category: None,
        note: None,
        financial_account_id: None,
    }
    .into_draft()
    .expect_err("missing account");

    assert_eq!(
        error.to_string(),
        "Missing required field: financialAccountId"
    );
}
