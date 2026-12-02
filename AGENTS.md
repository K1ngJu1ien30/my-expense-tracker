<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Expense Tracker Developer & Agent Guidelines

## 1. Build & Verification Commands
- **Typecheck**: `npx tsc --noEmit` (Must always pass with 0 errors).
- **Lint**: `npm run lint` (ESLint 9 flat config; 0 errors / 0 warnings).
- **Next.js Static Build**: `npm run build` (Outputs static export to `out/`). Note: `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` must be set in `.env.local` (or provided as dummy HTTPS URL / key) for prerendering to succeed.
- **Android Web Sync**: `npx cap sync android` or `npx cap copy android`.
- **Android Debug APK**: `cd android && ./gradlew assembleDebug` (Windows: `.\gradlew.bat assembleDebug`). Output: `android/app/build/outputs/apk/debug/app-debug.apk`.

## 2. Read-Only-First Database Safety & Migration Rules
- **Current Release Baseline**: `v4.1.1` (latest migration: `019_shared_pool_edit_and_delete.sql`; consolidated schema: `supabase/schema.sql`).
- **No Automatic DB Mutations**: Never execute production database DDL or DML without explicit user approval.
- **Manual Dashboard Execution**: Supabase production migrations are executed manually by the user via Supabase Dashboard SQL Editor, not via Supabase CLI. Do not run destructive CLI migration resets.
- **Security Definer Functions**: Always revoke `PUBLIC` and `anon` execute privileges on sensitive RPCs (`REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon;`) and grant only to `authenticated, service_role`. Always specify `SET search_path = public, auth, extensions`, prefer built-in `gen_random_uuid()` over `uuid_generate_v4()` inside function bodies, and end RPC/DDL migrations with `NOTIFY pgrst, 'reload schema';`.
- **Transactions `updated_at` Sync Trigger**: `public.transactions.updated_at` must remain `NOT NULL DEFAULT NOW()` with a `BEFORE INSERT OR UPDATE` trigger (`trg_transactions_set_updated_at` via `public.set_transactions_updated_at()`) so RPC-created and direct ledger writes always populate server-side `updated_at` for cross-device delta sync.
- **Reversibility**: Every migration must be accompanied by a safe rollback script and pre-flight dependency check.
- **Shared Pools Schema (Migration `017`) & Module Toggle**: Manages `shared_pools`, `shared_pool_members`, `shared_pool_cycles`, and `shared_pool_operations` with strict RLS (`auth.uid() = user_id`), composite `ON DELETE RESTRICT` foreign keys to `user_accounts`, non-negative reserve `CHECK` constraints, and additive `transactions.pool_id` / `transactions.pool_entry_type` columns. Module visibility and client/background queries are gated by `isSharedPoolsEnabled` / `toggleSharedPools` (`localStorage` + `user_metadata.shared_pools_enabled`, defaulting to `true`) without ever deleting stored pool rows when toggled off.

## 3. Financial Data Integrity
- **Integer Cents**: All monetary values in storage and state must use integer cents (`Math.round(amount * 100)`) to eliminate floating-point drift.
- **Idempotency**: All payment, cashback, and shared-pool RPC submissions must reuse durable `operationId` (`p_operation_id`) UUIDs on retry to prevent double-deduction, duplicate cycle billing, or duplicate reward posting.
- **Concurrency Locking**: Multi-account transfers, statement allocations, and shared-pool reserve mutations must acquire row-level locks (`FOR UPDATE`) on account, statement, and pool rows inside RPCs.
- **Multi-Currency Safety**: Never mix raw foreign currency nominal values into base currency totals without a verified exchange rate (`isKnown = true`).
- **Shared Pool `pool_id` Ledger Lock Rule**: Any transaction with a non-null `pool_id` is ledger-locked. Never permit out-of-band edits to `amount`, `account`, `account_id`, `to_account`, `to_account_id`, `type`, `status`, `pool_id`, `pool_entry_type`, `credit_card_tx_type`, or `deleted_at`, and never permit direct deletion outside the atomic Shared Pool RPCs (`log_shared_pool_cycle`, `undo_last_shared_pool_cycle`, `update_shared_pool_settings`, `delete_shared_pool` (`empty_only` / `keep_history` / `reverse_all`), `clear_all_user_ledger_data`).
- **Personal Expense / Income Classification**: Always filter transactions with `isPersonalExpense(tx)` and `isPersonalIncome(tx)` from `lib/sharedPools.ts` when computing personal spending, personal income, Analytics, Spending Velocity, Calendar Heatmaps, Food Budget, or Monthly Receipts so `pool_drawdown` and `pool_deposit` never distort personal metrics while preserving full credit card debt and account balances.
- **Local Calendar & UTC+8 Date Anchoring**: Anchor date-only SQL pool timestamps at UTC noon (`12:00 UTC`) and use local calendar helpers (`formatLocalDate`, `dateKeyToUtcMs`, `getLocalDateKeyFromIso`) so Malaysia (`UTC+8`) and negative UTC offsets never suffer midnight ±1 day shifts.

## 4. Android Build Precautions
- **Static Export**: The application compiles to static HTML/JS/CSS (`output: "export"` in `next.config.ts`). Never introduce server-only components or Node runtime dependencies in client pages.
- **Android Origin & Insets**: WebView uses secure `androidScheme: 'https'`. System bars use CSS insets (`env(safe-area-inset-top)` and `env(safe-area-inset-bottom)`). Do not hardcode device status bar heights.
- **Release Inspection**: `webContentsDebuggingEnabled` is disabled for release builds in `capacitor.config.ts`.

## 5. Secret & Credential Handling
- Never commit `.env.local`, Supabase service role keys, user passwords, or keystore files.
- The Google Gemini API key is configured by the user at runtime in **Profile → AI Assistant** and stored locally, not in environment variables.

