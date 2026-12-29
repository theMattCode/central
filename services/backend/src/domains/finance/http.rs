use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};

use crate::domains::finance::accounts::{
    FinancialAccount, FinancialAccountInput, FinancialAccountListResponse,
    FinancialAccountOrderInput, FinancialAccountWithBalanceListResponse,
    FinancialAccountsQueryInput,
};
use crate::domains::finance::categories::CategoryListResponse;
use crate::domains::finance::ledger::{
    LedgerEntriesQueryInput, LedgerEntry, LedgerEntryInput, LedgerEntryListResponse,
};
use crate::{context::Context, error::ApiError};

pub(in crate::domains::finance) async fn list_ledger_entries(
    State(context): State<Context>,
    Query(query): Query<LedgerEntriesQueryInput>,
) -> Result<Json<LedgerEntryListResponse>, ApiError> {
    let ledger_query = query.into_query()?;
    let response = context
        .finance_service
        .list_ledger_entries(&ledger_query)
        .await?;

    Ok(Json(response))
}

pub(in crate::domains::finance) async fn create_ledger_entry(
    State(context): State<Context>,
    Json(input): Json<LedgerEntryInput>,
) -> Result<(StatusCode, Json<LedgerEntry>), ApiError> {
    let draft = input.into_new_draft()?;
    let response = context.finance_service.create_ledger_entry(&draft).await?;

    Ok((StatusCode::CREATED, Json(response)))
}

pub(in crate::domains::finance) async fn update_ledger_entry(
    State(context): State<Context>,
    Path(id): Path<String>,
    Json(input): Json<LedgerEntryInput>,
) -> Result<Json<LedgerEntry>, ApiError> {
    let draft = input.into_draft()?;
    let response = context
        .finance_service
        .update_ledger_entry(&id, &draft)
        .await?;

    Ok(Json(response))
}

pub(in crate::domains::finance) async fn delete_ledger_entry(
    State(context): State<Context>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    context.finance_service.delete_ledger_entry(&id).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub(in crate::domains::finance) async fn list_categories(
    State(context): State<Context>,
) -> Result<Json<CategoryListResponse>, ApiError> {
    let response = context.finance_service.list_categories().await?;

    Ok(Json(response))
}

pub(in crate::domains::finance) async fn list_financial_accounts(
    State(context): State<Context>,
    Query(query): Query<FinancialAccountsQueryInput>,
) -> Result<Json<FinancialAccountWithBalanceListResponse>, ApiError> {
    let response = context
        .finance_service
        .list_financial_accounts(query.into_date()?)
        .await?;

    Ok(Json(response))
}

pub(in crate::domains::finance) async fn create_financial_account(
    State(context): State<Context>,
    Json(input): Json<FinancialAccountInput>,
) -> Result<(StatusCode, Json<FinancialAccount>), ApiError> {
    let draft = input.into_draft()?;
    let response = context
        .finance_service
        .create_financial_account(&draft)
        .await?;

    Ok((StatusCode::CREATED, Json(response)))
}

pub(in crate::domains::finance) async fn update_financial_account(
    State(context): State<Context>,
    Path(id): Path<String>,
    Json(input): Json<FinancialAccountInput>,
) -> Result<Json<FinancialAccount>, ApiError> {
    let draft = input.into_draft()?;
    let response = context
        .finance_service
        .update_financial_account(&id, &draft)
        .await?;

    Ok(Json(response))
}

pub(in crate::domains::finance) async fn archive_financial_account(
    State(context): State<Context>,
    Path(id): Path<String>,
) -> Result<Json<FinancialAccount>, ApiError> {
    let response = context
        .finance_service
        .archive_financial_account(&id)
        .await?;

    Ok(Json(response))
}

pub(in crate::domains::finance) async fn restore_financial_account(
    State(context): State<Context>,
    Path(id): Path<String>,
) -> Result<Json<FinancialAccount>, ApiError> {
    let response = context
        .finance_service
        .restore_financial_account(&id)
        .await?;

    Ok(Json(response))
}

pub(in crate::domains::finance) async fn reorder_financial_accounts(
    State(context): State<Context>,
    Json(input): Json<FinancialAccountOrderInput>,
) -> Result<Json<FinancialAccountListResponse>, ApiError> {
    let account_ids = input.into_account_ids()?;
    let response = context
        .finance_service
        .reorder_financial_accounts(&account_ids)
        .await?;

    Ok(Json(response))
}
