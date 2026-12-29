use crate::domains::finance::ledger::{
    LedgerEntriesQuery, LedgerEntry, LedgerEntryDraft, LedgerEntryListResponse,
};
use crate::error::ApiError;

#[async_trait::async_trait]
pub trait FinanceDataStore: Send + Sync {
    async fn list_ledger_entries(
        &self,
        query: &LedgerEntriesQuery,
    ) -> Result<LedgerEntryListResponse, ApiError>;

    async fn create_ledger_entry(&self, draft: &LedgerEntryDraft) -> Result<LedgerEntry, ApiError>;

    async fn update_ledger_entry(
        &self,
        id: &str,
        draft: &LedgerEntryDraft,
    ) -> Result<LedgerEntry, ApiError>;

    async fn delete_ledger_entry(&self, id: &str) -> Result<(), ApiError>;
}
