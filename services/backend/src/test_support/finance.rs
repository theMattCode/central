use std::sync::Arc;

use chrono::NaiveDate;

use crate::domains::finance::accounts::{
    FinancialAccount, FinancialAccountDraft, FinancialAccountStore, FinancialAccountWithBalance,
};
use crate::domains::finance::contracts::FinanceDataStore;
use crate::domains::finance::ledger::{
    LedgerEntriesQuery, LedgerEntry, LedgerEntryDraft, LedgerEntryListResponse,
};
use crate::domains::finance::service::FinanceService;
use crate::error::ApiError;

/// A finance service for tests of other domains: every call fails, naming the test suite.
pub fn unused_finance_service(suite: &'static str) -> FinanceService {
    let store = Arc::new(UnusedFinanceStore { suite });
    FinanceService::new(store.clone(), store)
}

struct UnusedFinanceStore {
    suite: &'static str,
}

impl UnusedFinanceStore {
    fn unexpected_call(&self) -> ApiError {
        ApiError::Internal(format!(
            "finance store should not be called by {} tests",
            self.suite
        ))
    }
}

#[async_trait::async_trait]
impl FinanceDataStore for UnusedFinanceStore {
    async fn list_ledger_entries(
        &self,
        _query: &LedgerEntriesQuery,
    ) -> Result<LedgerEntryListResponse, ApiError> {
        Err(self.unexpected_call())
    }

    async fn create_ledger_entry(
        &self,
        _draft: &LedgerEntryDraft,
    ) -> Result<LedgerEntry, ApiError> {
        Err(self.unexpected_call())
    }

    async fn update_ledger_entry(
        &self,
        _id: &str,
        _draft: &LedgerEntryDraft,
    ) -> Result<LedgerEntry, ApiError> {
        Err(self.unexpected_call())
    }

    async fn delete_ledger_entry(&self, _id: &str) -> Result<(), ApiError> {
        Err(self.unexpected_call())
    }

    async fn list_category_names(&self) -> Result<Vec<String>, ApiError> {
        Err(self.unexpected_call())
    }
}

#[async_trait::async_trait]
impl FinancialAccountStore for UnusedFinanceStore {
    async fn list_financial_accounts(
        &self,
        _date: NaiveDate,
    ) -> Result<Vec<FinancialAccountWithBalance>, ApiError> {
        Err(self.unexpected_call())
    }

    async fn create_financial_account(
        &self,
        _draft: &FinancialAccountDraft,
    ) -> Result<FinancialAccount, ApiError> {
        Err(self.unexpected_call())
    }

    async fn update_financial_account(
        &self,
        _id: &str,
        _draft: &FinancialAccountDraft,
    ) -> Result<FinancialAccount, ApiError> {
        Err(self.unexpected_call())
    }

    async fn archive_financial_account(&self, _id: &str) -> Result<FinancialAccount, ApiError> {
        Err(self.unexpected_call())
    }

    async fn restore_financial_account(&self, _id: &str) -> Result<FinancialAccount, ApiError> {
        Err(self.unexpected_call())
    }

    async fn reorder_financial_accounts(
        &self,
        _account_ids: &[String],
    ) -> Result<Vec<FinancialAccount>, ApiError> {
        Err(self.unexpected_call())
    }
}
