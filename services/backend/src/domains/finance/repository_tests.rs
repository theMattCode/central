use chrono::NaiveDate;
use tokio_postgres::error::SqlState;
use tokio_postgres::{Error, NoTls};

use crate::domains::finance::accounts::{
    FinancialAccountDraft, FinancialAccountStatus, FinancialAccountStore, FinancialAccountType,
    FinancialAccountWithBalance, OpeningBalance, OpeningBalanceDraft,
};
use crate::domains::finance::contracts::FinanceDataStore;
use crate::domains::finance::model::{TransactionDirection, TransactionDraft, TransactionsQuery};
use crate::domains::finance::repository::FinanceRepository;
use crate::error::ApiError;
use crate::test_support::postgres::TestDatabase;

#[tokio::test]
async fn list_transactions_on_fresh_database_returns_empty_summary() {
    let database = TestDatabase::start().await;
    let repository = FinanceRepository::connect(database.url())
        .await
        .expect("connect finance repository");
    let query = TransactionsQuery {
        from: "2026-03-01".to_string(),
        to: "2026-03-31".to_string(),
        start_inclusive: NaiveDate::from_ymd_opt(2026, 3, 1).expect("valid date"),
        end_exclusive: NaiveDate::from_ymd_opt(2026, 4, 1).expect("valid date"),
    };

    let response = repository
        .list_transactions(&query)
        .await
        .expect("list transactions");

    assert!(response.transactions.is_empty());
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

fn transaction_draft(financial_account_id: &str) -> TransactionDraft {
    TransactionDraft {
        direction: TransactionDirection::Expense,
        transaction_date: NaiveDate::from_ymd_opt(2026, 10, 3).expect("valid date"),
        amount_minor_units: 1250,
        description: "Groceries".to_string(),
        category: Some("Food".to_string()),
        note: None,
        financial_account_id: financial_account_id.to_string(),
    }
}

fn october() -> TransactionsQuery {
    TransactionsQuery {
        from: "2026-10-01".to_string(),
        to: "2026-10-31".to_string(),
        start_inclusive: NaiveDate::from_ymd_opt(2026, 10, 1).expect("valid date"),
        end_exclusive: NaiveDate::from_ymd_opt(2026, 11, 1).expect("valid date"),
    }
}

#[tokio::test]
async fn create_transaction_books_it_on_the_financial_account() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");

    let created = repository
        .create_transaction(&transaction_draft(&account.id))
        .await
        .expect("create transaction");

    assert_eq!(created.financial_account_id, account.id);
    assert_eq!(created.financial_account_name, "Girokonto");
    assert_eq!(created.amount, "12.50");
    assert_eq!(created.currency_code, "EUR");
    assert_eq!(created.category.as_deref(), Some("Food"));
    let listed = repository
        .list_transactions(&october())
        .await
        .expect("list transactions");
    assert_eq!(listed.transactions, [created]);
}

#[tokio::test]
async fn create_transaction_rejects_accounts_that_are_not_active_eur_accounts() {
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
            .create_transaction(&transaction_draft(account_id))
            .await
            .expect_err(label);

        assert!(
            matches!(error, ApiError::BadRequest(_)),
            "{label}: {error:?}"
        );
    }
}

#[tokio::test]
async fn update_transaction_changes_it() {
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
        .create_transaction(&transaction_draft(&giro.id))
        .await
        .expect("create transaction");

    let updated = repository
        .update_transaction(
            &created.id,
            &TransactionDraft {
                direction: TransactionDirection::Income,
                description: "Refund".to_string(),
                category: None,
                ..transaction_draft(&cash.id)
            },
        )
        .await
        .expect("update transaction");

    assert_eq!(updated.id, created.id);
    assert_eq!(updated.direction, TransactionDirection::Income);
    assert_eq!(updated.description, "Refund");
    assert_eq!(updated.category, None);
    assert_eq!(updated.financial_account_id, cash.id);
    assert_eq!(updated.financial_account_name, "Wallet");
}

#[tokio::test]
async fn update_transaction_keeps_its_archived_account_but_rejects_switching_to_one() {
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
        .create_transaction(&transaction_draft(&giro.id))
        .await
        .expect("create transaction");
    for id in [&giro.id, &other.id] {
        repository
            .archive_financial_account(id)
            .await
            .expect("archive account");
    }

    let kept = repository
        .update_transaction(
            &created.id,
            &TransactionDraft {
                description: "Groceries and snacks".to_string(),
                ..transaction_draft(&giro.id)
            },
        )
        .await
        .expect("keep archived account");
    let error = repository
        .update_transaction(&created.id, &transaction_draft(&other.id))
        .await
        .expect_err("switch to archived account");

    assert_eq!(kept.description, "Groceries and snacks");
    assert_eq!(kept.financial_account_id, giro.id);
    assert!(matches!(error, ApiError::BadRequest(_)), "{error:?}");
}

#[tokio::test]
async fn update_unknown_transaction_is_not_found() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");

    for id in ["00000000-0000-7000-8000-000000000404", "not-a-uuid"] {
        let error = repository
            .update_transaction(id, &transaction_draft(&account.id))
            .await
            .expect_err("unknown transaction");

        assert!(matches!(error, ApiError::NotFound(_)), "{id}: {error:?}");
    }
}

#[tokio::test]
async fn delete_transaction_removes_it() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");
    let created = repository
        .create_transaction(&transaction_draft(&account.id))
        .await
        .expect("create transaction");

    repository
        .delete_transaction(&created.id)
        .await
        .expect("delete transaction");

    let listed = repository
        .list_transactions(&october())
        .await
        .expect("list transactions");
    assert!(listed.transactions.is_empty());
}

#[tokio::test]
async fn delete_unknown_transaction_is_not_found() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;

    for id in ["00000000-0000-7000-8000-000000000404", "not-a-uuid"] {
        let error = repository
            .delete_transaction(id)
            .await
            .expect_err("unknown transaction");

        assert!(matches!(error, ApiError::NotFound(_)), "{id}: {error:?}");
    }
}

#[tokio::test]
async fn update_transaction_with_malformed_account_id_is_a_bad_request() {
    let database = TestDatabase::start().await;
    let repository = connect_repository(&database).await;
    let account = repository
        .create_financial_account(&account_draft("Girokonto", FinancialAccountType::Bank))
        .await
        .expect("create account");
    let created = repository
        .create_transaction(&transaction_draft(&account.id))
        .await
        .expect("create transaction");

    let error = repository
        .update_transaction(&created.id, &transaction_draft("not-a-uuid"))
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
    direction: TransactionDirection,
    amount_minor_units: i64,
    on: &str,
) {
    repository
        .create_transaction(&TransactionDraft {
            direction,
            transaction_date: date(on),
            amount_minor_units,
            ..transaction_draft(account_id)
        })
        .await
        .expect("create transaction");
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
async fn balance_counts_transactions_from_the_opening_date_through_month_end() {
    use TransactionDirection::{Expense, Income};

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

    // Every amount has its own digit, so a wrongly counted transaction shows in the result.
    for (direction, amount_minor_units, on) in [
        (Expense, 1, "2026-10-04"),
        (Expense, 20, "2026-10-05"),
        (Income, 300, "2026-10-15"),
        (Expense, 4_000, "2026-10-16"),
        (Income, 50_000, "2026-10-31"),
        (Expense, 600_000, "2026-11-01"),
    ] {
        book(&repository, &account.id, direction, amount_minor_units, on).await;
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
        TransactionDirection::Income,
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
        let income = TransactionDirection::Income;
        book(&repository, &account.id, income.clone(), 20, month_end).await;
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
async fn balance_forecast_is_shown_if_upcoming_transactions_cancel_out() {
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
    for direction in [TransactionDirection::Income, TransactionDirection::Expense] {
        book(&repository, &account.id, direction, 5_000, "2026-10-20").await;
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
