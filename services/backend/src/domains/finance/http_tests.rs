use std::sync::{Arc, Mutex};

use chrono::{DateTime, NaiveDate, Utc};
use reqwest::StatusCode;

use crate::domains::finance::accounts::{
    FinancialAccount, FinancialAccountDraft, FinancialAccountStatus, FinancialAccountStore,
    FinancialAccountWithBalance, OpeningBalance,
};
use crate::domains::finance::balances::{AccountBalance, BalanceForecast};
use crate::domains::finance::contracts::FinanceDataStore;
use crate::domains::finance::ledger::{
    summarize, LedgerEntriesQuery, LedgerEntry, LedgerEntryDraft, LedgerEntryListResponse,
    RelatedLedgerEntry,
};
use crate::domains::finance::model::{format_amount_minor_units, money};
use crate::domains::finance::service::FinanceService;
use crate::domains::weather::contracts::{WeatherDataFetcher, WeatherDataStore};
use crate::domains::weather::model::{
    HourlyWeatherPayload, WeatherForecastResponse, WeatherLocationQuery, WeatherSnapshotResponse,
};
use crate::domains::weather::service::WeatherService;
use crate::{config::Config, context::Context, error::ApiError};

#[derive(Default)]
struct FakeFinanceStore {
    entries: Mutex<Vec<LedgerEntry>>,
    accounts: Mutex<Vec<FinancialAccount>>,
}

#[async_trait::async_trait]
impl FinancialAccountStore for FakeFinanceStore {
    /// Reports the requested date as the forecast date, so tests can see what the store received.
    async fn list_financial_accounts(
        &self,
        date: NaiveDate,
    ) -> Result<Vec<FinancialAccountWithBalance>, ApiError> {
        let accounts = self.accounts.lock().expect("lock accounts").clone();

        Ok(accounts
            .into_iter()
            .map(|account| FinancialAccountWithBalance {
                balance: account.opening_balance.as_ref().map(|_| AccountBalance {
                    current: money(100),
                    month_end_forecast: Some(BalanceForecast {
                        money: money(200),
                        date,
                    }),
                }),
                account,
            })
            .collect())
    }

    async fn create_financial_account(
        &self,
        draft: &FinancialAccountDraft,
    ) -> Result<FinancialAccount, ApiError> {
        let mut accounts = self.accounts.lock().expect("lock accounts");
        let now = Utc::now();
        let account = FinancialAccount {
            id: format!("00000000-0000-7000-9000-{:012}", accounts.len() + 1),
            name: draft.name.clone(),
            account_type: draft.account_type.clone(),
            primary_currency_code: draft.primary_currency_code.clone(),
            display_order: i32::try_from(accounts.len()).expect("display order fits i32"),
            status: FinancialAccountStatus::Active,
            archived_at: None,
            opening_balance: draft.opening_balance.as_ref().map(OpeningBalance::from),
            created_at: now,
            updated_at: now,
        };
        accounts.push(account.clone());

        Ok(account)
    }

    async fn update_financial_account(
        &self,
        id: &str,
        draft: &FinancialAccountDraft,
    ) -> Result<FinancialAccount, ApiError> {
        let mut accounts = self.accounts.lock().expect("lock accounts");
        let Some(account) = accounts.iter_mut().find(|account| account.id == id) else {
            return Err(ApiError::NotFound(format!(
                "Financial account {id} was not found"
            )));
        };

        account.name = draft.name.clone();
        account.account_type = draft.account_type.clone();
        account.primary_currency_code = draft.primary_currency_code.clone();
        account.opening_balance = draft.opening_balance.as_ref().map(OpeningBalance::from);
        account.updated_at = Utc::now();

        Ok(account.clone())
    }

    async fn archive_financial_account(&self, id: &str) -> Result<FinancialAccount, ApiError> {
        let mut accounts = self.accounts.lock().expect("lock accounts");
        let Some(account) = accounts.iter_mut().find(|account| account.id == id) else {
            return Err(ApiError::NotFound(format!(
                "Financial account {id} was not found"
            )));
        };

        account.status = FinancialAccountStatus::Archived;
        account.archived_at.get_or_insert_with(Utc::now);

        Ok(account.clone())
    }

    async fn restore_financial_account(&self, id: &str) -> Result<FinancialAccount, ApiError> {
        let mut accounts = self.accounts.lock().expect("lock accounts");
        let Some(account) = accounts.iter_mut().find(|account| account.id == id) else {
            return Err(ApiError::NotFound(format!(
                "Financial account {id} was not found"
            )));
        };

        account.status = FinancialAccountStatus::Active;
        account.archived_at = None;

        Ok(account.clone())
    }

    async fn reorder_financial_accounts(
        &self,
        account_ids: &[String],
    ) -> Result<Vec<FinancialAccount>, ApiError> {
        let mut accounts = self.accounts.lock().expect("lock accounts");
        for account in accounts.iter_mut() {
            if let Some(position) = account_ids.iter().position(|id| *id == account.id) {
                account.display_order = i32::try_from(position).expect("position fits i32");
            }
        }
        accounts.sort_by_key(|account| account.display_order);

        Ok(accounts.clone())
    }
}

fn to_ledger_entry(id: String, draft: &LedgerEntryDraft) -> LedgerEntry {
    let now = Utc::now();
    LedgerEntry {
        id,
        entry_kind: draft.entry_kind,
        transaction_date: draft.transaction_date,
        amount: format_amount_minor_units(draft.amount_minor_units),
        currency_code: "EUR".to_string(),
        description: draft.description.clone(),
        category: draft.category.clone(),
        note: draft.note.clone(),
        financial_account_id: draft.financial_account_id.clone(),
        financial_account_name: "Test account".to_string(),
        transfer_account_id: draft.transfer_account_id.clone(),
        transfer_account_name: draft
            .transfer_account_id
            .as_ref()
            .map(|_| "Other account".to_string()),
        related_ledger_entry: draft
            .related_ledger_entry_id
            .clone()
            .map(|id| RelatedLedgerEntry {
                id,
                description: Some("Shoes".to_string()),
                transaction_date: draft.transaction_date,
            }),
        created_at: now,
        updated_at: now,
    }
}

fn entry_not_found(id: &str) -> ApiError {
    ApiError::NotFound(format!("Ledger entry {id} was not found"))
}

#[async_trait::async_trait]
impl FinanceDataStore for FakeFinanceStore {
    async fn list_ledger_entries(
        &self,
        query: &LedgerEntriesQuery,
    ) -> Result<LedgerEntryListResponse, ApiError> {
        let entries = self
            .entries
            .lock()
            .expect("lock entries")
            .iter()
            .filter(|entry| {
                entry.transaction_date >= query.start_inclusive
                    && entry.transaction_date < query.end_exclusive
            })
            .cloned()
            .collect::<Vec<_>>();

        Ok(summarize(query, entries))
    }

    async fn create_ledger_entry(&self, draft: &LedgerEntryDraft) -> Result<LedgerEntry, ApiError> {
        let mut entries = self.entries.lock().expect("lock entries");
        let id = format!("00000000-0000-7000-8000-{:012}", entries.len() + 1);
        let entry = to_ledger_entry(id, draft);
        entries.push(entry.clone());

        Ok(entry)
    }

    async fn update_ledger_entry(
        &self,
        id: &str,
        draft: &LedgerEntryDraft,
    ) -> Result<LedgerEntry, ApiError> {
        let mut entries = self.entries.lock().expect("lock entries");
        let entry = entries
            .iter_mut()
            .find(|entry| entry.id == id)
            .ok_or_else(|| entry_not_found(id))?;
        *entry = to_ledger_entry(id.to_string(), draft);

        Ok(entry.clone())
    }

    async fn delete_ledger_entry(&self, id: &str) -> Result<(), ApiError> {
        let mut entries = self.entries.lock().expect("lock entries");
        let old_len = entries.len();
        entries.retain(|entry| entry.id != id);

        if old_len == entries.len() {
            return Err(entry_not_found(id));
        }

        Ok(())
    }

    async fn list_category_names(&self) -> Result<Vec<String>, ApiError> {
        let entries = self.entries.lock().expect("lock entries");

        Ok(entries
            .iter()
            .filter_map(|entry| entry.category.clone())
            .collect())
    }
}

struct FakeWeatherFetcher;

#[async_trait::async_trait]
impl WeatherDataFetcher for FakeWeatherFetcher {
    async fn fetch_weather_snapshot(
        &self,
        _location: &WeatherLocationQuery,
    ) -> Result<WeatherSnapshotResponse, ApiError> {
        Err(ApiError::Internal(
            "weather fetcher should not be called by finance tests".to_string(),
        ))
    }

    async fn fetch_hourly_forecast(
        &self,
        _location: &WeatherLocationQuery,
        _hours_past: u16,
        _hours_future: u16,
    ) -> Result<WeatherForecastResponse, ApiError> {
        Err(ApiError::Internal(
            "weather fetcher should not be called by finance tests".to_string(),
        ))
    }
}

struct FakeWeatherStore;

#[async_trait::async_trait]
impl WeatherDataStore for FakeWeatherStore {
    async fn upsert_current_snapshot(
        &self,
        _snapshot: &WeatherSnapshotResponse,
    ) -> Result<(), ApiError> {
        Ok(())
    }

    async fn upsert_hourly_forecast(
        &self,
        _forecast: &WeatherForecastResponse,
    ) -> Result<(), ApiError> {
        Ok(())
    }

    async fn load_current_snapshot(
        &self,
        _location: &WeatherLocationQuery,
    ) -> Result<Option<WeatherSnapshotResponse>, ApiError> {
        Ok(None)
    }

    async fn load_hourly_forecast_snapshot(
        &self,
        _location: &WeatherLocationQuery,
        _start_inclusive: DateTime<Utc>,
        _end_inclusive: DateTime<Utc>,
    ) -> Result<Option<WeatherForecastResponse>, ApiError> {
        Ok(None)
    }

    async fn load_hourly_forecast_range(
        &self,
        _location: &WeatherLocationQuery,
        _start_inclusive: DateTime<Utc>,
        _end_inclusive: DateTime<Utc>,
    ) -> Result<Vec<HourlyWeatherPayload>, ApiError> {
        Ok(vec![])
    }
}

async fn spawn_http_server(context: Context) -> String {
    let app = crate::http::build_router(context);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind test listener");
    let address = listener.local_addr().expect("listener local addr");

    tokio::spawn(async move {
        axum::serve(listener, app).await.expect("run test server");
    });

    format!("http://{address}")
}

fn test_context() -> Context {
    let finance_store = Arc::new(FakeFinanceStore::default());
    Context {
        config: Arc::new(Config {
            port: 0,
            database_url: "postgres://example".to_string(),
            cors_allow_origin: "*".to_string(),
            weather_config: None,
        }),
        finance_service: FinanceService::new(finance_store.clone(), finance_store),
        weather_service: WeatherService::new(
            Arc::new(FakeWeatherFetcher),
            Arc::new(FakeWeatherStore),
        ),
    }
}

const ENTRIES_PATH: &str = "/api/v1/finance/ledger-entries";
const UNKNOWN_ENTRY_ID: &str = "00000000-0000-7000-8000-000000000404";

#[tokio::test]
async fn ledger_entries_of_every_kind_can_be_created_listed_changed_and_deleted() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();
    let entries_url = format!("{base_url}{ENTRIES_PATH}");
    let list = || async {
        client
            .get(format!("{entries_url}?from=2026-05-01&to=2026-05-31"))
            .send()
            .await
            .expect("list ledger entries")
    };
    let mut ids = Vec::new();

    for input in [
        serde_json::json!({
            "entryKind": "income", "transactionDate": "2026-05-05", "amount": "123.45",
            "description": "Salary", "category": "Work", "financialAccountId": "giro"
        }),
        serde_json::json!({
            "entryKind": "expense", "transactionDate": "2026-05-05", "amount": "50",
            "description": "Shoes", "category": "Clothes", "note": "Sale", "financialAccountId": "giro"
        }),
        serde_json::json!({
            "entryKind": "expense_reversal", "transactionDate": "2026-05-06", "amount": "20.00",
            "description": "Shoes", "financialAccountId": "giro", "relatedLedgerEntryId": "shoes"
        }),
        serde_json::json!({
            "entryKind": "transfer", "transactionDate": "2026-05-07", "amount": "1000.00",
            "financialAccountId": "giro", "transferAccountId": "savings"
        }),
    ] {
        let response = client
            .post(&entries_url)
            .json(&input)
            .send()
            .await
            .expect("create ledger entry");
        assert_eq!(response.status(), StatusCode::CREATED, "{input}");
        let created: serde_json::Value = response.json().await.expect("json payload");
        assert_eq!(created["entryKind"], input["entryKind"]);
        ids.push(created["id"].as_str().expect("id").to_string());
    }

    let response = list().await;
    assert_eq!(response.status(), StatusCode::OK);
    let payload: serde_json::Value = response.json().await.expect("json payload");
    assert_eq!(payload["from"], "2026-05-01");
    assert_eq!(payload["to"], "2026-05-31");
    assert_eq!(payload["summary"]["incomeTotal"]["amount"], "123.45");
    assert_eq!(payload["summary"]["expenseTotal"]["amount"], "30.00");
    assert_eq!(payload["summary"]["netTotal"]["amount"], "93.45");
    assert_eq!(
        payload["entries"][2]["relatedLedgerEntry"],
        serde_json::json!({
            "id": "shoes", "description": "Shoes", "transactionDate": "2026-05-06"
        })
    );
    let mut transfer = payload["entries"][3].clone();
    for timestamp in ["createdAt", "updatedAt"] {
        let value = transfer.as_object_mut().expect("entry").remove(timestamp);
        assert!(value.is_some_and(|value| value.is_string()), "{timestamp}");
    }
    assert_eq!(
        transfer,
        serde_json::json!({
            "id": ids[3], "entryKind": "transfer", "transactionDate": "2026-05-07",
            "amount": "1000.00", "currencyCode": "EUR", "description": null, "category": null,
            "note": null, "financialAccountId": "giro", "financialAccountName": "Test account",
            "transferAccountId": "savings", "transferAccountName": "Other account",
            "relatedLedgerEntry": null
        })
    );

    // Editing works without a category, unlike creating.
    let response = client
        .put(format!("{entries_url}/{}", ids[0]))
        .json(&serde_json::json!({
            "entryKind": "income", "transactionDate": "2026-05-05", "amount": "100",
            "description": "Salary", "financialAccountId": "giro"
        }))
        .send()
        .await
        .expect("update ledger entry");
    assert_eq!(response.status(), StatusCode::OK);
    let updated: serde_json::Value = response.json().await.expect("json payload");
    assert_eq!(updated["amount"], "100.00");

    for id in ids {
        let response = client
            .delete(format!("{entries_url}/{id}"))
            .send()
            .await
            .expect("delete ledger entry");
        assert_eq!(response.status(), StatusCode::NO_CONTENT);
    }
    let payload: serde_json::Value = list().await.json().await.expect("json payload");
    assert_eq!(payload["entries"], serde_json::json!([]));
}

#[tokio::test]
async fn invalid_ledger_entries_return_bad_request_with_a_message() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();
    let valid = serde_json::json!({
        "entryKind": "expense", "transactionDate": "2026-05-05", "amount": "12.30",
        "description": "Groceries", "category": "Food", "financialAccountId": "giro"
    });

    for (field, value) in [
        ("entryKind", serde_json::json!("gift")),
        ("transactionDate", serde_json::json!("yesterday")),
        ("amount", serde_json::json!("12.345")),
        ("category", serde_json::Value::Null),
        ("financialAccountId", serde_json::Value::Null),
        ("transferAccountId", serde_json::json!("savings")),
    ] {
        let mut input = valid.clone();
        input[field] = value;
        let response = client
            .post(format!("{base_url}{ENTRIES_PATH}"))
            .json(&input)
            .send()
            .await
            .expect("create ledger entry");

        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{field}");
        let payload: serde_json::Value = response.json().await.expect("json payload");
        let message = payload["error"]["message"].as_str().expect("message");
        assert!(message.contains(field), "{field}: {message}");
    }
}

#[tokio::test]
async fn categories_of_ledger_entries_can_be_listed() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();
    client
        .post(format!("{base_url}{ENTRIES_PATH}"))
        .json(&serde_json::json!({
            "entryKind": "expense", "transactionDate": "2026-05-05", "amount": "12.30",
            "description": "Groceries", "category": "Food", "financialAccountId": "giro"
        }))
        .send()
        .await
        .expect("create ledger entry");

    let response = reqwest::get(format!("{base_url}/api/v1/finance/categories"))
        .await
        .expect("list categories");

    assert_eq!(response.status(), StatusCode::OK);
    let payload: serde_json::Value = response.json().await.expect("json payload");
    assert_eq!(payload, serde_json::json!({ "categories": ["Food"] }));
}

#[tokio::test]
async fn unknown_ledger_entries_return_not_found() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();
    let url = format!("{base_url}{ENTRIES_PATH}/{UNKNOWN_ENTRY_ID}");

    let update = client.put(&url).json(&serde_json::json!({
        "entryKind": "transfer", "transactionDate": "2026-05-05", "amount": "1",
        "financialAccountId": "giro", "transferAccountId": "savings"
    }));
    for request in [update, client.delete(&url)] {
        let response = request.send().await.expect("send request");
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }
}

#[tokio::test]
async fn the_former_transactions_route_is_gone() {
    let base_url = spawn_http_server(test_context()).await;

    let response = reqwest::get(format!(
        "{base_url}/api/v1/finance/transactions?from=2026-05-01&to=2026-05-31"
    ))
    .await
    .expect("request the former route");

    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn list_financial_accounts_returns_empty_list() {
    let base_url = spawn_http_server(test_context()).await;

    let response = reqwest::get(format!("{base_url}/api/v1/finance/accounts"))
        .await
        .expect("list accounts");

    assert_eq!(response.status(), StatusCode::OK);
    let payload: serde_json::Value = response.json().await.expect("json payload");
    assert_eq!(payload, serde_json::json!({ "accounts": [] }));
}

#[tokio::test]
async fn create_financial_account_returns_created_account_and_lists_it() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();

    let create_response = client
        .post(format!("{base_url}/api/v1/finance/accounts"))
        .json(&serde_json::json!({
            "name": " Depot ",
            "accountType": "investment",
            "primaryCurrencyCode": "EUR"
        }))
        .send()
        .await
        .expect("create account");

    assert_eq!(create_response.status(), StatusCode::CREATED);
    let created: serde_json::Value = create_response.json().await.expect("json payload");
    assert_eq!(created["name"], "Depot");
    assert_eq!(created["accountType"], "investment");
    assert_eq!(created["primaryCurrencyCode"], "EUR");
    assert_eq!(created["status"], "active");
    assert_eq!(created["displayOrder"], 0);
    assert_eq!(created["archivedAt"], serde_json::Value::Null);

    let list: serde_json::Value = client
        .get(format!("{base_url}/api/v1/finance/accounts"))
        .send()
        .await
        .expect("list accounts")
        .json()
        .await
        .expect("json payload");
    let mut expected = created;
    expected["balance"] = serde_json::Value::Null;
    assert_eq!(list["accounts"], serde_json::json!([expected]));
}

#[tokio::test]
async fn financial_account_with_opening_balance_is_listed_with_its_balance() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();
    let opening_balance = serde_json::json!({ "amount": "-1234.50", "date": "2026-12-01" });

    let create_response = client
        .post(format!("{base_url}/api/v1/finance/accounts"))
        .json(&serde_json::json!({
            "name": "Loan",
            "accountType": "loan",
            "primaryCurrencyCode": "EUR",
            "openingBalance": opening_balance
        }))
        .send()
        .await
        .expect("create account");

    assert_eq!(create_response.status(), StatusCode::CREATED);
    let created: serde_json::Value = create_response.json().await.expect("json payload");
    assert_eq!(created["openingBalance"], opening_balance);

    let list: serde_json::Value = client
        .get(format!(
            "{base_url}/api/v1/finance/accounts?date=2026-12-28"
        ))
        .send()
        .await
        .expect("list accounts")
        .json()
        .await
        .expect("json payload");
    assert_eq!(list["accounts"][0]["openingBalance"], opening_balance);
    assert_eq!(
        list["accounts"][0]["balance"],
        serde_json::json!({
            "current": { "amount": "1.00", "currencyCode": "EUR" },
            "monthEndForecast": { "amount": "2.00", "currencyCode": "EUR", "date": "2026-12-28" }
        })
    );
}

#[tokio::test]
async fn update_financial_account_with_null_removes_the_opening_balance() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();
    let mut body = serde_json::json!({
        "name": "Girokonto",
        "accountType": "bank",
        "primaryCurrencyCode": "EUR",
        "openingBalance": { "amount": "1.00", "date": "2026-12-01" }
    });
    let created: serde_json::Value = client
        .post(format!("{base_url}/api/v1/finance/accounts"))
        .json(&body)
        .send()
        .await
        .expect("create account")
        .json()
        .await
        .expect("json payload");
    assert_eq!(created["openingBalance"]["amount"], "1.00");
    let id = created["id"].as_str().expect("account id");

    body["openingBalance"] = serde_json::Value::Null;
    let response = client
        .put(format!("{base_url}/api/v1/finance/accounts/{id}"))
        .json(&body)
        .send()
        .await
        .expect("update account");

    assert_eq!(response.status(), StatusCode::OK);
    let updated: serde_json::Value = response.json().await.expect("json payload");
    assert_eq!(updated["openingBalance"], serde_json::Value::Null);
}

#[tokio::test]
async fn list_financial_accounts_with_malformed_date_returns_bad_request() {
    let base_url = spawn_http_server(test_context()).await;

    let response = reqwest::get(format!("{base_url}/api/v1/finance/accounts?date=today"))
        .await
        .expect("list accounts");

    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn create_financial_account_with_invalid_input_returns_bad_request() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();

    let bodies = [
        serde_json::json!({ "name": "", "accountType": "cash", "primaryCurrencyCode": "EUR" }),
        serde_json::json!({ "name": "Wallet", "accountType": "savings", "primaryCurrencyCode": "EUR" }),
        serde_json::json!({ "name": "Wallet", "accountType": "cash", "primaryCurrencyCode": "eur" }),
        serde_json::json!({
            "name": "Wallet", "accountType": "cash", "primaryCurrencyCode": "EUR",
            "openingBalance": { "amount": "1,50", "date": "2026-12-28" }
        }),
        serde_json::json!({
            "name": "Wallet", "accountType": "cash", "primaryCurrencyCode": "EUR",
            "openingBalance": { "amount": "1.50" }
        }),
    ];
    for (body, field) in bodies.into_iter().zip([
        "name",
        "accountType",
        "primaryCurrencyCode",
        "openingBalance.amount",
        "openingBalance.date",
    ]) {
        let response = client
            .post(format!("{base_url}/api/v1/finance/accounts"))
            .json(&body)
            .send()
            .await
            .expect("create account");

        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{body}");
        let payload: serde_json::Value = response.json().await.expect("json payload");
        assert_eq!(payload["error"]["code"], "bad_request", "{body}");
        let message = payload["error"]["message"].as_str().expect("message");
        assert!(message.contains(field), "{body} gave {message}");
    }

    let list: serde_json::Value = client
        .get(format!("{base_url}/api/v1/finance/accounts"))
        .send()
        .await
        .expect("list accounts")
        .json()
        .await
        .expect("json payload");
    assert_eq!(list, serde_json::json!({ "accounts": [] }));
}

async fn create_test_account(client: &reqwest::Client, base_url: &str) -> serde_json::Value {
    client
        .post(format!("{base_url}/api/v1/finance/accounts"))
        .json(&serde_json::json!({
            "name": "Wallet",
            "accountType": "cash",
            "primaryCurrencyCode": "EUR"
        }))
        .send()
        .await
        .expect("create account")
        .json()
        .await
        .expect("json payload")
}

#[tokio::test]
async fn update_financial_account_returns_updated_account() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();
    let created = create_test_account(&client, &base_url).await;

    let response = client
        .put(format!(
            "{base_url}/api/v1/finance/accounts/{}",
            created["id"].as_str().expect("account id")
        ))
        .json(&serde_json::json!({
            "name": "Travel wallet",
            "accountType": "credit",
            "primaryCurrencyCode": "USD"
        }))
        .send()
        .await
        .expect("update account");

    assert_eq!(response.status(), StatusCode::OK);
    let updated: serde_json::Value = response.json().await.expect("json payload");
    assert_eq!(updated["id"], created["id"]);
    assert_eq!(updated["name"], "Travel wallet");
    assert_eq!(updated["accountType"], "credit");
    assert_eq!(updated["primaryCurrencyCode"], "USD");
}

#[tokio::test]
async fn update_financial_account_with_invalid_input_returns_bad_request() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();
    let created = create_test_account(&client, &base_url).await;

    let response = client
        .put(format!(
            "{base_url}/api/v1/finance/accounts/{}",
            created["id"].as_str().expect("account id")
        ))
        .json(&serde_json::json!({ "name": "Wallet", "accountType": "cash", "primaryCurrencyCode": "euro" }))
        .send()
        .await
        .expect("update account");

    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn update_unknown_financial_account_returns_not_found() {
    let base_url = spawn_http_server(test_context()).await;

    let response = reqwest::Client::new()
        .put(format!(
            "{base_url}/api/v1/finance/accounts/00000000-0000-7000-9000-000000000404"
        ))
        .json(&serde_json::json!({ "name": "Wallet", "accountType": "cash", "primaryCurrencyCode": "EUR" }))
        .send()
        .await
        .expect("update account");

    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[test]
fn conflict_maps_to_409() {
    let error = ApiError::Conflict("conflict".to_string());

    assert_eq!(error.status_code(), StatusCode::CONFLICT);
    assert_eq!(error.code(), "conflict");
}

#[tokio::test]
async fn archive_and_restore_financial_account_return_the_account() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();
    let created = create_test_account(&client, &base_url).await;
    let account_url = format!(
        "{base_url}/api/v1/finance/accounts/{}",
        created["id"].as_str().expect("account id")
    );

    let archive_response = client
        .post(format!("{account_url}/archive"))
        .send()
        .await
        .expect("archive account");

    assert_eq!(archive_response.status(), StatusCode::OK);
    let archived: serde_json::Value = archive_response.json().await.expect("json payload");
    assert_eq!(archived["status"], "archived");
    assert!(archived["archivedAt"].is_string());

    let restore_response = client
        .post(format!("{account_url}/restore"))
        .send()
        .await
        .expect("restore account");

    assert_eq!(restore_response.status(), StatusCode::OK);
    let restored: serde_json::Value = restore_response.json().await.expect("json payload");
    assert_eq!(restored["status"], "active");
    assert_eq!(restored["archivedAt"], serde_json::Value::Null);
}

#[tokio::test]
async fn archive_and_restore_unknown_financial_account_return_not_found() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();

    for action in ["archive", "restore"] {
        let response = client
            .post(format!(
                "{base_url}/api/v1/finance/accounts/00000000-0000-7000-9000-000000000404/{action}"
            ))
            .send()
            .await
            .expect("post account action");

        assert_eq!(response.status(), StatusCode::NOT_FOUND, "{action}");
    }
}

#[tokio::test]
async fn reorder_financial_accounts_returns_accounts_in_new_order() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();
    let first = create_test_account(&client, &base_url).await;
    let second = create_test_account(&client, &base_url).await;

    let response = client
        .put(format!("{base_url}/api/v1/finance/accounts/order"))
        .json(&serde_json::json!({ "accountIds": [second["id"], first["id"]] }))
        .send()
        .await
        .expect("reorder accounts");

    assert_eq!(response.status(), StatusCode::OK);
    let payload: serde_json::Value = response.json().await.expect("json payload");
    let ids = payload["accounts"]
        .as_array()
        .expect("accounts array")
        .iter()
        .map(|account| account["id"].clone())
        .collect::<Vec<_>>();
    assert_eq!(ids, [second["id"].clone(), first["id"].clone()]);
}

#[tokio::test]
async fn reorder_financial_accounts_with_duplicates_returns_bad_request() {
    let base_url = spawn_http_server(test_context()).await;
    let client = reqwest::Client::new();
    let account = create_test_account(&client, &base_url).await;

    let response = client
        .put(format!("{base_url}/api/v1/finance/accounts/order"))
        .json(&serde_json::json!({ "accountIds": [account["id"], account["id"]] }))
        .send()
        .await
        .expect("reorder accounts");

    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}
