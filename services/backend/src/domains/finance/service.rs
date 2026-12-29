use std::sync::Arc;

use chrono::NaiveDate;

use crate::domains::finance::accounts::{
    FinancialAccount, FinancialAccountDraft, FinancialAccountListResponse, FinancialAccountStore,
    FinancialAccountWithBalanceListResponse,
};
use crate::domains::finance::categories::CategoryListResponse;
use crate::domains::finance::contracts::FinanceDataStore;
use crate::domains::finance::ledger::{
    LedgerEntriesQuery, LedgerEntry, LedgerEntryDraft, LedgerEntryListResponse,
};
use crate::error::ApiError;

#[derive(Clone)]
pub struct FinanceService {
    store: Arc<dyn FinanceDataStore>,
    accounts: Arc<dyn FinancialAccountStore>,
}

impl FinanceService {
    pub fn new(store: Arc<dyn FinanceDataStore>, accounts: Arc<dyn FinancialAccountStore>) -> Self {
        Self { store, accounts }
    }

    pub async fn list_financial_accounts(
        &self,
        date: NaiveDate,
    ) -> Result<FinancialAccountWithBalanceListResponse, ApiError> {
        let accounts = self.accounts.list_financial_accounts(date).await?;

        Ok(FinancialAccountWithBalanceListResponse { accounts })
    }

    pub async fn create_financial_account(
        &self,
        draft: &FinancialAccountDraft,
    ) -> Result<FinancialAccount, ApiError> {
        self.accounts.create_financial_account(draft).await
    }

    pub async fn update_financial_account(
        &self,
        id: &str,
        draft: &FinancialAccountDraft,
    ) -> Result<FinancialAccount, ApiError> {
        self.accounts.update_financial_account(id, draft).await
    }

    pub async fn archive_financial_account(&self, id: &str) -> Result<FinancialAccount, ApiError> {
        self.accounts.archive_financial_account(id).await
    }

    pub async fn restore_financial_account(&self, id: &str) -> Result<FinancialAccount, ApiError> {
        self.accounts.restore_financial_account(id).await
    }

    pub async fn reorder_financial_accounts(
        &self,
        account_ids: &[String],
    ) -> Result<FinancialAccountListResponse, ApiError> {
        let accounts = self
            .accounts
            .reorder_financial_accounts(account_ids)
            .await?;

        Ok(FinancialAccountListResponse { accounts })
    }

    pub async fn list_ledger_entries(
        &self,
        query: &LedgerEntriesQuery,
    ) -> Result<LedgerEntryListResponse, ApiError> {
        self.store.list_ledger_entries(query).await
    }

    pub async fn create_ledger_entry(
        &self,
        draft: &LedgerEntryDraft,
    ) -> Result<LedgerEntry, ApiError> {
        self.store.create_ledger_entry(draft).await
    }

    pub async fn update_ledger_entry(
        &self,
        id: &str,
        draft: &LedgerEntryDraft,
    ) -> Result<LedgerEntry, ApiError> {
        self.store.update_ledger_entry(id, draft).await
    }

    pub async fn delete_ledger_entry(&self, id: &str) -> Result<(), ApiError> {
        self.store.delete_ledger_entry(id).await
    }

    pub async fn list_categories(&self) -> Result<CategoryListResponse, ApiError> {
        let categories = self.store.list_category_names().await?;

        Ok(CategoryListResponse { categories })
    }
}
