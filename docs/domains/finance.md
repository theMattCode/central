# Finance

Finance tracks money moving in and out of the user's life so the user can understand income, expenses, balances, and
plans over time.

Schema: `service_finance` (introduced by migration `0005_replace-finance-mvp-with-foundation.sql`).
Backend code: `services/backend/src/domains/finance`. Cockpit code: `apps/cockpit/src/domain/finance`.

## Status

- **Implemented end to end:**
  - **Financial Accounts**: create, edit, reorder, archive, and restore (`/api/v1/finance/accounts`, Cockpit route
    `/finance/accounts`), with an optional **Opening Balance**, the **Current Balance**, and a **Month-End Forecast**.
  - Manual **Transactions** of every kind with monthly summaries: **Income**, **Expenses**, **Expense Reversals**, and
    **Transfers** (`/api/v1/finance/ledger-entries`, Cockpit route `/finance/transactions`). They are stored as
    **Ledger Entries**.
  - **Categories** are created by entering their name on a **Transaction**, and all of them are suggested there
    (`/api/v1/finance/categories`). They can't be renamed, archived, or nested yet.
- **Modelled, not yet exposed:** **Category** hierarchy, **Balance Snapshots**, **Budgets**, and **Recurring Plans**.
  Their schema and backend types exist and are under active development.

## Language

**Financial Account**:
A place where money or assets are held or owed: `cash`, `bank`, `credit`, `loan`, or `investment`. Has a primary
**Currency** and a user-chosen display order. It is `active` or `archived`; archiving can be undone by restoring it.
_Avoid_: Wallet, pot

**Ledger Entry**:
The single persisted record of a money movement. Its kind is `income`, `expense`, `expense_reversal`, or `transfer`.
_Avoid_: Entry, item, booking

**Transaction**:
The UI term for a **Ledger Entry** of any kind recorded by the user. The API and the code say ledger entry.
_Avoid_: Using it for candidates

**Income**:
A ledger entry that increases available money.
_Avoid_: Revenue, earning

**Expense**:
A ledger entry that decreases available money.
_Avoid_: Spending, cost

**Expense Reversal**:
A ledger entry that undoes all or part of an earlier **Expense**, for example a refund. It increases the account balance
and reduces the expense total, which can become negative. The UI calls it a refund.
_Avoid_: Negative expense, income

**Transfer**:
A ledger entry that moves money from a source to a destination **Financial Account** without changing net worth. It counts
neither as **Income** nor as **Expense**. Paying a credit card bill is a transfer to the `credit` account.
_Avoid_: Income plus expense pair

**Entry Status**:
`confirmed` entries count in reports. `candidate` entries are suggestions (`imported` or `recurring`) that the user
still has to confirm or `dismiss`.

**Category**:
A user-facing label that groups ledger entries for review. Categories can be nested through a parent category.
_Avoid_: Tag, bucket

**Amount**:
The positive monetary value of a ledger entry, stored in minor currency units (`amount_minor_units`). The direction
comes from the entry kind, never from the sign.
_Avoid_: Float amount, decimal amount, signed amount

**Currency**:
The ISO 4217 code of an amount. The implemented transaction flow currently uses `EUR` only.
_Avoid_: Money type

**Transaction Date**:
The calendar date when the money movement occurred.
_Avoid_: Entry date, created date

**Opening Balance**:
The signed balance of a **Financial Account** at the start of its opening date, entered by the user. Debts are negative
for every account type. Stored on the account itself.
_Avoid_: Initial amount, start amount

**Current Balance**:
The **Opening Balance** plus **Income**, **Expense Reversals**, and incoming **Transfers**, minus **Expenses** and
outgoing **Transfers**, dated from the opening date through today. Earlier **Transactions** are already part of the
**Opening Balance**. Unknown without an **Opening Balance** and before its date.

**Month-End Forecast**:
The balance on the last day of the current month, including **Transactions** already recorded for the days after today.
It only exists if there are such **Transactions**. **Recurring Plans** are not included.

**Balance Snapshot**:
The known balance of a **Financial Account** on a given date, reserved for verifying computed balances. It is not the
**Opening Balance**.

**Budget**:
A monthly plan with **Budget Allocations**: a planned amount per **Category**.

**Recurring Plan**:
An expected income, expense, or transfer on a weekly, monthly, or yearly schedule. It produces `recurring`
**candidate** ledger entries.

## Relationships

- A **Ledger Entry** has exactly one kind; a single movement is never both **Income** and **Expense**
- A **Ledger Entry** has one positive **Amount**, one **Currency**, and one user-selected **Transaction Date**
- A **Ledger Entry** belongs to zero or one **Category**; a **Transfer** has none, and new **Income** and **Expenses**
  need one. Existing entries without a **Category** stay valid and editable
- Every kind except a **Transfer** has a description
- An **Income**, **Expense**, or **Expense Reversal** belongs to exactly one **Financial Account**, and its **Currency** is that account's
  primary **Currency**
- New entries can only be booked on `active` **Financial Accounts**; existing entries keep their account when it is
  archived
- The primary **Currency** of a **Financial Account** can't change once entries reference it
- A **Financial Account** has at most one **Opening Balance**, in its primary **Currency**
- A **Transfer** references a source and a destination **Financial Account**, which differ and have the same **Currency**.
  Each account applies its own opening date to it
- An **Expense Reversal** can reference the **Expense** it reverses. The reference is only informative: the amounts are not
  compared, and the reversal may use another account. It is removed when the **Expense** is deleted or changes its kind
- A **Budget** covers one month and **Currency** and has at most one **Budget Allocation** per **Category**

## Example dialogue

> **Dev:** "Can one **Transaction** be both **Income** and **Expense**?"
> **Domain expert:** "No. Split it into separate **Transactions** if both money directions need tracking."
>
> **Dev:** "If salary arrives on January 31 but is entered on February 2, which date drives reports?"
> **Domain expert:** "The **Transaction Date** is January 31. The recorded-at timestamp is only metadata."
>
> **Dev:** "A refund arrives for last month's purchase. Is that **Income**?"
> **Domain expert:** "No, it is an **Expense Reversal** that references the original **Expense**."
>
> **Dev:** "Money moves from the checking to the savings account. Is that an **Expense** and an **Income**?"
> **Domain expert:** "No, it is one **Transfer**. Both balances change, the totals of the month don't."

> **Dev:** "The account was opened with 1,000 on December 28. An expense from last week is entered later. Does it lower
> the **Current Balance**?"
> **Domain expert:** "No. The bank had already deducted it when the **Opening Balance** was read."

## Planned extensions

Bank sync (imported candidates), invoices, tax, and multi-currency.
