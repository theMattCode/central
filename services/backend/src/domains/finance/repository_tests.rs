use chrono::NaiveDate;
use tokio_postgres::error::SqlState;
use tokio_postgres::{Error, NoTls};

use crate::domains::finance::accounts::{
    FinancialAccountDraft, FinancialAccountStatus, FinancialAccountStore, FinancialAccountType,
    FinancialAccountWithBalance, OpeningBalance, OpeningBalanceDraft,
};
use crate::domains::finance::contracts::FinanceDataStore;
use crate::domains::finance::ledger::{
    LedgerEntriesQuery, LedgerEntry, LedgerEntryDraft, LedgerEntryKind, RelatedLedgerEntry,
};
use crate::domains::finance::repository::FinanceRepository;
use crate::error::ApiError;
use crate::test_support::postgres::TestDatabase;

#[tokio::test]
async fn list_ledger_entries_on_fresh_database_returns_empty_summary() {
    let database = TestDatabase::start().await;
    let repository = FinanceRepository::connect(database.url())
        .await
        .expect("connect finance repository");
    let query = LedgerEntriesQuery {
        from: "2026-03-01".to_string(),
        to: "2026-03-31".to_string(),
        start_inclusive: NaiveDate::from_ymd_opt(2026, 3, 1).expect("valid date"),
        end_exclusive: NaiveDate::from_ymd_opt(2026, 4, 1).expect("valid date"),
    };

    let response = repository
        .list_ledger_entries(&query)
        .await
        .expect("list ledger entries");

    assert!(response.entries.is_empty());
    assert_eq!(response.summary.net_total.amount, "0.00");
}

async fn insert_account(database: &TestDatabase, account_type: &str) -> Result<u64, Error> {
    let (client, connection) = tokio_postgres::connect(database.url(), NoTls)
        .await
        .expect("connect to test database");
    tokio::spawn(connection);

    client
        .execute(
            "INSERT INTO service_finance.financial_accounts (name, account_type, primary_currency_code)
             VALUES ('Depot', $1, 'EUR')",
            &[&account_type],
        )
        .await
}

#[tokio::test]
async fn financial_accounts_accept_every_account_type() {
    let database = TestDatabase::start().await;

    for account_type in ["cash", "bank", "credit", "loan", "investment"] {
        insert_account(&database, account_type)
            .await
            .unwrap_or_else(|error| panic!("insert {account_type} account: {error:?}"));
    }
}

#[tokio::test]
async fn financial_accounts_reject_unknown_account_type() {
    let database = TestDatabase::start().await;

    let error = insert_account(&database, "savings")
        .await
        .expect_err("unknown account type must be rejected");

    assert_eq!(error.code(), Some(&SqlState::CHECK_VIOLATION));
}

async fn connect_repository(database: &TestDatabase) -> FinanceRepository {
    FinanceRepository::connect(database.url())
        .await
        .expect("connect finance repository")
}

fn account_draft(name: &str, account_type: FinancialAccountType) -> FinancialAccountDraft {
    FinancialAccountDraft {
        name: name.to_string(),
        account_type,
        primary_currency_code: "EUR".to_string(),
        opening_balance: None,
    }
}

fn date(value: &str) -> NaiveDate {
    value.parse().expect("valid date")
}

#[tokio::test]
async fn create_financial_account_returns_active_account() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;

    let account = repository
        .create_financial_account(&account_draft("Depot", FinancialAccountType::Investment))
        .await
        .expect("create account");

    assert_eq!(account.name, "Depot");
    assert_eq!(account.account_type, FinancialAccountType::Investment);
    assert_eq!(account.primary_currency_code, "EUR");
    assert_eq!(account.status, FinancialAccountStatus::Active);
    assert_eq!(account.archived_at, None);
    assert_eq!(account.display_order, 0);
}

#[tokio::test]
async fn create_financial_account_appends_to_active_order() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;

    let first = repository
        .create_financial_account(&account_draft("Wallet", FinancialAccountType::Cash))
        .await
        .expect("create first account");
    let second = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create second account");

    assert_eq!(first.display_order, 0);
    assert_eq!(second.display_order, 1);
}

#[tokio::test]
async fn list_financial_accounts_orders_active_first_then_by_display_order() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    for name in ["A", "B", "C"] {
        repository
            .create_financial_account(&account_draft(name, FinancialAccountType::Bank))
            .await
            .expect("create account");
    }
    let (client, connection) = tokio_postgres::connect(database.url(), NoTls)
        .await
        .expect("connect to test database");
    tokio::spawn(connection);
    client
        .batch_execute(
            "UPDATE service_finance.financial_accounts
             SET status = 'archived', archived_at = now()
             WHERE name = 'A';
             UPDATE service_finance.financial_accounts SET display_order = 5 WHERE name = 'B';",
        )
        .await
        .expect("archive A and move B");

    let accounts = repository
        .list_financial_accounts(date("2026-10-15"))
        .await
        .expect("list accounts");

    let names = accounts
        .iter()
        .map(|account| account.account.name.as_str())
        .collect::<Vec<_>>();
    assert_eq!(names, ["C", "B", "A"]);
    assert_eq!(accounts[2].account.status, FinancialAccountStatus::Archived);
    assert!(accounts[2].account.archived_at.is_some());
}

async fn insert_expense(database: &TestDatabase, account_id: &str) {
    let (client, connection) = tokio_postgres::connect(database.url(), NoTls)
        .await
        .expect("connect to test database");
    tokio::spawn(connection);
    client
        .execute(
            "INSERT INTO service_finance.ledger_entries
               (entry_kind, financial_account_id, transaction_date, description, amount_minor_units, currency_code)
             VALUES ('expense', $1::text::uuid, '2026-10-01', 'Coffee', 350, 'EUR')",
            &[&account_id],
        )
        .await
        .expect("insert expense");
}

#[tokio::test]
async fn update_financial_account_changes_metadata() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let created = repository
        .create_financial_account(&account_draft("Wallet", FinancialAccountType::Cash))
        .await
        .expect("create account");

    let updated = repository
        .update_financial_account(
            &created.id,
            &FinancialAccountDraft {
                name: "Travel wallet".to_string(),
                account_type: FinancialAccountType::Credit,
                primary_currency_code: "USD".to_string(),
                opening_balance: None,
            },
        )
        .await
        .expect("update account");

    assert_eq!(updated.id, created.id);
    assert_eq!(updated.name, "Travel wallet");
    assert_eq!(updated.account_type, FinancialAccountType::Credit);
    assert_eq!(updated.primary_currency_code, "USD");
    assert_eq!(updated.display_order, created.display_order);
    assert_eq!(updated.created_at, created.created_at);
    assert!(updated.updated_at > created.updated_at);
}

#[tokio::test]
async fn update_financial_account_with_entries_keeps_working_for_same_currency() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let created = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");
    insert_expense(&database, &created.id).await;

    let updated = repository
        .update_financial_account(
            &created.id,
            &account_draft("Main account", FinancialAccountType::Bank),
        )
        .await
        .expect("rename account with entries");

    assert_eq!(updated.name, "Main account");
}

#[tokio::test]
async fn update_financial_account_currency_with_entries_is_a_conflict() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let created = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");
    insert_expense(&database, &created.id).await;

    let error = repository
        .update_financial_account(
            &created.id,
            &FinancialAccountDraft {
                primary_currency_code: "USD".to_string(),
                ..account_draft("Girokonto", FinancialAccountType::Bank)
            },
        )
        .await
        .expect_err("currency change must be rejected");

    assert!(matches!(error, ApiError::Conflict(_)), "{error:?}");
    assert_eq!(
        error.to_string(),
        "The currency of a financial account with entries can't be changed"
    );
}

#[tokio::test]
async fn update_unknown_financial_account_is_not_found() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;

    for id in ["00000000-0000-7000-9000-000000000404", "not-a-uuid"] {
        let error = repository
            .update_financial_account(id, &account_draft("Wallet", FinancialAccountType::Cash))
            .await
            .expect_err("unknown account");

        assert!(matches!(error, ApiError::NotFound(_)), "{id}: {error:?}");
    }
}

#[tokio::test]
async fn archive_financial_account_marks_it_archived() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let created = repository
        .create_financial_account(&account_draft("Wallet", FinancialAccountType::Cash))
        .await
        .expect("create account");

    let archived = repository
        .archive_financial_account(&created.id)
        .await
        .expect("archive account");

    assert_eq!(archived.status, FinancialAccountStatus::Archived);
    assert!(archived.archived_at.is_some());
    assert!(archived.updated_at > created.updated_at);
}

#[tokio::test]
async fn archive_financial_account_twice_leaves_it_unchanged() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let created = repository
        .create_financial_account(&account_draft("Wallet", FinancialAccountType::Cash))
        .await
        .expect("create account");
    let first = repository
        .archive_financial_account(&created.id)
        .await
        .expect("archive account");

    let second = repository
        .archive_financial_account(&created.id)
        .await
        .expect("archive account again");

    assert_eq!(second, first);
}

#[tokio::test]
async fn restore_financial_account_appends_it_to_active_order() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let mut ids = Vec::new();
    for name in ["A", "B", "C"] {
        let account = repository
            .create_financial_account(&account_draft(name, FinancialAccountType::Bank))
            .await
            .expect("create account");
        ids.push(account.id);
    }
    let archived = repository
        .archive_financial_account(&ids[0])
        .await
        .expect("archive A");

    let restored = repository
        .restore_financial_account(&ids[0])
        .await
        .expect("restore A");

    assert_eq!(restored.status, FinancialAccountStatus::Active);
    assert_eq!(restored.archived_at, None);
    assert_eq!(restored.display_order, 3);
    assert!(restored.updated_at > archived.updated_at);
}

#[tokio::test]
async fn restore_active_financial_account_leaves_it_unchanged() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let created = repository
        .create_financial_account(&account_draft("Wallet", FinancialAccountType::Cash))
        .await
        .expect("create account");

    let restored = repository
        .restore_financial_account(&created.id)
        .await
        .expect("restore active account");

    assert_eq!(restored, created);
}

#[tokio::test]
async fn archive_and_restore_unknown_financial_account_are_not_found() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;

    for id in ["00000000-0000-7000-9000-000000000404", "not-a-uuid"] {
        let archive_error = repository
            .archive_financial_account(id)
            .await
            .expect_err("unknown account");
        let restore_error = repository
            .restore_financial_account(id)
            .await
            .expect_err("unknown account");

        assert!(
            matches!(archive_error, ApiError::NotFound(_)),
            "{id}: {archive_error:?}"
        );
        assert!(
            matches!(restore_error, ApiError::NotFound(_)),
            "{id}: {restore_error:?}"
        );
    }
}

async fn create_accounts(repository: &FinanceRepository, names: &[&str]) -> Vec<String> {
    let mut ids = Vec::new();
    for name in names {
        let account = repository
            .create_financial_account(&account_draft(name, FinancialAccountType::Bank))
            .await
            .expect("create account");
        ids.push(account.id);
    }
    ids
}

#[tokio::test]
async fn reorder_financial_accounts_sets_display_order_by_position() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let ids = create_accounts(&repository, &["A", "B", "C"]).await;

    let accounts = repository
        .reorder_financial_accounts(&[ids[2].clone(), ids[0].clone(), ids[1].clone()])
        .await
        .expect("reorder accounts");

    let order = accounts
        .iter()
        .map(|account| (account.name.as_str(), account.display_order))
        .collect::<Vec<_>>();
    assert_eq!(order, [("C", 0), ("A", 1), ("B", 2)]);
}

#[tokio::test]
async fn reorder_financial_accounts_only_touches_moved_accounts() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let ids = create_accounts(&repository, &["A", "B", "C"]).await;
    let before = repository
        .list_financial_accounts(date("2026-10-15"))
        .await
        .expect("list accounts");

    let after = repository
        .reorder_financial_accounts(&[ids[1].clone(), ids[0].clone(), ids[2].clone()])
        .await
        .expect("swap A and B");

    let c_before = before
        .iter()
        .map(|listed| &listed.account)
        .find(|account| account.name == "C")
        .unwrap();
    let c_after = after.iter().find(|account| account.name == "C").unwrap();
    assert_eq!(c_after.updated_at, c_before.updated_at);
}

#[tokio::test]
async fn reorder_financial_accounts_keeps_archived_accounts_last() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let ids = create_accounts(&repository, &["A", "B", "C"]).await;
    repository
        .archive_financial_account(&ids[0])
        .await
        .expect("archive A");

    let accounts = repository
        .reorder_financial_accounts(&[ids[2].clone(), ids[1].clone()])
        .await
        .expect("reorder active accounts");

    let names = accounts
        .iter()
        .map(|account| account.name.as_str())
        .collect::<Vec<_>>();
    assert_eq!(names, ["C", "B", "A"]);
}

#[tokio::test]
async fn reorder_financial_accounts_rejects_ids_that_are_not_exactly_the_active_accounts() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let ids = create_accounts(&repository, &["A", "B", "C"]).await;
    repository
        .archive_financial_account(&ids[2])
        .await
        .expect("archive C");
    let unknown = "00000000-0000-7000-9000-000000000404".to_string();

    for (label, account_ids) in [
        ("missing B", vec![ids[0].clone()]),
        ("unknown id", vec![ids[0].clone(), ids[1].clone(), unknown]),
        (
            "archived C",
            vec![ids[0].clone(), ids[1].clone(), ids[2].clone()],
        ),
        (
            "malformed id",
            vec![ids[0].clone(), "not-a-uuid".to_string()],
        ),
        ("duplicate A", vec![ids[0].clone(), ids[0].clone()]),
        ("empty", vec![]),
    ] {
        let error = repository
            .reorder_financial_accounts(&account_ids)
            .await
            .expect_err(label);

        assert!(
            matches!(error, ApiError::BadRequest(_)),
            "{label}: {error:?}"
        );
    }

    let unchanged = repository
        .list_financial_accounts(date("2026-10-15"))
        .await
        .expect("list accounts");
    let order = unchanged
        .iter()
        .map(|account| (account.account.name.as_str(), account.account.display_order))
        .collect::<Vec<_>>();
    assert_eq!(order, [("A", 0), ("B", 1), ("C", 2)]);
}

#[tokio::test]
async fn reorder_financial_accounts_without_accounts_accepts_empty_list() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;

    let accounts = repository
        .reorder_financial_accounts(&[])
        .await
        .expect("empty reorder");

    assert!(accounts.is_empty());
}

fn entry_draft(financial_account_id: &str) -> LedgerEntryDraft {
    LedgerEntryDraft {
        entry_kind: LedgerEntryKind::Expense,
        transaction_date: NaiveDate::from_ymd_opt(2026, 10, 3).expect("valid date"),
        amount_minor_units: 1250,
        description: Some("Groceries".to_string()),
        category: Some("Food".to_string()),
        note: None,
        financial_account_id: financial_account_id.to_string(),
        transfer_account_id: None,
        related_ledger_entry_id: None,
    }
}

fn october() -> LedgerEntriesQuery {
    LedgerEntriesQuery {
        from: "2026-10-01".to_string(),
        to: "2026-10-31".to_string(),
        start_inclusive: NaiveDate::from_ymd_opt(2026, 10, 1).expect("valid date"),
        end_exclusive: NaiveDate::from_ymd_opt(2026, 11, 1).expect("valid date"),
    }
}

#[tokio::test]
async fn create_ledger_entry_books_it_on_the_financial_account() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");

    let created = repository
        .create_ledger_entry(&entry_draft(&account.id))
        .await
        .expect("create ledger entry");

    assert_eq!(created.financial_account_id, account.id);
    assert_eq!(created.financial_account_name, "Girokonto");
    assert_eq!(created.amount, "12.50");
    assert_eq!(created.currency_code, "EUR");
    assert_eq!(created.category.as_deref(), Some("Food"));
    let listed = repository
        .list_ledger_entries(&october())
        .await
        .expect("list ledger entries");
    assert_eq!(listed.entries, [created]);
}

#[tokio::test]
async fn create_ledger_entry_rejects_accounts_that_are_not_active_eur_accounts() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let archived = repository
        .create_financial_account(&account_draft("Old", FinancialAccountType::Bank))
        .await
        .expect("create account");
    repository
        .archive_financial_account(&archived.id)
        .await
        .expect("archive account");
    let dollars = repository
        .create_financial_account(&FinancialAccountDraft {
            primary_currency_code: "USD".to_string(),
            ..account_draft("Dollars", FinancialAccountType::Bank)
        })
        .await
        .expect("create USD account");

    for (label, account_id) in [
        ("archived", archived.id.as_str()),
        ("non-EUR", dollars.id.as_str()),
        ("unknown", "00000000-0000-7000-9000-000000000404"),
        ("malformed", "not-a-uuid"),
    ] {
        let error = repository
            .create_ledger_entry(&entry_draft(account_id))
            .await
            .expect_err(label);

        assert!(
            matches!(error, ApiError::BadRequest(_)),
            "{label}: {error:?}"
        );
    }
}

#[tokio::test]
async fn rejected_ledger_entries_leave_no_category_behind() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account_id = create_accounts(&repository, &["Girokonto"]).await.remove(0);
    let entry = create_entry(&repository, &entry_draft(&account_id)).await;
    let unknown_id = "00000000-0000-7000-9000-000000000404";
    let with_new_category = |account_id: &str| LedgerEntryDraft {
        category: Some("New".to_string()),
        ..entry_draft(account_id)
    };

    repository
        .create_ledger_entry(&with_new_category(unknown_id))
        .await
        .expect_err("create with an unknown account");
    repository
        .update_ledger_entry(&entry.id, &with_new_category(unknown_id))
        .await
        .expect_err("update with an unknown account");
    repository
        .update_ledger_entry(unknown_id, &with_new_category(&account_id))
        .await
        .expect_err("update of an unknown entry");
    let rejected_link = LedgerEntryDraft {
        category: Some("New".to_string()),
        ..reversal_draft(&account_id, Some(unknown_id))
    };
    repository
        .create_ledger_entry(&rejected_link)
        .await
        .expect_err("create with an unknown expense");
    repository
        .update_ledger_entry(&entry.id, &rejected_link)
        .await
        .expect_err("update with an unknown expense");

    assert_eq!(category_names(&database).await, ["Food"]);
}

#[tokio::test]
async fn update_ledger_entry_changes_it() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let giro = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");
    let cash = repository
        .create_financial_account(&account_draft("Wallet", FinancialAccountType::Cash))
        .await
        .expect("create account");
    let created = repository
        .create_ledger_entry(&entry_draft(&giro.id))
        .await
        .expect("create ledger entry");

    let updated = repository
        .update_ledger_entry(
            &created.id,
            &LedgerEntryDraft {
                entry_kind: LedgerEntryKind::Income,
                description: Some("Refund".to_string()),
                category: None,
                ..entry_draft(&cash.id)
            },
        )
        .await
        .expect("update ledger entry");

    assert_eq!(updated.id, created.id);
    assert_eq!(updated.entry_kind, LedgerEntryKind::Income);
    assert_eq!(updated.description.as_deref(), Some("Refund"));
    assert_eq!(updated.category, None);
    assert_eq!(updated.financial_account_id, cash.id);
    assert_eq!(updated.financial_account_name, "Wallet");
}

#[tokio::test]
async fn update_ledger_entry_keeps_its_archived_account_but_rejects_switching_to_one() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let giro = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");
    let other = repository
        .create_financial_account(&account_draft("Other", FinancialAccountType::Bank))
        .await
        .expect("create account");
    let created = repository
        .create_ledger_entry(&entry_draft(&giro.id))
        .await
        .expect("create ledger entry");
    for id in [&giro.id, &other.id] {
        repository
            .archive_financial_account(id)
            .await
            .expect("archive account");
    }

    let kept = repository
        .update_ledger_entry(
            &created.id,
            &LedgerEntryDraft {
                description: Some("Groceries and snacks".to_string()),
                ..entry_draft(&giro.id)
            },
        )
        .await
        .expect("keep archived account");
    let error = repository
        .update_ledger_entry(&created.id, &entry_draft(&other.id))
        .await
        .expect_err("switch to archived account");

    assert_eq!(kept.description.as_deref(), Some("Groceries and snacks"));
    assert_eq!(kept.financial_account_id, giro.id);
    assert!(matches!(error, ApiError::BadRequest(_)), "{error:?}");
}

#[tokio::test]
async fn update_unknown_ledger_entry_is_not_found() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");

    for id in ["00000000-0000-7000-8000-000000000404", "not-a-uuid"] {
        let error = repository
            .update_ledger_entry(id, &entry_draft(&account.id))
            .await
            .expect_err("unknown ledger entry");

        assert!(matches!(error, ApiError::NotFound(_)), "{id}: {error:?}");
    }
}

#[tokio::test]
async fn delete_ledger_entry_removes_it() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");
    let created = repository
        .create_ledger_entry(&entry_draft(&account.id))
        .await
        .expect("create ledger entry");

    repository
        .delete_ledger_entry(&created.id)
        .await
        .expect("delete ledger entry");

    let listed = repository
        .list_ledger_entries(&october())
        .await
        .expect("list ledger entries");
    assert!(listed.entries.is_empty());
}

#[tokio::test]
async fn delete_unknown_ledger_entry_is_not_found() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;

    for id in ["00000000-0000-7000-8000-000000000404", "not-a-uuid"] {
        let error = repository
            .delete_ledger_entry(id)
            .await
            .expect_err("unknown ledger entry");

        assert!(matches!(error, ApiError::NotFound(_)), "{id}: {error:?}");
    }
}

#[tokio::test]
async fn update_ledger_entry_with_malformed_account_id_is_a_bad_request() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");
    let created = repository
        .create_ledger_entry(&entry_draft(&account.id))
        .await
        .expect("create ledger entry");

    let error = repository
        .update_ledger_entry(&created.id, &entry_draft("not-a-uuid"))
        .await
        .expect_err("malformed account id");

    assert!(matches!(error, ApiError::BadRequest(_)), "{error:?}");
}

fn draft_with_opening_balance(
    name: &str,
    amount_minor_units: i64,
    opening_date: &str,
) -> FinancialAccountDraft {
    FinancialAccountDraft {
        opening_balance: Some(OpeningBalanceDraft {
            amount_minor_units,
            date: date(opening_date),
        }),
        ..account_draft(name, FinancialAccountType::Bank)
    }
}

fn opening_balance(amount: &str, opening_date: &str) -> Option<OpeningBalance> {
    Some(OpeningBalance {
        amount: amount.to_string(),
        date: date(opening_date),
    })
}

async fn list_single_account(
    repository: &FinanceRepository,
    on: &str,
) -> FinancialAccountWithBalance {
    let mut accounts = repository
        .list_financial_accounts(date(on))
        .await
        .expect("list accounts");
    assert_eq!(accounts.len(), 1);
    accounts.remove(0)
}

async fn book(
    repository: &FinanceRepository,
    account_id: &str,
    entry_kind: LedgerEntryKind,
    amount_minor_units: i64,
    on: &str,
) {
    repository
        .create_ledger_entry(&LedgerEntryDraft {
            entry_kind,
            transaction_date: date(on),
            amount_minor_units,
            ..entry_draft(account_id)
        })
        .await
        .expect("create ledger entry");
}

/// Current balance and, if there is one, amount and date of the forecast.
fn balance_of(account: &FinancialAccountWithBalance) -> Option<(String, Option<(String, String)>)> {
    account.balance.as_ref().map(|balance| {
        (
            balance.current.amount.clone(),
            balance
                .month_end_forecast
                .as_ref()
                .map(|forecast| (forecast.money.amount.clone(), forecast.date.to_string())),
        )
    })
}

#[tokio::test]
async fn create_financial_account_stores_the_opening_balance() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;

    let created = repository
        .create_financial_account(&draft_with_opening_balance("Loan", -123_450, "2026-10-01"))
        .await
        .expect("create account");

    assert_eq!(
        created.opening_balance,
        opening_balance("-1234.50", "2026-10-01")
    );
    let listed = list_single_account(&repository, "2026-10-15").await;
    assert_eq!(listed.account, created);
}

#[tokio::test]
async fn update_financial_account_adds_changes_and_removes_the_opening_balance() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let without = account_draft("Girokonto", FinancialAccountType::Bank);
    let created = repository
        .create_financial_account(&without)
        .await
        .expect("create account");
    assert_eq!(created.opening_balance, None);

    for (draft, expected) in [
        (
            draft_with_opening_balance("Girokonto", 0, "2026-10-01"),
            opening_balance("0.00", "2026-10-01"),
        ),
        (
            draft_with_opening_balance("Girokonto", 5_000, "2026-10-02"),
            opening_balance("50.00", "2026-10-02"),
        ),
        (without, None),
    ] {
        let updated = repository
            .update_financial_account(&created.id, &draft)
            .await
            .expect("update account");

        assert_eq!(updated.opening_balance, expected);
        let listed = list_single_account(&repository, "2026-10-15").await;
        assert_eq!(listed.account, updated);
    }
}

#[tokio::test]
async fn financial_accounts_reject_an_incomplete_opening_balance() {
    let database = TestDatabase::start().await;
    insert_account(&database, "bank")
        .await
        .expect("insert account");
    let (client, connection) = tokio_postgres::connect(database.url(), NoTls)
        .await
        .expect("connect to test database");
    tokio::spawn(connection);

    for assignment in [
        "opening_balance_minor_units = 100",
        "opening_balance_date = '2026-10-01'",
    ] {
        let error = client
            .batch_execute(&format!(
                "UPDATE service_finance.financial_accounts SET {assignment}"
            ))
            .await
            .expect_err(assignment);

        assert_eq!(
            error.code(),
            Some(&SqlState::CHECK_VIOLATION),
            "{assignment}"
        );
    }
}

#[tokio::test]
async fn balance_counts_entries_from_the_opening_date_through_month_end() {
    use LedgerEntryKind::{Expense, Income};

    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&draft_with_opening_balance(
            "Girokonto",
            100_000,
            "2026-10-05",
        ))
        .await
        .expect("create account");
    let other = repository
        .create_financial_account(&draft_with_opening_balance("Other", 700, "2026-10-05"))
        .await
        .expect("create other account");

    // Every amount has its own digit, so a wrongly counted entry shows in the result.
    for (entry_kind, amount_minor_units, on) in [
        (Expense, 1, "2026-10-04"),
        (Expense, 20, "2026-10-05"),
        (Income, 300, "2026-10-15"),
        (Expense, 4_000, "2026-10-16"),
        (Income, 50_000, "2026-10-31"),
        (Expense, 600_000, "2026-11-01"),
    ] {
        book(&repository, &account.id, entry_kind, amount_minor_units, on).await;
    }
    let (client, connection) = tokio_postgres::connect(database.url(), NoTls)
        .await
        .expect("connect to test database");
    tokio::spawn(connection);
    client
        .execute(
            "INSERT INTO service_finance.ledger_entries
               (entry_kind, entry_status, candidate_kind, financial_account_id, transaction_date,
                description, amount_minor_units, currency_code)
             VALUES ('expense', 'candidate', 'imported', $1::text::uuid, '2026-10-15', 'Candidate',
                7000000, 'EUR')",
            &[&account.id],
        )
        .await
        .expect("insert candidate");

    let accounts = repository
        .list_financial_accounts(date("2026-10-15"))
        .await
        .expect("list accounts");

    assert_eq!(accounts[0].account.id, account.id);
    assert_eq!(
        balance_of(&accounts[0]),
        Some((
            "1002.80".to_string(),
            Some(("1462.80".to_string(), "2026-10-31".to_string()))
        ))
    );
    assert_eq!(accounts[1].account.id, other.id);
    assert_eq!(balance_of(&accounts[1]), Some(("7.00".to_string(), None)));
}

#[tokio::test]
async fn balance_is_missing_without_an_applicable_opening_balance() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");
    book(
        &repository,
        &account.id,
        LedgerEntryKind::Income,
        100,
        "2026-10-01",
    )
    .await;
    let listed = list_single_account(&repository, "2026-10-15").await;
    assert_eq!(balance_of(&listed), None);

    repository
        .update_financial_account(
            &account.id,
            &draft_with_opening_balance("Girokonto", 500, "2026-10-16"),
        )
        .await
        .expect("set a future opening balance");

    let before = list_single_account(&repository, "2026-10-15").await;
    assert_eq!(balance_of(&before), None);
    let on_the_day = list_single_account(&repository, "2026-10-16").await;
    assert_eq!(balance_of(&on_the_day), Some(("5.00".to_string(), None)));
}

#[tokio::test]
async fn balance_forecast_ends_on_the_last_day_of_the_month() {
    for (today, month_end, next_month) in [
        ("2026-12-28", "2026-12-31", "2027-01-01"),
        ("2028-02-28", "2028-02-29", "2028-03-01"),
    ] {
        let database = TestDatabase::start().await;
        let repository = connect_repository(&database).await;
        let account = repository
            .create_financial_account(&draft_with_opening_balance("Girokonto", 1_000, today))
            .await
            .expect("create account");
        let income = LedgerEntryKind::Income;
        book(&repository, &account.id, income, 20, month_end).await;
        book(&repository, &account.id, income, 3, next_month).await;

        let listed = list_single_account(&repository, today).await;
        assert_eq!(
            balance_of(&listed),
            Some((
                "10.00".to_string(),
                Some(("10.20".to_string(), month_end.to_string()))
            ))
        );
        let on_month_end = list_single_account(&repository, month_end).await;
        assert_eq!(balance_of(&on_month_end), Some(("10.20".to_string(), None)));
    }
}

#[tokio::test]
async fn balance_forecast_is_shown_if_upcoming_entries_cancel_out() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&draft_with_opening_balance(
            "Girokonto",
            1_000,
            "2026-10-01",
        ))
        .await
        .expect("create account");
    for entry_kind in [LedgerEntryKind::Income, LedgerEntryKind::Expense] {
        book(&repository, &account.id, entry_kind, 5_000, "2026-10-20").await;
    }

    let listed = list_single_account(&repository, "2026-10-15").await;

    assert_eq!(
        balance_of(&listed),
        Some((
            "10.00".to_string(),
            Some(("10.00".to_string(), "2026-10-31".to_string()))
        ))
    );
}

#[tokio::test]
async fn balance_covers_archived_accounts_and_uses_the_account_currency() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&FinancialAccountDraft {
            primary_currency_code: "USD".to_string(),
            ..draft_with_opening_balance("Dollars", 1_000, "2026-10-01")
        })
        .await
        .expect("create account");
    repository
        .archive_financial_account(&account.id)
        .await
        .expect("archive account");

    let listed = list_single_account(&repository, "2026-10-15").await;

    let balance = listed.balance.expect("balance of archived account");
    assert_eq!(balance.current.amount, "10.00");
    assert_eq!(balance.current.currency_code, "USD");
}

/// Runs one statement directly on the database, for states the repository does not create.
async fn execute(database: &TestDatabase, sql: &str) -> Result<(), Error> {
    let (client, connection) = tokio_postgres::connect(database.url(), NoTls)
        .await
        .expect("connect to test database");
    tokio::spawn(connection);
    client.batch_execute(sql).await
}

async fn category_names(database: &TestDatabase) -> Vec<String> {
    let (client, connection) = tokio_postgres::connect(database.url(), NoTls)
        .await
        .expect("connect to test database");
    tokio::spawn(connection);
    client
        .query(
            "SELECT name FROM service_finance.categories ORDER BY name",
            &[],
        )
        .await
        .expect("list categories")
        .iter()
        .map(|row| row.get("name"))
        .collect()
}

fn transfer_draft(source_id: &str, destination_id: &str) -> LedgerEntryDraft {
    LedgerEntryDraft {
        entry_kind: LedgerEntryKind::Transfer,
        description: None,
        category: None,
        transfer_account_id: Some(destination_id.to_string()),
        ..entry_draft(source_id)
    }
}

fn reversal_draft(account_id: &str, expense_id: Option<&str>) -> LedgerEntryDraft {
    LedgerEntryDraft {
        entry_kind: LedgerEntryKind::ExpenseReversal,
        description: Some("Refund".to_string()),
        category: None,
        related_ledger_entry_id: expense_id.map(str::to_string),
        ..entry_draft(account_id)
    }
}

async fn create_entry(repository: &FinanceRepository, draft: &LedgerEntryDraft) -> LedgerEntry {
    repository
        .create_ledger_entry(draft)
        .await
        .expect("create ledger entry")
}

async fn list_october(repository: &FinanceRepository) -> Vec<LedgerEntry> {
    repository
        .list_ledger_entries(&october())
        .await
        .expect("list ledger entries")
        .entries
}

fn assert_bad_request<T: std::fmt::Debug>(result: Result<T, ApiError>, field: &str, label: &str) {
    let error = result.expect_err(label);
    assert!(
        matches!(error, ApiError::BadRequest(_)),
        "{label}: {error:?}"
    );
    assert!(error.to_string().contains(field), "{label}: {error}");
}

#[tokio::test]
async fn ledger_migration_keeps_existing_entries_and_guards_the_new_rules() {
    let database = TestDatabase::start_before("0008").await;
    execute(
        &database,
        "INSERT INTO service_finance.financial_accounts (id, name, account_type, primary_currency_code)
         VALUES ('00000000-0000-7000-9000-000000000001', 'Girokonto', 'bank', 'EUR');
         INSERT INTO service_finance.categories (id, name)
         VALUES ('00000000-0000-7000-9000-000000000002', 'Food');
         INSERT INTO service_finance.ledger_entries
           (id, entry_kind, financial_account_id, category_id, transaction_date, description,
            amount_minor_units, currency_code)
         VALUES
           ('00000000-0000-7000-8000-000000000001', 'expense', '00000000-0000-7000-9000-000000000001',
            '00000000-0000-7000-9000-000000000002', '2026-10-02', 'Groceries', 1250, 'EUR'),
           ('00000000-0000-7000-8000-000000000002', 'income', '00000000-0000-7000-9000-000000000001',
            NULL, '2026-10-01', 'Salary', 100000, 'EUR');",
    )
    .await
    .expect("insert entries before the migration");

    database.apply_migrations_from("0008").await;

    let entries = list_october(&connect_repository(&database).await).await;
    let values = entries
        .iter()
        .map(|entry| {
            (
                entry.entry_kind,
                entry.description.as_deref(),
                entry.category.as_deref(),
                entry.amount.as_str(),
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        values,
        [
            (
                LedgerEntryKind::Expense,
                Some("Groceries"),
                Some("Food"),
                "12.50"
            ),
            (LedgerEntryKind::Income, Some("Salary"), None, "1000.00"),
        ]
    );

    for (label, assignment) in [
        ("expense without description", "description = NULL"),
        (
            "linked expense",
            "related_ledger_entry_id = '00000000-0000-7000-8000-000000000002'",
        ),
    ] {
        let error = execute(
            &database,
            &format!(
                "UPDATE service_finance.ledger_entries SET {assignment} WHERE entry_kind = 'expense'"
            ),
        )
        .await
        .expect_err(label);
        assert_eq!(error.code(), Some(&SqlState::CHECK_VIOLATION), "{label}");
    }
}

#[tokio::test]
async fn every_entry_kind_can_be_created_listed_changed_and_deleted() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let ids = create_accounts(&repository, &["Girokonto", "Tagesgeld"]).await;
    let card = repository
        .create_financial_account(&account_draft("Card", FinancialAccountType::Credit))
        .await
        .expect("create credit account");

    let on = |draft: LedgerEntryDraft, day: &str| LedgerEntryDraft {
        transaction_date: date(day),
        ..draft
    };
    let income = create_entry(
        &repository,
        &on(
            LedgerEntryDraft {
                entry_kind: LedgerEntryKind::Income,
                ..entry_draft(&ids[0])
            },
            "2026-10-01",
        ),
    )
    .await;
    let expense = create_entry(&repository, &on(entry_draft(&card.id), "2026-10-02")).await;
    let reversal = create_entry(
        &repository,
        &on(reversal_draft(&card.id, None), "2026-10-03"),
    )
    .await;
    let transfer = create_entry(
        &repository,
        &LedgerEntryDraft {
            note: Some("Savings".to_string()),
            ..on(transfer_draft(&ids[0], &ids[1]), "2026-10-04")
        },
    )
    .await;

    assert_eq!(income.entry_kind, LedgerEntryKind::Income);
    assert_eq!(expense.financial_account_name, "Card");
    assert_eq!(expense.transfer_account_id, None);
    assert_eq!(reversal.entry_kind, LedgerEntryKind::ExpenseReversal);
    assert_eq!(reversal.related_ledger_entry, None);
    assert_eq!(transfer.entry_kind, LedgerEntryKind::Transfer);
    assert_eq!(transfer.description, None);
    assert_eq!(transfer.category, None);
    assert_eq!(transfer.note.as_deref(), Some("Savings"));
    assert_eq!(transfer.amount, "12.50");
    assert_eq!(transfer.financial_account_id, ids[0]);
    assert_eq!(transfer.financial_account_name, "Girokonto");
    assert_eq!(
        transfer.transfer_account_id.as_deref(),
        Some(ids[1].as_str())
    );
    assert_eq!(transfer.transfer_account_name.as_deref(), Some("Tagesgeld"));
    assert_eq!(
        list_october(&repository).await,
        [
            transfer.clone(),
            reversal.clone(),
            expense.clone(),
            income.clone()
        ]
    );

    let changed = repository
        .update_ledger_entry(
            &transfer.id,
            &LedgerEntryDraft {
                amount_minor_units: 700,
                description: Some("Vacation".to_string()),
                ..transfer_draft(&ids[1], &ids[0])
            },
        )
        .await
        .expect("update transfer");
    assert_eq!(changed.amount, "7.00");
    assert_eq!(changed.description.as_deref(), Some("Vacation"));
    assert_eq!(changed.financial_account_name, "Tagesgeld");
    assert_eq!(changed.transfer_account_name.as_deref(), Some("Girokonto"));

    for entry in [income, expense, reversal, transfer] {
        repository
            .delete_ledger_entry(&entry.id)
            .await
            .expect("delete ledger entry");
    }
    assert!(list_october(&repository).await.is_empty());
}

#[tokio::test]
async fn transfers_reject_accounts_that_are_not_active_eur_accounts_in_both_roles() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let ids = create_accounts(&repository, &["Girokonto", "Tagesgeld", "Old"]).await;
    repository
        .archive_financial_account(&ids[2])
        .await
        .expect("archive account");
    let dollars = repository
        .create_financial_account(&FinancialAccountDraft {
            primary_currency_code: "USD".to_string(),
            ..account_draft("Dollars", FinancialAccountType::Bank)
        })
        .await
        .expect("create USD account");
    let existing = create_entry(&repository, &transfer_draft(&ids[0], &ids[1])).await;

    for (label, invalid_id) in [
        ("archived", ids[2].as_str()),
        ("non-EUR", dollars.id.as_str()),
        ("unknown", "00000000-0000-7000-9000-000000000404"),
        ("malformed", "not-a-uuid"),
    ] {
        for (field, draft) in [
            ("financialAccountId", transfer_draft(invalid_id, &ids[1])),
            ("transferAccountId", transfer_draft(&ids[0], invalid_id)),
        ] {
            assert_bad_request(repository.create_ledger_entry(&draft).await, field, label);
            assert_bad_request(
                repository.update_ledger_entry(&existing.id, &draft).await,
                field,
                label,
            );
        }
    }
    assert_eq!(list_october(&repository).await, [existing]);
}

#[tokio::test]
async fn transfers_keep_archived_accounts_only_in_their_role() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let ids = create_accounts(&repository, &["Girokonto", "Tagesgeld"]).await;
    let transfer = create_entry(&repository, &transfer_draft(&ids[0], &ids[1])).await;
    for id in &ids {
        repository
            .archive_financial_account(id)
            .await
            .expect("archive account");
    }

    let kept = repository
        .update_ledger_entry(
            &transfer.id,
            &LedgerEntryDraft {
                amount_minor_units: 900,
                ..transfer_draft(&ids[0], &ids[1])
            },
        )
        .await
        .expect("keep archived accounts");

    assert_eq!(kept.amount, "9.00");
    assert_bad_request(
        repository
            .update_ledger_entry(&transfer.id, &transfer_draft(&ids[1], &ids[0]))
            .await,
        "financialAccountId",
        "swapped archived accounts",
    );
}

#[tokio::test]
async fn reversals_link_to_any_confirmed_expense() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let ids = create_accounts(&repository, &["Card", "Girokonto"]).await;
    let expense = create_entry(
        &repository,
        &LedgerEntryDraft {
            transaction_date: date("2026-08-31"),
            ..entry_draft(&ids[0])
        },
    )
    .await;

    // Another month, another account and more than the expense.
    let reversal = create_entry(
        &repository,
        &LedgerEntryDraft {
            amount_minor_units: 99_999,
            ..reversal_draft(&ids[1], Some(&expense.id))
        },
    )
    .await;

    assert_eq!(
        reversal.related_ledger_entry,
        Some(RelatedLedgerEntry {
            id: expense.id.clone(),
            description: Some("Groceries".to_string()),
            transaction_date: date("2026-08-31"),
        })
    );
    assert_eq!(
        list_october(&repository).await,
        std::slice::from_ref(&reversal)
    );
    // Editing keeps the link, removes it and adds it again.
    for expense_id in [Some(expense.id.as_str()), None, Some(expense.id.as_str())] {
        let updated = repository
            .update_ledger_entry(&reversal.id, &reversal_draft(&ids[1], expense_id))
            .await
            .expect("update reversal");
        assert_eq!(
            updated.related_ledger_entry.map(|related| related.id),
            expense_id.map(str::to_string)
        );
    }
}

#[tokio::test]
async fn reversals_reject_links_to_anything_but_confirmed_expenses() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let ids = create_accounts(&repository, &["Girokonto", "Tagesgeld"]).await;
    let income = create_entry(
        &repository,
        &LedgerEntryDraft {
            entry_kind: LedgerEntryKind::Income,
            ..entry_draft(&ids[0])
        },
    )
    .await;
    let transfer = create_entry(&repository, &transfer_draft(&ids[0], &ids[1])).await;
    let reversal = create_entry(&repository, &reversal_draft(&ids[0], None)).await;
    let edited = create_entry(&repository, &reversal_draft(&ids[0], None)).await;
    let expense = create_entry(&repository, &entry_draft(&ids[0])).await;
    let candidate = "00000000-0000-7000-8000-000000000009";
    execute(
        &database,
        &format!(
            "INSERT INTO service_finance.ledger_entries
               (id, entry_kind, entry_status, candidate_kind, financial_account_id, transaction_date,
                description, amount_minor_units, currency_code)
             VALUES ('{candidate}', 'expense', 'candidate', 'imported', '{}', '2026-10-15',
                'Candidate', 100, 'EUR')",
            ids[0]
        ),
    )
    .await
    .expect("insert candidate");

    for (label, id) in [
        ("income", income.id.as_str()),
        ("transfer", transfer.id.as_str()),
        ("reversal", reversal.id.as_str()),
        ("candidate", candidate),
        ("unknown", "00000000-0000-7000-8000-000000000404"),
        ("malformed", "not-a-uuid"),
    ] {
        assert_bad_request(
            repository
                .create_ledger_entry(&reversal_draft(&ids[0], Some(id)))
                .await,
            "relatedLedgerEntryId",
            label,
        );
        assert_bad_request(
            repository
                .update_ledger_entry(&edited.id, &reversal_draft(&ids[0], Some(id)))
                .await,
            "relatedLedgerEntryId",
            label,
        );
    }
    assert_bad_request(
        repository
            .update_ledger_entry(&expense.id, &reversal_draft(&ids[0], Some(&expense.id)))
            .await,
        "relatedLedgerEntryId",
        "itself",
    );
    assert_eq!(list_october(&repository).await.len(), 5);
}

#[tokio::test]
async fn reversals_become_standalone_when_their_expense_is_gone() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let ids = create_accounts(&repository, &["Girokonto", "Tagesgeld"]).await;
    let income = LedgerEntryDraft {
        entry_kind: LedgerEntryKind::Income,
        ..entry_draft(&ids[0])
    };

    for (label, change) in [
        ("deleted", None),
        ("income", Some(income)),
        ("transfer", Some(transfer_draft(&ids[0], &ids[1]))),
        ("reversal", Some(reversal_draft(&ids[0], None))),
        ("still an expense", Some(entry_draft(&ids[1]))),
    ] {
        let expense = create_entry(&repository, &entry_draft(&ids[0])).await;
        let mut reversal_ids = Vec::new();
        for _ in 0..2 {
            let draft = reversal_draft(&ids[0], Some(&expense.id));
            reversal_ids.push(create_entry(&repository, &draft).await.id);
        }

        match change {
            None => repository
                .delete_ledger_entry(&expense.id)
                .await
                .expect("delete expense"),
            Some(draft) => {
                let changed = repository
                    .update_ledger_entry(&expense.id, &draft)
                    .await
                    .expect("change expense");
                assert_eq!(changed.entry_kind, draft.entry_kind);
                assert_eq!(changed.id, expense.id);
            }
        }

        let entries = list_october(&repository).await;
        for id in reversal_ids {
            let reversal = entries
                .iter()
                .find(|entry| entry.id == id)
                .unwrap_or_else(|| panic!("{label}: reversal is missing"));
            assert_eq!(reversal.amount, "12.50", "{label}");
            assert_eq!(
                reversal.related_ledger_entry.is_some(),
                label == "still an expense",
                "{label}"
            );
        }
    }
}

/// Balances of all accounts in list order.
async fn balances_on(
    repository: &FinanceRepository,
    on: &str,
) -> Vec<Option<(String, Option<(String, String)>)>> {
    repository
        .list_financial_accounts(date(on))
        .await
        .expect("list accounts")
        .iter()
        .map(balance_of)
        .collect()
}

fn current_only(amount: &str) -> Option<(String, Option<(String, String)>)> {
    Some((amount.to_string(), None))
}

#[tokio::test]
async fn balance_follows_every_entry_kind() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let mut ids = Vec::new();
    for (name, opening) in [("Girokonto", 100_000), ("Tagesgeld", 200_000)] {
        let account = repository
            .create_financial_account(&draft_with_opening_balance(name, opening, "2026-10-01"))
            .await
            .expect("create account");
        ids.push(account.id);
    }
    book(
        &repository,
        &ids[0],
        LedgerEntryKind::Income,
        1,
        "2026-10-03",
    )
    .await;
    book(
        &repository,
        &ids[0],
        LedgerEntryKind::Expense,
        20,
        "2026-10-03",
    )
    .await;
    create_entry(
        &repository,
        &LedgerEntryDraft {
            amount_minor_units: 300,
            ..reversal_draft(&ids[0], None)
        },
    )
    .await;
    let transfer = |amount_minor_units, source: &str, destination: &str| LedgerEntryDraft {
        amount_minor_units,
        ..transfer_draft(source, destination)
    };
    let created = create_entry(&repository, &transfer(4_000, &ids[0], &ids[1])).await;
    assert_eq!(
        balances_on(&repository, "2026-10-15").await,
        [current_only("962.81"), current_only("2040.00")]
    );

    for (draft, giro, savings) in [
        (transfer(5_000, &ids[0], &ids[1]), "952.81", "2050.00"),
        (transfer(5_000, &ids[1], &ids[0]), "1052.81", "1950.00"),
    ] {
        repository
            .update_ledger_entry(&created.id, &draft)
            .await
            .expect("update transfer");
        assert_eq!(
            balances_on(&repository, "2026-10-15").await,
            [current_only(giro), current_only(savings)]
        );
    }

    repository
        .delete_ledger_entry(&created.id)
        .await
        .expect("delete transfer");
    assert_eq!(
        balances_on(&repository, "2026-10-15").await,
        [current_only("1002.81"), current_only("2000.00")]
    );
}

#[tokio::test]
async fn balance_applies_dates_and_status_of_transfers_per_account() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let mut ids = Vec::new();
    for (name, opening, opening_date) in [
        ("Girokonto", 100_000, "2026-10-01"),
        ("Card", -50_000, "2026-10-10"),
    ] {
        let account = repository
            .create_financial_account(&FinancialAccountDraft {
                account_type: FinancialAccountType::Credit,
                ..draft_with_opening_balance(name, opening, opening_date)
            })
            .await
            .expect("create account");
        ids.push(account.id);
    }
    let pay = |amount_minor_units, day: &str| LedgerEntryDraft {
        amount_minor_units,
        transaction_date: date(day),
        ..transfer_draft(&ids[0], &ids[1])
    };

    // Before the opening date of the card, so the card already includes it.
    create_entry(&repository, &pay(1_000, "2026-10-05")).await;
    assert_eq!(
        balances_on(&repository, "2026-10-15").await,
        [current_only("990.00"), current_only("-500.00")]
    );

    create_entry(&repository, &pay(20_000, "2026-10-15")).await;
    book(
        &repository,
        &ids[1],
        LedgerEntryKind::Expense,
        500,
        "2026-10-15",
    )
    .await;
    execute(
        &database,
        &format!(
            "INSERT INTO service_finance.ledger_entries
               (entry_kind, entry_status, candidate_kind, financial_account_id, transfer_account_id,
                transaction_date, amount_minor_units, currency_code)
             VALUES ('transfer', 'candidate', 'imported', '{}', '{}', '2026-10-15', 700, 'EUR')",
            ids[0], ids[1]
        ),
    )
    .await
    .expect("insert candidate");
    assert_eq!(
        balances_on(&repository, "2026-10-15").await,
        [current_only("790.00"), current_only("-305.00")]
    );

    create_entry(&repository, &pay(3_000, "2026-10-16")).await;
    create_entry(&repository, &pay(4_000, "2026-11-01")).await;
    let with_forecast = |current: &str, forecast: &str| {
        Some((
            current.to_string(),
            Some((forecast.to_string(), "2026-10-31".to_string())),
        ))
    };
    assert_eq!(
        balances_on(&repository, "2026-10-15").await,
        [
            with_forecast("790.00", "760.00"),
            with_forecast("-305.00", "-275.00")
        ]
    );
}

#[tokio::test]
async fn list_category_names_returns_what_entries_can_refer_to_by_name() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let names = || async {
        repository
            .list_category_names()
            .await
            .expect("list category names")
    };
    assert!(names().await.is_empty());

    let account_id = create_accounts(&repository, &["Girokonto"]).await.remove(0);
    for category in ["Travel", "food", "Food", "Home"] {
        create_entry(
            &repository,
            &LedgerEntryDraft {
                category: Some(category.to_string()),
                ..entry_draft(&account_id)
            },
        )
        .await;
    }
    execute(
        &database,
        "INSERT INTO service_finance.categories (name, parent_category_id)
           SELECT 'Trains', id FROM service_finance.categories WHERE name = 'Travel';
         INSERT INTO service_finance.categories (name, status, archived_at)
           VALUES ('Archived', 'archived', now());",
    )
    .await
    .expect("insert nested and archived categories");

    // The latest spelling of a name counts.
    assert_eq!(names().await, ["Food", "Home", "Travel"]);
}
