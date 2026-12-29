use chrono::{NaiveDate, Utc};

use super::{
    summarize, LedgerEntriesQueryInput, LedgerEntry, LedgerEntryDraft, LedgerEntryInput,
    LedgerEntryKind,
};
use crate::domains::finance::model::format_amount_minor_units;

#[test]
fn date_range_query_parses_iso_dates() {
    let query = LedgerEntriesQueryInput {
        from: Some("2026-05-01".to_string()),
        to: Some("2026-05-31".to_string()),
    }
    .into_query()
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
    let error = LedgerEntriesQueryInput {
        from: None,
        to: Some("2026-05-31".to_string()),
    }
    .into_query()
    .expect_err("missing from rejected");

    assert_eq!(error.code(), "bad_request");
}

#[test]
fn date_range_query_rejects_inverted_range() {
    let error = LedgerEntriesQueryInput {
        from: Some("2026-05-31".to_string()),
        to: Some("2026-05-01".to_string()),
    }
    .into_query()
    .expect_err("inverted range rejected");

    assert_eq!(error.code(), "bad_request");
}

#[test]
fn date_range_query_rejects_invalid_format() {
    let error = LedgerEntriesQueryInput {
        from: Some("2026-05".to_string()),
        to: Some("2026-05-31".to_string()),
    }
    .into_query()
    .expect_err("invalid format rejected");

    assert_eq!(error.code(), "bad_request");
}

#[test]
fn date_range_query_rejects_abbreviated_dates() {
    let error = LedgerEntriesQueryInput {
        from: Some("26-5-1".to_string()),
        to: Some("2026-05-31".to_string()),
    }
    .into_query()
    .expect_err("abbreviated date rejected");

    assert_eq!(error.code(), "bad_request");
}

fn text(value: &str) -> Option<String> {
    Some(value.to_string())
}

/// The input of `kind` with only its required fields.
fn minimal_input(kind: &str) -> LedgerEntryInput {
    let is_transfer = kind == "transfer";
    LedgerEntryInput {
        entry_kind: text(kind),
        transaction_date: text("2026-05-05"),
        amount: text("12.3"),
        description: (!is_transfer).then(|| "Groceries".to_string()),
        category: matches!(kind, "income" | "expense").then(|| "Food".to_string()),
        note: None,
        financial_account_id: text("0193-account"),
        transfer_account_id: is_transfer.then(|| "0193-other".to_string()),
        related_ledger_entry_id: None,
    }
}

fn reject(input: LedgerEntryInput, expected_message: &str) {
    let label = format!("{input:?}");
    let error = input.into_new_draft().expect_err(&label);
    assert_eq!(error.code(), "bad_request", "{label}");
    assert_eq!(error.to_string(), expected_message, "{label}");
}

#[test]
fn input_accepts_every_kind_with_only_its_required_fields() {
    for (name, kind) in [
        ("income", LedgerEntryKind::Income),
        ("expense", LedgerEntryKind::Expense),
        ("expense_reversal", LedgerEntryKind::ExpenseReversal),
        ("transfer", LedgerEntryKind::Transfer),
    ] {
        let draft = minimal_input(name).into_new_draft().expect(name);

        assert_eq!(draft.entry_kind, kind);
        assert_eq!(
            draft.transaction_date,
            NaiveDate::from_ymd_opt(2026, 5, 5).unwrap()
        );
        assert_eq!(draft.amount_minor_units, 1230);
        assert_eq!(
            draft.description.is_none(),
            kind == LedgerEntryKind::Transfer
        );
    }
}

#[test]
fn input_trims_all_allowed_fields() {
    let transfer = LedgerEntryInput {
        description: text(" Savings "),
        note: text(" monthly "),
        financial_account_id: text(" source "),
        transfer_account_id: text(" destination "),
        ..minimal_input("transfer")
    }
    .into_new_draft()
    .expect("valid transfer");
    let reversal = LedgerEntryInput {
        category: text(" Food "),
        related_ledger_entry_id: text(" expense "),
        ..minimal_input("expense_reversal")
    }
    .into_new_draft()
    .expect("valid reversal");

    assert_eq!(
        transfer,
        LedgerEntryDraft {
            entry_kind: LedgerEntryKind::Transfer,
            transaction_date: NaiveDate::from_ymd_opt(2026, 5, 5).unwrap(),
            amount_minor_units: 1230,
            description: text("Savings"),
            category: None,
            note: text("monthly"),
            financial_account_id: "source".to_string(),
            transfer_account_id: text("destination"),
            related_ledger_entry_id: None,
        }
    );
    assert_eq!(reversal.category, text("Food"));
    assert_eq!(reversal.related_ledger_entry_id, text("expense"));
}

#[test]
fn input_requires_the_fields_of_its_kind() {
    for kind in ["income", "expense", "expense_reversal", "transfer"] {
        let input = || minimal_input(kind);
        reject(
            LedgerEntryInput {
                entry_kind: None,
                ..input()
            },
            "Missing required field: entryKind",
        );
        reject(
            LedgerEntryInput {
                transaction_date: None,
                ..input()
            },
            "Missing required field: transactionDate",
        );
        reject(
            LedgerEntryInput {
                amount: None,
                ..input()
            },
            "Missing required field: amount",
        );
        reject(
            LedgerEntryInput {
                financial_account_id: text(" "),
                ..input()
            },
            "Missing required field: financialAccountId",
        );
        if kind != "transfer" {
            reject(
                LedgerEntryInput {
                    description: None,
                    ..input()
                },
                "Missing required field: description",
            );
        }
    }
    reject(
        LedgerEntryInput {
            transfer_account_id: None,
            ..minimal_input("transfer")
        },
        "Missing required field: transferAccountId",
    );
}

#[test]
fn input_rejects_the_fields_of_other_kinds() {
    for kind in ["income", "expense", "expense_reversal"] {
        reject(
            LedgerEntryInput {
                transfer_account_id: text("0193-other"),
                ..minimal_input(kind)
            },
            &format!("Field transferAccountId is not allowed for entry kind {kind}"),
        );
    }
    for kind in ["income", "expense", "transfer"] {
        reject(
            LedgerEntryInput {
                related_ledger_entry_id: text("0193-expense"),
                ..minimal_input(kind)
            },
            &format!("Field relatedLedgerEntryId is not allowed for entry kind {kind}"),
        );
    }
    reject(
        LedgerEntryInput {
            category: text("Food"),
            ..minimal_input("transfer")
        },
        "Field category is not allowed for entry kind transfer",
    );
}

#[test]
fn input_rejects_invalid_values() {
    reject(
        LedgerEntryInput {
            entry_kind: text("gift"),
            ..minimal_input("income")
        },
        "Field entryKind must be one of: income, expense, expense_reversal, transfer",
    );
    for same_account in [" 0193-account ", "0193-ACCOUNT"] {
        reject(
            LedgerEntryInput {
                transfer_account_id: text(same_account),
                ..minimal_input("transfer")
            },
            "Field transferAccountId must differ from financialAccountId",
        );
    }
    for date in ["05.05.2026", "2026-02-30", "26-5-5"] {
        reject(
            LedgerEntryInput {
                transaction_date: text(date),
                ..minimal_input("expense")
            },
            "Field transactionDate must be formatted as YYYY-MM-DD",
        );
    }
    for (field, input) in [
        (
            "description",
            LedgerEntryInput {
                description: text(" "),
                ..minimal_input("transfer")
            },
        ),
        (
            "note",
            LedgerEntryInput {
                note: text(" "),
                ..minimal_input("transfer")
            },
        ),
        (
            "category",
            LedgerEntryInput {
                category: text(" "),
                ..minimal_input("expense_reversal")
            },
        ),
    ] {
        reject(
            input,
            &format!("Field {field} must not be blank when provided"),
        );
    }
}

#[test]
fn input_rejects_invalid_amounts() {
    for amount in [
        "0",
        "0.00",
        "-1",
        "-5",
        "+5",
        "1.234",
        "12.345",
        "1.234.50",
        "1.234.567",
        "1000000000",
    ] {
        let error = LedgerEntryInput {
            amount: text(amount),
            ..minimal_input("transfer")
        }
        .into_new_draft()
        .expect_err(amount);

        assert_eq!(error.code(), "bad_request");
        assert!(
            error.to_string().contains("no thousands separators"),
            "{amount:?} gave {error}"
        );
    }
}

#[test]
fn only_new_income_and_expenses_require_a_category() {
    for kind in ["income", "expense"] {
        let input = LedgerEntryInput {
            category: None,
            ..minimal_input(kind)
        };

        let changed = input.clone().into_draft().expect("edit without category");
        assert_eq!(changed.category, None);
        reject(input, "Missing required field: category");
    }
}

fn entry(entry_kind: LedgerEntryKind, amount_minor_units: i64) -> LedgerEntry {
    let now = Utc::now();
    LedgerEntry {
        id: "entry".to_string(),
        entry_kind,
        transaction_date: NaiveDate::from_ymd_opt(2026, 5, 5).unwrap(),
        amount: format_amount_minor_units(amount_minor_units),
        currency_code: "EUR".to_string(),
        description: None,
        category: None,
        note: None,
        financial_account_id: "account".to_string(),
        financial_account_name: "Account".to_string(),
        transfer_account_id: None,
        transfer_account_name: None,
        related_ledger_entry: None,
        created_at: now,
        updated_at: now,
    }
}

#[test]
fn summary_subtracts_reversals_and_ignores_transfers() {
    use LedgerEntryKind::{Expense, ExpenseReversal, Income, Transfer};

    for (label, entries, expected) in [
        (
            "all kinds",
            vec![
                entry(Income, 100_000),
                entry(Expense, 5_000),
                entry(ExpenseReversal, 1_250),
                entry(Transfer, 70_000),
            ],
            ["1000.00", "37.50", "962.50"],
        ),
        (
            "more reversals than expenses",
            vec![entry(Expense, 1_000), entry(ExpenseReversal, 1_500)],
            ["0.00", "-5.00", "5.00"],
        ),
        (
            "only transfers",
            vec![entry(Transfer, 1), entry(Transfer, 2)],
            ["0.00", "0.00", "0.00"],
        ),
    ] {
        let query = LedgerEntriesQueryInput {
            from: text("2026-05-01"),
            to: text("2026-05-31"),
        }
        .into_query()
        .expect("valid range");
        let summary = summarize(&query, entries).summary;

        assert_eq!(
            [
                summary.income_total.amount.as_str(),
                summary.expense_total.amount.as_str(),
                summary.net_total.amount.as_str(),
            ],
            expected,
            "{label}"
        );
    }
}
