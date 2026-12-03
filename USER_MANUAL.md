# Expense Tracker Pro — User Manual (v4.2.0)

Welcome to **Expense Tracker Pro**. This user manual provides complete documentation of the application's interface, accounting principles, navigation workflows, and financial features.

---

## Important Notice: Manual Financial Ledger

> [!IMPORTANT]
> **Expense Tracker Pro is an offline-first personal financial ledger, not a banking client.**
> - The application does **not** connect to bank APIs (e.g. Open Banking, Plaid) and does **not** initiate or execute real money transfers between bank accounts.
> - When you record an "Expense", "Income", "Transfer", or "Credit Card Repayment", you are recording a bookkeeping ledger entry reflecting real-world actions you have taken with your financial institutions.
> - Projected interest charges, estimated cashback, and statement due alerts are **analytical simulations and reminders** to help you make informed financial decisions. They are not bank-cleared debits until you explicitly record them as transactions.

---

## 1. Application Navigation Architecture

The application interface is anchored by a floating frosted **Liquid Glass** bottom dock on mobile (which automatically hides when modals or the soft keyboard open) and a harmonized **Desktop Sidebar** (with `N` shortcut for quick capture) on desktop:

```
┌────────────────────────────────────────────────────────┐
│  [ Home ]    [ Stats ]    ( + )    [ Hub ]   [ Profile ]│
└────────────────────────────────────────────────────────┘
```

1. **Home (`/`)**: Your financial dashboard. Displays active wallet accounts in a horizontal carousel, Available Cash, Savings, Net Total, Outstanding Credit Card Balance, Net Financial Position, spending trend sparklines, proactive statement due alerts, and daily/weekly KPI scorecards.
2. **Stats (`/analytics`)**: Deep financial analytics, spending velocity projections (excluding fixed bills), category donut breakdowns, month-over-month comparisons, the monthly thermal receipt generator, and the accountant CSV export wizard.
3. **Add Transaction (Center `+` FAB)**:
   - **Tap**: Opens the full transaction modal (Expense, Income, Transfer) with integer-cent accuracy, category auto-suggest, and claimable split-bill toggles.
   - **Press and Hold (450ms)**: Opens the **Quick Add** sheet featuring your top 4 repetitive spending patterns from the last 30 days for one-tap logging.
4. **Hub (`/hub`)**: Central command center for dedicated workspace modules:
   - **Heatmap Calendar (`/calendar`)**: Visual spending intensity grid with date-by-date expense drill-down.
   - **Financial Planning (`/goals`)**: Pinned savings goals, recurring subscriptions, utility bills, food budget, and salary planner.
   - **Credit Cards (`/hub/credit-cards`)**: Redesigned hero card with inline credit utilization bar, `⚙️` Card Settings sheet, compact statement & cashback strips, conditional overdue-only interest alerts, unified `Charges | Repayments` activity card, and smart `Pay Credit Card` presets.
   - **Asset Vault (`/vault`)**: Physical gear registry, serial numbers, warranties, and maintenance logs.
   - **Claims & Splits (`/hub/claims`)**: Reimbursable company claims and shared split-bills.
   - **Shared Pools (`/hub/shared-pools`)**: Prepaid shared subscriptions (e.g., Spotify Family) with `Full Pre-Fund` or `Friends Reserve Only` modes, protected `Reserved` vs. `Free` cash tracking, exact cent split reconciliation, and 1-click card settlement.
5. **Profile (`/profile`)**: Account management, custom categories, biometric/PIN security, Light/Dark/AMOLED and **Liquid Glass** theme toggles, AI Assistant setup (Google Gemini API key), and backup/reset tools.

---

## 2. Financial Accounts & Core Accounting Principles

Expense Tracker Pro maintains strict double-entry accounting integrity across all accounts, separating liquid cash assets from credit liabilities.

### The 6 Account Kinds

When creating or editing an account in **Profile → Manage Accounts**, you designate its kind:
- 🏦 **Bank (`bank`)**: Daily operating bank accounts, checking accounts, and salary deposit accounts.
- 💵 **Cash (`cash`)**: Physical cash in your wallet, purse, or emergency cash box.
- 📱 **E-Wallet (`ewallet`)**: Digital prepaid stored-value wallets (e.g. Touch 'n Go eWallet, GrabPay, Boost, Apple Cash).
- 🐷 **Savings (`savings`)**: High-yield savings accounts, fixed deposits, or emergency funds.
- 📈 **Investment (`investment`)**: Brokerage, robo-advisor, or long-term investment accounts included in **Net Financial Position**.
- 💳 **Credit Card (`credit_card`)**: Revolving credit cards treated strictly as financial liabilities.

### Editing & Reordering Accounts and Categories (`Manage Accounts` / `Manage Categories`)

To rename, re-classify, or reorder items in **Profile → Manage Accounts** or **Profile → Manage Categories**:
1. **Grip-Handle Reordering**: Grab and drag the **6-dot grip handle (`⋮⋮`)** on the left side of any row to reorder it. Swiping anywhere else on the row smoothly scrolls the list without accidentally shifting items.
2. **Edit Name & Account Type**: Tap the **pencil icon** next to an account row to rename it and, for non-credit-card accounts, choose between **Bank**, **Savings**, **E-Wallet**, **Cash**, and **Investment** (note: active Shared Pool holding accounts cannot be switched to **Investment** while the pool is active).
3. **Credit Card Type Lock**: Accounts created as **Credit Card (`credit_card`)** keep their type locked (`Credit Card · Type locked`) so issued statements, repayment allocations, and liability math remain intact.

### Toggling the Apple Liquid Glass Theme (`Profile → Appearance`)

1. Open **Profile → Appearance**.
2. Toggle **Liquid Glass** ON (enabled by default) for frosted translucent chrome, subtle ambient light refraction, and satin-glass cards across Light, Dark, and AMOLED modes.
3. Toggle **Liquid Glass** OFF anytime to return to crisp solid surfaces.

### Key Financial Terminology

To avoid ambiguity, the application uses standardized financial terminology throughout the user interface:

| Term | Definition & Formula |
|---|---|
| **Available Cash** | Total liquid operational funds: `Bank + Cash + E-Wallet`. If the user preference *"Include Savings"* is enabled, dedicated `Savings` accounts are also included. |
| **Savings** | Sum of dedicated savings and fixed deposit accounts. |
| **Net Total** | Operational spending power displayed on the main dashboard: `Available Cash - Outstanding Credit Card Balance`. |
| **Net Financial Position** | True comprehensive net worth: `(Available Cash + Savings + Investments + Credit Assets) - Liabilities`. Dedicated savings are **always** included in this figure regardless of the *"Include Savings"* toggle. |
| **Outstanding Credit Card Balance** | Total current debt owed across credit card accounts (negative card balances). |
| **Statement Balance** | The total billed amount due on the latest closed monthly bank statement. |
| **Statement Remaining** | The unpaid portion of an issued statement after subtracting repayments: `Statement Balance - Allocated Repayments`. |
| **Payment Due** | The amount required by the bank on the due date (either the Minimum Due or the full Statement Remaining). |
| **Confirmed Cashback** | Cashback officially credited to your statement or bank account and recorded in your ledger. |
| **Estimated Interest** | Simulated finance charges calculated based on your card's APR and revolving balance. |

---

## 3. Practical Financial Workflows & Examples

### A. Recording Daily Expenses and Income (Adaptive Quick-Select)

1. Tap the center **`+`** button in the floating bottom dock (or press **`N`** on desktop).
2. Select **Expense** or **Income** and enter the amount (e.g. `24.50`). The app calculates with integer cents (`2450`) to eliminate floating-point rounding errors.
3. Select the **Account** and **Category** using **Adaptive Quick-Select**:
   - Items are automatically ranked by your recent usage (weighted toward the last 14–60 days) and display account-type icons or category color dots for instant scanning.
   - If you have **6 or more** accounts or categories, your **Top 5** appear in a sleek quick row paired with an **`All (N)`** button that expands a compact 3-column grid and search filter.
   - **Pinning Favorites**: Tap **`Pin`** in the selector header (or right-click a chip on desktop) to pin your go-to accounts or categories to the front of the list across devices.
4. Optional: Type a **Sub-category / Note** (always visible directly in the form). As you type, the on-device category predictor suggests likely categories cleanly without interrupting typing.
5. Optional: Tap **More** to adjust the transaction **Date** (via the floating calendar sheet), mark the expense as **Claimable**, or toggle **Skip Velocity**.
6. Tap **Save Expense** / **Save Income**. The entry is saved durably to your device first, closes the form instantaneously, updates your balances immediately, and syncs to Supabase in the background (or stays safely queued if you are offline).

### B. Account Transfers (Quick-Swap)

When moving money between your own accounts (e.g. withdrawing ATM cash from your bank):
1. Tap the **`+`** button and select the **Transfer** tab.
2. Enter the amount: `RM 200.00`.
3. Tap the **`From`** or **`To`** selector card to pick source and destination accounts from the smart-ranked picker, or tap the center **`⇄`** button to swap them in one tap.
4. Optional: Add a note or adjust the date under **More**, then tap **Save Transfer**.
5. **Result**: *Maybank Current* balance decreases by RM 200.00, and *Cash Wallet* increases by RM 200.00. Because this is an internal transfer, your total Available Cash and Net Financial Position remain unchanged, and the transfer is **not** counted as an expense in monthly analytics.

### C. The "Include Savings" Toggle in Action

Consider an individual with:
- Maybank Current (`bank`): RM 5,000.00
- Cash (`cash`): RM 200.00
- Emergency Fund (`savings`): RM 20,000.00
- Maybank 2 Gold (`credit_card`): -RM 1,200.00 (debt)

**Scenario 1: "Include Savings" is OFF (Default — Recommended for Daily Budgeting)**
- **Available Cash**: `RM 5,000 + RM 200 = RM 5,200.00` (liquid operational spending money).
- **Savings**: `RM 20,000.00`.
- **Net Total**: `RM 5,200 - RM 1,200 = RM 4,000.00`.
- **Net Financial Position**: `(RM 5,200 + RM 20,000) - RM 1,200 = RM 24,000.00` (true total net worth).

**Scenario 2: "Include Savings" is ON (In Profile → Preferences)**
- **Available Cash**: `RM 5,000 + RM 200 + RM 20,000 = RM 25,200.00`.
- **Net Total**: `RM 25,200 - RM 1,200 = RM 24,000.00`.
- **Net Financial Position**: `RM 24,000.00`.

---

## 4. Credit Card Lifecycle: Purchases, Statements & Repayments

Credit cards in Expense Tracker Pro are treated as revolving liabilities. Swiping a card increases debt, while repaying it transfers cash to clear the liability.

### A. Credit Cards Hub Overview (`/hub/credit-cards`)

The redesigned v4.0.0 Credit Cards Hub focuses on clarity and zero clutter:
- **Simplified Hero Card**: Displays card issuer, last 4 digits, statement closing day, 3 single-line metric tiles (**Outstanding**, **Available**, **Limit**), and an **inline slim Credit Utilization bar** (green ≤30%, amber 30–70%, rose >70%).
- **Primary Action Row**: Two side-by-side buttons — **Pay Card** and **Record Statement**.
- **`⚙️` Card Settings Sheet**: Tap the top-right gear icon to configure secondary settings without crowding the main view:
  - **Payment Reminder Window**: Choose how many days before the due date reminders trigger.
  - **Card APR Tier**: Select your bank's interest tier (15%, 17%, or 18% p.a.).
  - **Cashback Rules & Caps**: Jump directly to your card's category rebate rules, monthly cap, and minimum spend floor.
  - **Reconcile Bank Charge / Fee**: Log an actual finance charge or bank fee directly to the card ledger.
- **Compact Statement Cycle & Cashback Strips**: Glanceable strips show your latest statement progress bar (with **Settle Statement**) and your **Pending** / **YTD** cashback totals (with **Rules** and **Credit** buttons).
- **Unified Activity Card (`Charges | Repayments`)**: Switch cleanly between recent charges since your last statement close and recorded repayments in one expandable card.

### B. Credit Card Purchases

When you buy groceries with your credit card:
1. Tap **`+`**, select **Expense**, amount `RM 150.00`.
2. Select Account: *CIMB Cash Rebate* (`credit_card`).
3. Category: *Groceries*.
4. **Immediate Impact**:
   - The card's outstanding debt increases by RM 150.00.
   - The inline credit utilization bar updates in real time.
   - Your liquid bank accounts remain untouched (cash is preserved).
   - Your Net Financial Position immediately drops by RM 150.00, reflecting the newly incurred debt obligation.

### C. Statement Generation & Cycles

Every month, banks issue a statement summarizing transactions between the previous statement date and the current closing date.
1. Open **Hub → Credit Cards → [Select Your Card]** and tap **Record Statement** (or toggle **Record Statement** directly inside the `Pay Credit Card` modal).
2. Specify:
   - **Statement Date**: e.g. `2026-10-15` (closing date).
   - **Payment Due Date**: e.g. `2026-11-04` (usually 20 days after closing).
   - **Statement Balance**: e.g. `RM 1,500.00`.
   - **Minimum Due**: Defaults to 5% (`RM 75.00`) or minimum floor (`RM 50.00`).
3. **Statement Remaining**: Billed statements track allocations via a progress bar. If you haven't paid yet, Statement Remaining is `RM 1,500.00`.

### D. Streamlined `Pay Credit Card` Modal & Smart Presets

When it is time to pay your bill, tap **Pay Card** (or **Settle Statement** on the statement strip). The **Pay Credit Card** modal uses **smart preset visibility** so you only see options relevant to your card's current state:

- **When an unpaid statement is open**, all 4 presets appear:
  ```
  ┌────────────────────────────────────────────────────────┐
  │  (•) Remaining Statement     RM 1,500.00               │
  │  ( ) Minimum Due             RM 75.00                  │
  │  ( ) Full Outstanding        RM 1,850.00               │
  │  ( ) Custom Amount           Any amount                │
  └────────────────────────────────────────────────────────┘
  ```
- **When no statement is recorded (or the latest statement is already settled)**, **Remaining Statement** and **Minimum Due** are hidden automatically, leaving a clean 2-option grid (**Full Outstanding** and **Custom Amount**) plus an inline **Record Statement** toggle in the compact **Outstanding** bar.

#### How Each Preset Works
- **Remaining Statement (`RM 1,500.00`)**: Clears 100% of the unpaid billed statement balance to retain your **100% interest-free grace period**, leaving post-closing unbilled purchases (`RM 350.00`) for next month's statement.
- **Minimum Due (`RM 75.00`)**: Pays only the bank's statutory minimum (5% or RM 50 floor). Keeps the account in good standing, but forfeits the interest-free grace period on the remaining balance.
- **Full Outstanding (`RM 1,850.00`)**: Zeroes out the entire card debt, clearing both billed statement balances and recent unbilled swipes to restore 100% of your credit limit.
- **Custom Amount**: Applies any partial amount via FIFO against the oldest open statement. (When launched from **Shared Pools → Settle `<Card>`**, the source holding account, card, amount, and note are pre-filled automatically.)

### E. Concurrency Locking & Atomic Repayments

When you submit a repayment:
1. You select a matching-currency source payment account (e.g. *Maybank Current*).
2. The client submits a unique `operationId` UUID.
3. The database executes the atomic PostgreSQL RPC `record_credit_card_repayment`:
   - **Row-Level Locking**: Locks both the source account and card account rows `FOR UPDATE` to serialize concurrent requests.
   - **Debt & Currency Validation**: Verifies source currency matches card currency and that the payment amount does not exceed live outstanding debt.
   - **Ledger Transfer**: Deducts RM 1,500.00 from *Maybank Current* and credits RM 1,500.00 to *CIMB Cash Rebate*.
   - **Statement Allocation**: Deducts from the statement remaining balance in `credit_card_payment_allocations` and marks the statement as `is_settled = TRUE`.
4. If a network timeout occurs during submission, tapping **Retry** reuses the identical `operationId`. The server detects the existing record and returns success without double-deducting your cash.

---

## 5. Cashback & Rewards Engine

Expense Tracker Pro includes a configurable rebate calculator tailored to credit card reward programs.

### Configuring Cashback Rules

Tap **Rules** on the Cashback summary strip in **Hub → Credit Cards** (or open **`⚙️` Card Settings → Cashback Rules & Caps**):
- Add category rebate percentages (e.g. `5.0%` for *Groceries*, `3.0%` for *Petrol*, `0.5%` for *General*).
- Set a **Monthly Rebate Cap** (e.g. `RM 50.00`).
- Set a **Minimum Spend Floor** (e.g. requires `RM 1,000.00` total card spend during the month before cashback activates).

### Estimated vs. Confirmed Cashback

- **Estimated Cashback**: Displayed as **Pending** on the card's Cashback strip and previewed while logging card expenses. This is an analytical estimation and does not alter account balances.
- **Recording Confirmed Cashback**:
  When your bank issues your cashback credit on your monthly statement or deposits it into your account:
  1. Tap **Credit** on the Cashback strip to open the Cashback modal on the **Record Confirmed Cashback** tab.
  2. Select the distribution method:
     - **Card Statement Credit**: Deducts directly from your card's outstanding debt.
     - **Bank Deposit**: Credits the cash to a designated bank account.
  3. Enter the confirmed amount (e.g. `RM 42.50`) and date.
  4. The system executes the atomic RPC `post_credit_card_cashback`, ensuring the cashback is recorded with a distinct `cashback` transaction type so it is **never** miscounted as salary income or consumption expense in your analytics.

---

## 6. Interest & Finance Charge Estimation

Expense Tracker Pro models standard retail banking annual percentage rate (APR) tiers configurable under **`⚙️` Card Settings → Card APR Tier**:
- **Tier 1 (15.0% p.a.)**: Cardholders with consistent prompt repayments over 10–12 consecutive months.
- **Tier 2 (17.0% p.a.)**: Cardholders with prompt repayments in 8–9 months out of 12.
- **Tier 3 (18.0% p.a.)**: Cardholders with irregular payment history.

### Conditional Overdue Interest Alert

To prevent false alarms during everyday card usage:
- **Zero Noise During Normal Usage**: Unbilled purchases on an open cycle and unpaid statements that have **not** passed their due date remain inside the interest-free grace period — no revolving-debt alert is shown.
- **Overdue Statement Alert Only**: An amber **Overdue Statement Accruing Interest** banner appears **only** when an issued statement's due date has passed (`due_date < today`) with an unpaid remaining balance (`statementRemaining > 0`).
- **Daily Interest & Late Fee Estimate**: Displays estimated daily interest ($\text{Remaining Balance} \times \frac{\text{APR}}{365}$) and estimated late fee (1% of unpaid balance, min RM 10 / max RM 100 when minimum due is unpaid), along with a 1-tap **Reconcile Charge** button to record actual bank-posted interest or fees. You can also log fees anytime via **`⚙️` Card Settings → Reconcile Bank Charge / Fee**.

---

## 7. Recurring Bills & Forward Commitments

In **Hub → Financial Planning (`/goals`)**, you can schedule forward-looking commitments:
- **Subscriptions**: Fixed recurring costs (e.g. Netflix RM 45/mo, Spotify RM 16.90/mo, iCloud RM 11.90/mo).
- **Utility Bills**: Variable recurring bills (e.g. Electricity, Water, Internet).
- **7-Day Upcoming Alert**: The Home dashboard scans your scheduled subscriptions and utilities and displays an **Upcoming Bills** alert if any bill is due within the next 7 days.
- **Recording Scheduled Bills**: Scheduled bills are forward commitments, not transactions. When you pay a bill, tap **Mark as Paid** to generate a real expense transaction deducting from your specified account.

---

## 8. Prepaid Shared Subscription Pools (`/hub/shared-pools`)

Hosting a shared subscription (e.g., *Spotify Family* at `RM 27.90/month × 12 = RM 334.80/year` split across 4 people) breaks naive expense trackers: friends' upfront transfers look like "Income", your own pre-set-aside cash risks double-counting, and monthly card bills inflate your personal expenses. **Shared Pools** solves all three with strict reserve accounting and atomic RPCs.

### A. Creating a Pool

1. Open **Hub → Shared Pools** and tap **New Pool**.
2. Fill in the pool configuration:
   - **Pool Name & Expense Category**: e.g. *Spotify Family* under *Subs*.
   - **Holding Account (Reserve)**: The liquid bank or e-wallet account where collected funds sit (e.g. *GXBank*).
   - **Billing Account (Auto-Debit)**: The credit card or bank account that the merchant actually charges each month (e.g. *UOB EVOL*).
   - **Cycle Cost, Total Cycles, Total Members, My Slots, Billing Day**: e.g. `RM 27.90`, `12` cycles, `4` members, `1` slot for you, billing on day `1`.
   - **Member Names**: Add each friend's name so individual payment progress is tracked clearly.

### B. Funding Modes: Full Annual Pre-Fund vs. Friends-Only

When creating a pool, choose how your own share is handled:
- **Full Pre-Fund (Friends + Me)** *(Recommended when setting aside the full year upfront)*:
  - Tracks **Friends' Reserve** (cash friends sent you) **and** **My Prefund** (your own upfront cash moved into the Holding Account).
  - Total reserved cash in your Holding Account equals the full remaining annual cost (`Friends' Reserve + My Prefund`), so settling the credit card every month simply pulls the full `RM 27.90` from the Holding Account without dipping into your spending cash.
- **Friends Reserve Only**:
  - Tracks only **Friends' Reserve**. You do not pre-fund your own annual share; instead, you pay your monthly share out of regular cash flow when settling each bill while friends' shares draw down from their reserve.

### C. Logging Friend Deposits (`Mark Paid` / `Record Top-Up`)

When a friend transfers their annual share (e.g. `RM 83.70`) into your Holding Account:
1. Tap **Mark Paid** next to that friend's slot (or **Record Top-Up** if they pay in installments or after a price hike).
2. Confirm the amount and payment date.
3. **Accounting Result**:
   - Records an atomic `pool_deposit` into your Holding Account, increasing its real bank balance and growing **Friends' Reserve**.
   - **Zero Income Inflation**: `pool_deposit` is excluded from personal Income and Net Worth (`isPersonalIncome` returns `false`) because that money is an unearned reserve held on behalf of your friends.

### D. Funding Your Own Share (`Fund My Share`)

In **Full Pre-Fund** mode, when you transfer your own annual share (`RM 83.70`) from your salary/checking account into the Holding Account:
1. Tap **Fund My Share** on the pool card.
2. Select the source account (e.g. *Maybank Current*) and confirm the amount and date.
3. **Accounting Result**:
   - Records an internal transfer (`pool_prefund`) into the Holding Account and earmarks the amount as **My Prefund**.
   - **Zero Double-Counting**: Because this is a transfer rather than an expense, your personal spending is **not** charged upfront — your personal expense is recognized smoothly month-by-month as each billing cycle runs.

### E. Monthly 1-Click Billing (`Log Cycle`) & Card Settlement (`Settle <Card>`)

Each month when the subscription renews:
1. Tap **Log Cycle X/Y** on the pool card and confirm the billing date (backdated dates are supported).
2. The atomic `log_shared_pool_cycle` RPC posts exact integer-cent splits onto your **Billing Account**:
   - **`pool_personal_share`** (e.g. `RM 6.97` or `RM 6.98` alternating across cycles): Counted in your personal Expenses, Analytics, Spending Velocity, Heatmaps, and Monthly Receipts.
   - **`pool_drawdown`** (e.g. `RM 20.93` or `RM 20.92`): Excluded from all personal expense analytics (`isPersonalExpense` returns `false`), while still adding to the Billing Account's real balance/debt so your credit card total matches the bank statement to the exact cent.
   - **Final-Cycle Auto-Settlement**: On the final cycle, any 1–5 sen rounding dust is automatically reconciled so both **Friends' Reserve** and **My Prefund** settle cleanly to `0.00`.
3. **1-Click Settlement**: Immediately after logging a cycle, tap **Settle `<Billing Account>`**:
   - If the billing account is a **credit card**, this opens the **Pay Credit Card** modal pre-filled with your Holding Account as the source, the billing card as the destination, and the exact cycle cost.
   - If the billing account is a **bank/e-wallet**, this prompts a 1-tap internal transfer from Holding Account → Billing Account.

### F. Editing Pool Settings & Recurring Billing Day (`Edit Pool Settings`)

Tap the pencil icon on any non-completed pool card to update its settings anytime:
1. Edit **Pool Name**, **Expense Category**, **Billing Day (1–31)** (with a live **Next scheduled bill** date preview), or **Cycle Cost** (for mid-year price hikes, e.g., Spotify raising from `RM 27.90` to `RM 31.90`).
2. If you change the **Cycle Cost**, keep **Recalculate member expected totals** checked so remaining cycles automatically update each friend's expected total and highlight any top-up due via **Record Top-Up**, while leaving already-completed cycles untouched.

### G. Undoing a Cycle (`Undo Last Cycle`)

If you logged a cycle by mistake or on the wrong date:
1. Expand the pool's cycle history and tap **Undo Last Cycle**.
2. The atomic `undo_last_shared_pool_cycle` RPC restores the exact `Friends' Reserve` and `My Prefund` cents deducted by that cycle and removes the cycle's ledger transactions.
3. **Safety Guard**: If a credit card repayment or settled statement already depends on that cycle's card debt, the RPC safely blocks the undo to preserve ledger integrity.

### H. Reading `Reserved` vs. `Free` Cash & Ledger Locks

- **Account Card Breakdown**: On **Home** wallet cards and **Profile → Manage Accounts**, any Holding Account with active pool funds displays:
  - **`Reserved`**: Total earmarked pool funds (`Friends' Reserve + My Prefund`) that should not be spent on daily purchases.
  - **`Free`**: True spendable balance (`Account Balance - Reserved`).
- **Ledger Lock Protection**: Transactions linked to a Shared Pool (`pool_id`) are locked against out-of-band amount, account, type, or delete modifications in **History** and **TransactionModal** — you can still edit notes or categories, while financial reversals must go through **Hub → Shared Pools**.
- **Safe Account Deletion**: Accounts linked to active pools or holding residual pool reserves cannot be deleted until the pool is completed/cleared.

### I. Deleting a Shared Pool

Tap the trash icon on any Shared Pool card (`collecting`, `active`, or `completed`) to remove it:
- **Empty Pools** (zero deposits and zero logged cycles): Confirms and deletes the pool immediately.
- **Pools with Recorded Deposits or Cycles**: Choose between two safe modes:
  - **Delete & Reverse All Entries** *(Best for mistakes or cancelled pools)*: Soft-deletes all pool deposits, prefunds, and cycle charges and restores your account balances (automatically guarded if a credit card statement or repayment already depends on those charges).
  - **Delete Pool & Keep Transactions** *(Best for completed or past pools)*: Deletes the pool and frees any reserved cash while keeping all historical bank/card transactions intact and unlocked in **History**.

### J. Enabling or Disabling Shared Pools (`Profile → Modules`)

Shared Pools is enabled by default so all pools and reserves remain immediately accessible:
- To hide the module, go to **Profile → Modules** and toggle **Shared Pools** off.
- When disabled, Shared Pools is hidden from **Hub**, background Shared Pool queries are skipped to keep syncs lean, and all existing pools, members, cycles, and historical transactions remain safely preserved in your database.
- Opening `/hub/shared-pools` directly while disabled shows a clean notice with a quick shortcut back to **Profile → Modules** to re-enable it anytime.

---

## 9. Spending Velocity & Monthly Analytics

The **Stats (`/analytics`)** page provides objective financial analysis:

### Spending Velocity Meter

The velocity gauge estimates your projected month-end expenditure based on the current burn rate:
$$\text{Projected Spend} = \frac{\text{Month-to-Date Spend}}{\text{Days Elapsed}} \times \text{Days in Month}$$

To keep this projection realistic:
- **Exclusion of Fixed Bills**: Transactions categorized as *Bills, Subscriptions, Utilities, Rent, or Insurance* are automatically excluded from the daily burn rate calculation and added back as a fixed sum at the end. This prevents a large rent payment on Day 1 from triggering false overspending alarms.
- **Manual Velocity Toggle**: On any irregular one-off purchase (e.g. a flight ticket or laptop replacement), you can toggle **"Exclude from Velocity"** in the transaction modal drawer.

### Monthly Recap Receipt

On days 1 through 7 of every month, a dismissible banner appears on Home offering a **Monthly Recap Receipt**:
- Renders a vintage thermal-receipt graphic summarizing total expenses, income, top spending categories, biggest splurge, and savings rate.
- Tap **Share as PNG** to generate a high-resolution 9:16 image ready to share via WhatsApp, Instagram Stories, or save to your device storage.

---

## 10. Offline Operation & Data Synchronization

Expense Tracker Pro was engineered from the ground up for high reliability in low-connectivity environments (such as underground MRT transit or flight travel):

1. **Instant Local-First Startup & Cross-Device Delta Sync**: On launch, foreground resume, or pull-to-refresh, Expense Tracker Pro paints your cached balances, accounts, and transaction history immediately from device IndexedDB storage and runs incremental delta sync (using server `updated_at` watermarks with a 10-second overlap window) alongside card statement/repayment and pool refreshes so entries logged on another device (such as credit card repayments or Shared Pool cycles) appear cleanly.
2. **Durable Mutation Queues**:
   - If the network is unavailable, transactions are enqueued to `offline_tx_queue`.
   - Failed credit card statement creations are safely captured in `offline_statement_queue`.
   - Both queues operate under strict mutex locks (`withQueueLock`) to prevent race conditions during rapid entry.
3. **Batched Automatic Cloud Sync**: As soon as internet connectivity is restored, the application uploads queued transactions in idempotent batches, isolates any malformed record so valid items still sync, and merges confirmed records directly into your local ledger without stalling the UI.
4. **Visual Status Indicators**: A discreet amber badge notifies you when operating offline (confirming changes are saved locally), and a subtle non-blocking `Syncing…` pill appears briefly while background cloud updates are in flight.

---

## 11. Account Archiving vs. Account Deletion

Expense Tracker Pro provides two distinct methods to manage old or unused accounts:

### Archiving an Account (Recommended)

When you finish a vacation and want to hide a foreign currency travel card (e.g. *Wise JPY Wallet*):
1. Go to **Profile → Manage Accounts**.
2. Tap the account card and toggle **Archive Account**.
3. **Result**: The account is hidden from the Home wallet carousel and transaction entry pickers, but **100% of its historical transactions remain preserved** in your analytics, search, and CSV exports. You can unarchive it at any time.

### Safe Account Deletion (Hard Removal)

If you created a test account and wish to delete it permanently:
1. Go to **Profile → Manage Accounts → [Select Account] → Delete Account**.
2. **Dependency Protection**: The application calls the backend RPC `check_account_dependencies`.
   - If the account has existing transactions, credit card statements, or transfer records, deletion is **blocked**. A dialog displays the exact number of linked transactions and advises you to archive the account instead.
   - If the account has zero dependencies, the backend RPC `delete_user_account` safely purges the account record. Unsafe direct table deletion fallbacks are permanently disabled.

---

## 12. Data Export & Backup

To create an external backup or provide records to your accountant:
1. Navigate to **Stats → Export Data** (or **Profile → Export Data**).
2. Configure your export criteria:
   - **Date Range**: *This Month, Last Month, Year-to-Date, All Time, or Custom Date Range*.
   - **Account Filter**: Export all accounts or isolate a specific credit card or bank wallet.
   - **Category Filter**: Filter by specific expense categories.
3. Tap **Generate CSV**.
4. The application generates a standards-compliant UTF-8 BOM CSV file (compatible with Microsoft Excel, Apple Numbers, and Google Sheets) and summons the native system share sheet (WhatsApp, Gmail, Google Drive, or device filesystem).
