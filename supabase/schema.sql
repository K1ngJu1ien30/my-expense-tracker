-- ============================================================================
-- Supabase Consolidated Schema — Expense Tracker Pro v4.1.1
-- Complete, Idempotent Database Schema with Strict RLS Boundaries
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. Accounts & Wallets
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_accounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    currency_code VARCHAR(3) NOT NULL DEFAULT 'RM',
    kind VARCHAR(30) NOT NULL DEFAULT 'bank' CHECK (kind IN ('bank', 'cash', 'e_wallet', 'ewallet', 'savings', 'credit_card', 'investment')),
    opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    opening_balance_date DATE DEFAULT CURRENT_DATE,
    credit_limit NUMERIC(14, 2) DEFAULT NULL,
    statement_day INTEGER DEFAULT NULL CHECK (statement_day IS NULL OR (statement_day BETWEEN 1 AND 31)),
    due_day INTEGER DEFAULT NULL CHECK (due_day IS NULL OR (due_day BETWEEN 1 AND 31)),
    is_archived BOOLEAN NOT NULL DEFAULT false,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT user_accounts_unique_name_per_user UNIQUE (user_id, name),
    CONSTRAINT user_accounts_id_user_id_unique UNIQUE (id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_accounts_user_sort
    ON user_accounts (user_id, sort_order, name)
    WHERE is_archived = false;

CREATE INDEX IF NOT EXISTS idx_user_accounts_user_all
    ON user_accounts (user_id, sort_order);

ALTER TABLE user_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for user_accounts" ON user_accounts;
CREATE POLICY "Strict isolation for user_accounts" ON user_accounts
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 2. Categories
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    icon VARCHAR(50) DEFAULT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT user_categories_unique_name_per_user UNIQUE (user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_user_categories_user_sort
    ON user_categories (user_id, sort_order, name);

ALTER TABLE user_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for user_categories" ON user_categories;
CREATE POLICY "Strict isolation for user_categories" ON user_categories
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 3. Transactions Tracker
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    account_id UUID REFERENCES user_accounts(id) ON DELETE SET NULL,
    to_account_id UUID REFERENCES user_accounts(id) ON DELETE SET NULL,
    amount DECIMAL(12,2) NOT NULL,
    date TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    type VARCHAR(50) NOT NULL, -- 'expense', 'income', 'transfer'
    category VARCHAR(255),
    sub_category VARCHAR(255),
    account VARCHAR(255),
    to_account VARCHAR(255),
    note TEXT,
    status VARCHAR(50) DEFAULT 'cleared' CHECK (status IN ('cleared', 'pending')),
    is_claimable BOOLEAN DEFAULT false,
    claim_status VARCHAR(50) DEFAULT 'none' CHECK (claim_status IN ('none', 'pending', 'cleared')),
    exclude_from_velocity BOOLEAN DEFAULT NULL,
    credit_card_tx_type VARCHAR(30) DEFAULT NULL,
    statement_id UUID DEFAULT NULL,
    pool_id UUID DEFAULT NULL,
    pool_entry_type VARCHAR(30) DEFAULT NULL CHECK (pool_entry_type IS NULL OR pool_entry_type IN ('pool_deposit', 'pool_prefund', 'pool_drawdown', 'pool_personal_share')),
    deleted_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT transactions_id_user_id_unique UNIQUE (id, user_id)
);

ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation mapping for Transactions" ON transactions;
CREATE POLICY "Strict isolation mapping for Transactions" ON transactions
    FOR ALL USING (auth.uid() = user_id);

-- Indexes for lightning fast queries & offline sync
CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions (user_id, date DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_account_id ON transactions (account_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_to_account_id ON transactions (to_account_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_user_pool ON transactions (user_id, pool_id) WHERE pool_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_user_updated_at ON transactions (user_id, updated_at DESC);

CREATE OR REPLACE FUNCTION public.set_transactions_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_set_updated_at ON public.transactions;
CREATE TRIGGER trg_transactions_set_updated_at
    BEFORE INSERT OR UPDATE ON public.transactions
    FOR EACH ROW
    EXECUTE FUNCTION public.set_transactions_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Credit Card Details & Extended Metadata
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS credit_card_details (
    account_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    issuer VARCHAR(100) DEFAULT NULL,
    card_last_four VARCHAR(4) DEFAULT NULL,
    statement_day INTEGER NOT NULL DEFAULT 15 CHECK (statement_day BETWEEN 1 AND 31),
    grace_period_days INTEGER NOT NULL DEFAULT 20 CHECK (grace_period_days BETWEEN 1 AND 60),
    due_day INTEGER DEFAULT NULL CHECK (due_day IS NULL OR (due_day BETWEEN 1 AND 31)),
    apr NUMERIC(5, 2) DEFAULT 15.00 CHECK (apr IS NULL OR (apr >= 0.00 AND apr <= 100.00)),
    card_color VARCHAR(50) DEFAULT NULL,
    reminder_days_before INTEGER NOT NULL DEFAULT 3 CHECK (reminder_days_before BETWEEN 0 AND 30),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pk_credit_card_details PRIMARY KEY (account_id),
    CONSTRAINT fk_credit_card_details_account FOREIGN KEY (account_id, user_id)
        REFERENCES user_accounts (id, user_id) ON DELETE CASCADE
);

ALTER TABLE credit_card_details ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for credit_card_details" ON credit_card_details;
CREATE POLICY "Strict isolation for credit_card_details" ON credit_card_details
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 5. Credit Card Statements
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS credit_card_statements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    account_id UUID NOT NULL,
    statement_date DATE NOT NULL,
    due_date DATE NOT NULL,
    opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    closing_balance NUMERIC(14, 2) NOT NULL,
    minimum_payment NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    is_settled BOOLEAN NOT NULL DEFAULT false,
    settled_at TIMESTAMPTZ DEFAULT NULL,
    note TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_credit_card_statements_account FOREIGN KEY (account_id, user_id)
        REFERENCES user_accounts (id, user_id) ON DELETE CASCADE,
    CONSTRAINT uq_credit_card_statements_account_date UNIQUE (account_id, statement_date),
    CONSTRAINT uq_credit_card_statements_id_user UNIQUE (id, user_id),
    CONSTRAINT chk_statement_dates CHECK (due_date >= statement_date)
);

ALTER TABLE credit_card_statements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for credit_card_statements" ON credit_card_statements;
CREATE POLICY "Strict isolation for credit_card_statements" ON credit_card_statements
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 6. Credit Card Payments Ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS credit_card_payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    account_id UUID NOT NULL,
    source_account_id UUID NOT NULL,
    statement_id UUID DEFAULT NULL,
    transaction_id UUID DEFAULT NULL,
    payment_date DATE NOT NULL,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    payment_type VARCHAR(30) NOT NULL DEFAULT 'custom'
        CHECK (payment_type IN ('full_statement', 'minimum_due', 'custom', 'full_outstanding')),
    note TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_credit_card_payments_id_user UNIQUE (id, user_id),
    CONSTRAINT fk_cc_payments_account FOREIGN KEY (account_id, user_id)
        REFERENCES user_accounts (id, user_id) ON DELETE CASCADE,
    CONSTRAINT fk_cc_payments_source FOREIGN KEY (source_account_id, user_id)
        REFERENCES user_accounts (id, user_id) ON DELETE RESTRICT,
    CONSTRAINT fk_cc_payments_statement FOREIGN KEY (statement_id, user_id)
        REFERENCES credit_card_statements (id, user_id) ON DELETE SET NULL,
    CONSTRAINT fk_cc_payments_transaction FOREIGN KEY (transaction_id, user_id)
        REFERENCES transactions (id, user_id) ON DELETE SET NULL
);

ALTER TABLE credit_card_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for credit_card_payments" ON credit_card_payments;
CREATE POLICY "Strict isolation for credit_card_payments" ON credit_card_payments
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 6b. Credit Card Payment Allocations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS credit_card_payment_allocations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    payment_id UUID NOT NULL,
    statement_id UUID NOT NULL,
    allocated_amount NUMERIC(14, 2) NOT NULL CHECK (allocated_amount > 0.00),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_cc_allocations_payment FOREIGN KEY (payment_id, user_id)
        REFERENCES credit_card_payments (id, user_id) ON DELETE CASCADE,
    CONSTRAINT fk_cc_allocations_statement FOREIGN KEY (statement_id, user_id)
        REFERENCES credit_card_statements (id, user_id) ON DELETE CASCADE,
    CONSTRAINT uq_cc_allocation_payment_statement UNIQUE (payment_id, statement_id)
);

ALTER TABLE credit_card_payment_allocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for credit_card_payment_allocations" ON credit_card_payment_allocations;
CREATE POLICY "Strict isolation for credit_card_payment_allocations" ON credit_card_payment_allocations
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 7. Credit Card Cashback & Rewards
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS credit_card_reward_configs (
    account_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    rules JSONB NOT NULL DEFAULT '[]'::jsonb,
    monthly_cap NUMERIC(10, 2) DEFAULT NULL CHECK (monthly_cap IS NULL OR monthly_cap >= 0),
    min_spend_threshold NUMERIC(10, 2) DEFAULT NULL CHECK (min_spend_threshold IS NULL OR min_spend_threshold >= 0),
    notes TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pk_cc_reward_configs PRIMARY KEY (account_id),
    CONSTRAINT fk_cc_reward_configs_account FOREIGN KEY (account_id, user_id)
        REFERENCES user_accounts (id, user_id) ON DELETE CASCADE,
    CONSTRAINT uq_cc_reward_configs_user_account UNIQUE (account_id, user_id)
);

ALTER TABLE credit_card_reward_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for credit_card_reward_configs" ON credit_card_reward_configs;
CREATE POLICY "Strict isolation for credit_card_reward_configs" ON credit_card_reward_configs
    FOR ALL USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS credit_card_cashback_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    account_id UUID NOT NULL,
    destination_account_id UUID NOT NULL,
    destination_type VARCHAR(30) NOT NULL 
        CHECK (destination_type IN ('card_statement_credit', 'bank_deposit')),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    transaction_id UUID DEFAULT NULL,
    reward_date DATE NOT NULL,
    note TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_cc_cashback_account FOREIGN KEY (account_id, user_id)
        REFERENCES user_accounts (id, user_id) ON DELETE CASCADE,
    CONSTRAINT fk_cc_cashback_destination FOREIGN KEY (destination_account_id, user_id)
        REFERENCES user_accounts (id, user_id) ON DELETE RESTRICT,
    CONSTRAINT fk_cc_cashback_transaction FOREIGN KEY (transaction_id, user_id)
        REFERENCES transactions (id, user_id) ON DELETE SET NULL
);

ALTER TABLE credit_card_cashback_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for credit_card_cashback_records" ON credit_card_cashback_records;
CREATE POLICY "Strict isolation for credit_card_cashback_records" ON credit_card_cashback_records
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 8. Goals Tracking Loop
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS goals (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    current_amount DECIMAL(12,2) DEFAULT 0,
    target_amount DECIMAL(12,2) NOT NULL,
    is_pinned BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE goals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation mapping for Goals" ON goals;
CREATE POLICY "Strict isolation mapping for Goals" ON goals
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 9. Advanced Subscription & Utilities Matrices
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    billing_day INTEGER,
    source_account VARCHAR(255),
    source_account_id UUID REFERENCES user_accounts(id) ON DELETE RESTRICT,
    auto_deduct BOOLEAN DEFAULT true,
    last_paid_month VARCHAR(20),
    type VARCHAR(50) NOT NULL, -- 'subscription' | 'fixed_bill' | 'utility'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation mapping for Subscriptions" ON subscriptions;
CREATE POLICY "Strict isolation mapping for Subscriptions" ON subscriptions
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 10. Salary Planner
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS salary_planner (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    category VARCHAR(255),
    item_name VARCHAR(255) NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE salary_planner ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation mapping for Salary Planner" ON salary_planner;
CREATE POLICY "Strict isolation mapping for Salary Planner" ON salary_planner
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 11. Asset Vault & Maintenance
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS asset_vault (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    category VARCHAR(255),
    emoji_icon TEXT DEFAULT '📦',
    purchase_date DATE,
    purchase_price DECIMAL(12,2) DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE asset_vault ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation mapping for Asset Vault" ON asset_vault;
CREATE POLICY "Strict isolation mapping for Asset Vault" ON asset_vault
    FOR ALL USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS asset_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    asset_id UUID REFERENCES asset_vault(id) ON DELETE CASCADE,
    log_date DATE DEFAULT CURRENT_DATE,
    description TEXT NOT NULL,
    cost DECIMAL(12,2) DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE asset_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation mapping for Asset Logs" ON asset_logs;
CREATE POLICY "Strict isolation mapping for Asset Logs" ON asset_logs
    FOR ALL USING (
        EXISTS (SELECT 1 FROM asset_vault WHERE asset_vault.id = asset_logs.asset_id AND asset_vault.user_id = auth.uid())
    );

-- ----------------------------------------------------------------------------
-- 12. Trade Items (Flipping/Trading Module)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trade_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    item_name VARCHAR(255) NOT NULL,
    buy_price DECIMAL(12,2) NOT NULL,
    sell_price DECIMAL(12,2),
    status TEXT NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'sold')),
    date_acquired TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    date_sold TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE trade_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation mapping for Trade Items" ON trade_items;
CREATE POLICY "Strict isolation mapping for Trade Items" ON trade_items
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 13. Radar Sources
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS radar_sources (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    source_type TEXT NOT NULL CHECK (source_type IN ('rss', 'tmdb_cinema', 'tmdb_streaming')),
    name VARCHAR(255) NOT NULL,
    url TEXT,
    keywords TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE radar_sources ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation mapping for Radar Sources" ON radar_sources;
CREATE POLICY "Strict isolation mapping for Radar Sources" ON radar_sources
    FOR ALL USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 13b. Prepaid Shared Subscription Pools (Migration 017)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS shared_pools (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    category VARCHAR(255) NOT NULL DEFAULT 'Subs',
    holding_account_id UUID NOT NULL,
    billing_account_id UUID NOT NULL,
    funding_mode VARCHAR(30) NOT NULL DEFAULT 'full_prefund'
        CHECK (funding_mode IN ('full_prefund', 'friends_only')),
    total_cycle_cost NUMERIC(14, 2) NOT NULL CHECK (total_cycle_cost > 0),
    total_members INTEGER NOT NULL CHECK (total_members >= 2),
    user_slots INTEGER NOT NULL DEFAULT 1 CHECK (user_slots >= 1 AND user_slots < total_members),
    cycles_total INTEGER NOT NULL DEFAULT 12 CHECK (cycles_total >= 1),
    cycles_completed INTEGER NOT NULL DEFAULT 0 CHECK (cycles_completed >= 0 AND cycles_completed <= cycles_total),
    billing_day INTEGER NOT NULL DEFAULT 1 CHECK (billing_day BETWEEN 1 AND 31),
    friends_reserve_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (friends_reserve_balance >= 0),
    user_prefund_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (user_prefund_balance >= 0),
    status VARCHAR(30) NOT NULL DEFAULT 'collecting'
        CHECK (status IN ('collecting', 'active', 'completed')),
    last_billed_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_shared_pools_id_user UNIQUE (id, user_id),
    CONSTRAINT fk_shared_pools_holding_account FOREIGN KEY (holding_account_id, user_id)
        REFERENCES user_accounts (id, user_id) ON DELETE RESTRICT,
    CONSTRAINT fk_shared_pools_billing_account FOREIGN KEY (billing_account_id, user_id)
        REFERENCES user_accounts (id, user_id) ON DELETE RESTRICT
);

ALTER TABLE shared_pools ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for shared_pools" ON shared_pools;
CREATE POLICY "Strict isolation for shared_pools" ON shared_pools
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_shared_pools_user_status
    ON shared_pools (user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shared_pools_user_holding
    ON shared_pools (user_id, holding_account_id);

CREATE INDEX IF NOT EXISTS idx_shared_pools_user_billing
    ON shared_pools (user_id, billing_account_id);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_transactions_shared_pool') THEN
        ALTER TABLE transactions
            ADD CONSTRAINT fk_transactions_shared_pool
            FOREIGN KEY (pool_id, user_id)
            REFERENCES shared_pools (id, user_id)
            ON DELETE RESTRICT;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS shared_pool_members (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pool_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    member_name VARCHAR(255) NOT NULL,
    slots INTEGER NOT NULL DEFAULT 1 CHECK (slots >= 1),
    expected_amount NUMERIC(14, 2) NOT NULL CHECK (expected_amount >= 0),
    paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (paid_amount >= 0),
    is_self BOOLEAN NOT NULL DEFAULT FALSE,
    paid_at TIMESTAMPTZ DEFAULT NULL,
    transaction_id UUID DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_shared_pool_members_pool FOREIGN KEY (pool_id, user_id)
        REFERENCES shared_pools (id, user_id) ON DELETE CASCADE,
    CONSTRAINT fk_shared_pool_members_tx FOREIGN KEY (transaction_id, user_id)
        REFERENCES transactions (id, user_id) ON DELETE RESTRICT
);

ALTER TABLE shared_pool_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for shared_pool_members" ON shared_pool_members;
CREATE POLICY "Strict isolation for shared_pool_members" ON shared_pool_members
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_shared_pool_members_user_pool
    ON shared_pool_members (user_id, pool_id);

CREATE TABLE IF NOT EXISTS shared_pool_cycles (
    id UUID PRIMARY KEY,
    pool_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    cycle_number INTEGER NOT NULL CHECK (cycle_number >= 1),
    billing_date DATE NOT NULL,
    cycle_cost NUMERIC(14, 2) NOT NULL CHECK (cycle_cost > 0),
    user_share NUMERIC(14, 2) NOT NULL CHECK (user_share >= 0),
    friends_share NUMERIC(14, 2) NOT NULL CHECK (friends_share >= 0),
    friends_reserve_deducted NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (friends_reserve_deducted >= 0),
    user_prefund_deducted NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (user_prefund_deducted >= 0),
    personal_tx_id UUID DEFAULT NULL,
    drawdown_tx_id UUID DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_shared_pool_cycles_pool_num UNIQUE (pool_id, cycle_number),
    CONSTRAINT fk_shared_pool_cycles_pool FOREIGN KEY (pool_id, user_id)
        REFERENCES shared_pools (id, user_id) ON DELETE CASCADE,
    CONSTRAINT fk_shared_pool_cycles_personal_tx FOREIGN KEY (personal_tx_id, user_id)
        REFERENCES transactions (id, user_id) ON DELETE RESTRICT,
    CONSTRAINT fk_shared_pool_cycles_drawdown_tx FOREIGN KEY (drawdown_tx_id, user_id)
        REFERENCES transactions (id, user_id) ON DELETE RESTRICT
);

ALTER TABLE shared_pool_cycles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for shared_pool_cycles" ON shared_pool_cycles;
CREATE POLICY "Strict isolation for shared_pool_cycles" ON shared_pool_cycles
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_shared_pool_cycles_user_pool
    ON shared_pool_cycles (user_id, pool_id, cycle_number DESC);

CREATE TABLE IF NOT EXISTS shared_pool_operations (
    operation_id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    pool_id UUID NOT NULL,
    op_type VARCHAR(30) NOT NULL
        CHECK (op_type IN ('member_payment', 'self_prefund', 'log_cycle')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_shared_pool_operations_pool FOREIGN KEY (pool_id, user_id)
        REFERENCES shared_pools (id, user_id) ON DELETE CASCADE
);

ALTER TABLE shared_pool_operations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for shared_pool_operations" ON shared_pool_operations;
CREATE POLICY "Strict isolation for shared_pool_operations" ON shared_pool_operations
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_shared_pool_operations_user_pool
    ON shared_pool_operations (user_id, pool_id, created_at DESC);

-- ============================================================================
-- 14. TRANSACTIONAL POSTING & INTEGRITY RPCs
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 14a. check_account_dependencies
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION check_account_dependencies(
    p_account_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_acc_name VARCHAR;
    v_tx_count INTEGER := 0;
    v_stmt_count INTEGER := 0;
    v_pay_count INTEGER := 0;
    v_sub_count INTEGER := 0;
    v_cb_count INTEGER := 0;
    v_pool_count INTEGER := 0;
    v_active_pool_reserve NUMERIC(14, 2) := 0.00;
    v_has_dependencies BOOLEAN := FALSE;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    SELECT name INTO v_acc_name
    FROM user_accounts
    WHERE id = p_account_id AND user_id = v_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: Account does not exist or is not owned by user'
            USING ERRCODE = '22023';
    END IF;

    SELECT COUNT(*) INTO v_tx_count
    FROM transactions
    WHERE user_id = v_user_id
      AND (account_id = p_account_id OR to_account_id = p_account_id OR account = v_acc_name OR to_account = v_acc_name);

    SELECT COUNT(*) INTO v_stmt_count
    FROM credit_card_statements
    WHERE user_id = v_user_id AND account_id = p_account_id;

    SELECT COUNT(*) INTO v_pay_count
    FROM credit_card_payments
    WHERE user_id = v_user_id AND (account_id = p_account_id OR source_account_id = p_account_id);

    SELECT COUNT(*) INTO v_sub_count
    FROM subscriptions
    WHERE user_id = v_user_id AND (source_account_id = p_account_id OR source_account = v_acc_name);

    SELECT COUNT(*) INTO v_cb_count
    FROM credit_card_cashback_records
    WHERE user_id = v_user_id AND (account_id = p_account_id OR destination_account_id = p_account_id);

    SELECT COUNT(*) INTO v_pool_count
    FROM shared_pools
    WHERE user_id = v_user_id AND (holding_account_id = p_account_id OR billing_account_id = p_account_id);

    SELECT COALESCE(SUM(friends_reserve_balance + user_prefund_balance), 0.00) INTO v_active_pool_reserve
    FROM shared_pools
    WHERE user_id = v_user_id
      AND holding_account_id = p_account_id
      AND (status <> 'completed' OR (friends_reserve_balance + user_prefund_balance) > 0);

    v_has_dependencies := (v_tx_count > 0 OR v_stmt_count > 0 OR v_pay_count > 0 OR v_sub_count > 0 OR v_cb_count > 0 OR v_pool_count > 0 OR v_active_pool_reserve > 0.00);

    RETURN jsonb_build_object(
        'can_delete', NOT v_has_dependencies,
        'has_dependencies', v_has_dependencies,
        'account_id', p_account_id,
        'account_name', v_acc_name,
        'transaction_count', v_tx_count,
        'statement_count', v_stmt_count,
        'payment_count', v_pay_count,
        'subscription_count', v_sub_count,
        'cashback_count', v_cb_count,
        'shared_pool_count', v_pool_count,
        'active_pool_reserve', v_active_pool_reserve
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 14b. delete_user_account
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION delete_user_account(
    p_account_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_acc_name VARCHAR;
    v_dep JSONB;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    SELECT name INTO v_acc_name
    FROM user_accounts
    WHERE id = p_account_id AND user_id = v_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: Account not found or unauthorized'
            USING ERRCODE = '22023';
    END IF;

    v_dep := check_account_dependencies(p_account_id);

    IF (v_dep->>'has_dependencies')::boolean THEN
        RAISE EXCEPTION 'ACCOUNT_HAS_DEPENDENCIES: Cannot delete account "%" with active or historical financial records. Archive the account instead.', v_acc_name
            USING ERRCODE = '23503';
    END IF;

    DELETE FROM credit_card_reward_configs WHERE account_id = p_account_id AND user_id = v_user_id;
    DELETE FROM credit_card_details WHERE account_id = p_account_id AND user_id = v_user_id;
    DELETE FROM user_accounts WHERE id = p_account_id AND user_id = v_user_id;

    RETURN jsonb_build_object(
        'success', true,
        'deleted_account_id', p_account_id,
        'account_name', v_acc_name,
        'message', 'Empty account successfully deleted.'
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 14c. record_credit_card_repayment
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION record_credit_card_repayment(
    p_operation_id UUID,
    p_card_account_id UUID,
    p_source_account_id UUID,
    p_amount NUMERIC,
    p_payment_date DATE DEFAULT CURRENT_DATE,
    p_payment_type VARCHAR DEFAULT 'custom',
    p_statement_id UUID DEFAULT NULL,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_card_name VARCHAR;
    v_card_currency VARCHAR;
    v_source_name VARCHAR;
    v_source_currency VARCHAR;
    v_existing_payment RECORD;
    v_tx_id UUID;
    v_amount NUMERIC(14, 2);
    v_remaining_payment NUMERIC(14, 2);
    v_statement RECORD;
    v_st_remaining NUMERIC(14, 2);
    v_alloc_amount NUMERIC(14, 2);
    v_total_statement_alloc NUMERIC(14, 2) := 0.00;
    v_unbilled_alloc NUMERIC(14, 2) := 0.00;
    v_settled_statements UUID[] := ARRAY[]::UUID[];
    v_current_debt NUMERIC(14, 2);
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required to post repayments'
            USING ERRCODE = '42501';
    END IF;

    SELECT id, transaction_id, amount INTO v_existing_payment
    FROM credit_card_payments
    WHERE id = p_operation_id AND user_id = v_user_id;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_processed', true,
            'payment_id', v_existing_payment.id,
            'transaction_id', v_existing_payment.transaction_id,
            'amount', v_existing_payment.amount,
            'message', 'Operation was already recorded previously.'
        );
    END IF;

    v_amount := ROUND(p_amount::numeric, 2);
    IF v_amount IS NULL OR v_amount <= 0.00 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: Repayment amount must be strictly positive'
            USING ERRCODE = '22023';
    END IF;

    IF p_card_account_id = p_source_account_id THEN
        RAISE EXCEPTION 'INVALID_ACCOUNTS: Source account and destination card cannot be the same'
            USING ERRCODE = '22023';
    END IF;

    PERFORM 1 FROM user_accounts
    WHERE id = p_card_account_id AND user_id = v_user_id
    FOR UPDATE;

    PERFORM 1 FROM user_accounts
    WHERE id = p_source_account_id AND user_id = v_user_id
    FOR UPDATE;

    SELECT name, COALESCE(currency_code, 'RM') INTO v_card_name, v_card_currency
    FROM user_accounts
    WHERE id = p_card_account_id AND user_id = v_user_id AND kind = 'credit_card';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_CARD: Destination account must be an owned credit card'
            USING ERRCODE = '22023';
    END IF;

    SELECT name, COALESCE(currency_code, 'RM') INTO v_source_name, v_source_currency
    FROM user_accounts
    WHERE id = p_source_account_id AND user_id = v_user_id AND kind <> 'credit_card';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_SOURCE: Source account must be an owned non-credit-card liquid account'
            USING ERRCODE = '22023';
    END IF;

    -- SAFEGUARD A: Enforce matching currency between card and payment source
    IF v_card_currency <> v_source_currency THEN
        RAISE EXCEPTION 'CURRENCY_MISMATCH: Source account currency (%) must match credit card currency (%). Cross-currency repayments are not supported.',
            v_source_currency, v_card_currency
            USING ERRCODE = '22023';
    END IF;

    SELECT 
        - (
            COALESCE(u.opening_balance, 0.00)
            + COALESCE(SUM(CASE 
                WHEN t.type = 'Income' AND (t.account_id = p_card_account_id OR (t.account_id IS NULL AND t.account = u.name)) AND t.status <> 'pending' THEN t.amount 
                ELSE 0.00 END), 0.00)
            - COALESCE(SUM(CASE 
                WHEN t.type = 'Expense' AND (t.account_id = p_card_account_id OR (t.account_id IS NULL AND t.account = u.name)) THEN t.amount 
                ELSE 0.00 END), 0.00)
            + COALESCE(SUM(CASE 
                WHEN t.type = 'Transfer' AND (t.to_account_id = p_card_account_id OR (t.to_account_id IS NULL AND t.to_account = u.name)) THEN t.amount 
                ELSE 0.00 END), 0.00)
            - COALESCE(SUM(CASE 
                WHEN t.type = 'Transfer' AND (t.account_id = p_card_account_id OR (t.account_id IS NULL AND t.account = u.name)) THEN t.amount 
                ELSE 0.00 END), 0.00)
        ) INTO v_current_debt
    FROM user_accounts u
    LEFT JOIN transactions t 
        ON (t.account_id = u.id OR t.to_account_id = u.id OR t.account = u.name OR t.to_account = u.name) 
       AND t.user_id = v_user_id 
       AND t.deleted_at IS NULL
    WHERE u.id = p_card_account_id AND u.user_id = v_user_id
    GROUP BY u.opening_balance, u.name;

    -- SAFEGUARD B1: Reject repayment if card has no outstanding debt or has positive credit balance
    IF v_current_debt IS NULL OR v_current_debt <= 0.00 THEN
        RAISE EXCEPTION 'NO_OUTSTANDING_DEBT: Credit card "%" has no outstanding debt (current balance: % %). Repayments cannot be recorded for zero or positive credit balances.',
            v_card_name, v_card_currency, COALESCE(-v_current_debt, 0.00)
            USING ERRCODE = '22023';
    END IF;

    -- SAFEGUARD B2: Reject repayment if amount exceeds current debt (+0.01 tolerance)
    IF v_amount > (v_current_debt + 0.01) THEN
        RAISE EXCEPTION 'AMOUNT_EXCEEDS_DEBT: Payment amount (% %) exceeds current card debt (% %). Unsupported overpayment.',
            v_card_currency, v_amount, v_card_currency, v_current_debt
            USING ERRCODE = '22023';
    END IF;

    v_tx_id := gen_random_uuid();

    INSERT INTO transactions (
        id,
        user_id,
        type,
        amount,
        account,
        account_id,
        to_account,
        to_account_id,
        credit_card_tx_type,
        statement_id,
        date,
        note,
        created_at
    ) VALUES (
        v_tx_id,
        v_user_id,
        'Transfer',
        v_amount,
        v_source_name,
        p_source_account_id,
        v_card_name,
        p_card_account_id,
        'repayment',
        p_statement_id,
        p_payment_date::timestamptz,
        COALESCE(p_note, 'Repayment for ' || v_card_name),
        NOW()
    );

    INSERT INTO credit_card_payments (
        id,
        user_id,
        account_id,
        source_account_id,
        statement_id,
        transaction_id,
        payment_date,
        amount,
        payment_type,
        note,
        created_at
    ) VALUES (
        p_operation_id,
        v_user_id,
        p_card_account_id,
        p_source_account_id,
        p_statement_id,
        v_tx_id,
        p_payment_date,
        v_amount,
        COALESCE(p_payment_type, 'custom'),
        p_note,
        NOW()
    );

    v_remaining_payment := v_amount;

    IF p_statement_id IS NOT NULL THEN
        PERFORM 1 FROM credit_card_statements
        WHERE id = p_statement_id AND user_id = v_user_id AND account_id = p_card_account_id
        FOR UPDATE;

        SELECT s.id, s.closing_balance,
               s.closing_balance - COALESCE(SUM(a.allocated_amount), 0.00) AS remaining
        INTO v_statement
        FROM credit_card_statements s
        LEFT JOIN credit_card_payment_allocations a ON a.statement_id = s.id AND a.user_id = v_user_id
        WHERE s.id = p_statement_id AND s.user_id = v_user_id AND s.account_id = p_card_account_id
        GROUP BY s.id, s.closing_balance;

        IF FOUND THEN
            v_st_remaining := GREATEST(0.00, v_statement.remaining);
            v_alloc_amount := LEAST(v_remaining_payment, v_st_remaining);

            IF v_alloc_amount > 0.00 THEN
                INSERT INTO credit_card_payment_allocations (
                    user_id, payment_id, statement_id, allocated_amount, created_at
                ) VALUES (
                    v_user_id, p_operation_id, v_statement.id, v_alloc_amount, NOW()
                );

                v_total_statement_alloc := v_alloc_amount;
                v_remaining_payment := v_remaining_payment - v_alloc_amount;

                IF (v_st_remaining - v_alloc_amount) <= 0.005 THEN
                    UPDATE credit_card_statements
                    SET is_settled = TRUE, settled_at = NOW(), updated_at = NOW()
                    WHERE id = v_statement.id AND user_id = v_user_id;

                    v_settled_statements := array_append(v_settled_statements, v_statement.id);
                END IF;
            END IF;
        END IF;

    ELSE
        PERFORM 1 FROM credit_card_statements
        WHERE account_id = p_card_account_id 
          AND user_id = v_user_id 
          AND is_settled = FALSE
        FOR UPDATE;

        FOR v_statement IN
            SELECT s.id, s.closing_balance,
                   s.closing_balance - COALESCE(SUM(a.allocated_amount), 0.00) AS remaining
            FROM credit_card_statements s
            LEFT JOIN credit_card_payment_allocations a ON a.statement_id = s.id AND a.user_id = v_user_id
            WHERE s.account_id = p_card_account_id 
              AND s.user_id = v_user_id 
              AND s.is_settled = FALSE
            GROUP BY s.id, s.closing_balance, s.due_date, s.statement_date
            ORDER BY s.due_date ASC, s.statement_date ASC
        LOOP
            IF v_remaining_payment <= 0.00 THEN
                EXIT;
            END IF;

            v_st_remaining := GREATEST(0.00, v_statement.remaining);
            IF v_st_remaining > 0.00 THEN
                v_alloc_amount := LEAST(v_remaining_payment, v_st_remaining);

                INSERT INTO credit_card_payment_allocations (
                    user_id, payment_id, statement_id, allocated_amount, created_at
                ) VALUES (
                    v_user_id, p_operation_id, v_statement.id, v_alloc_amount, NOW()
                );

                v_total_statement_alloc := v_total_statement_alloc + v_alloc_amount;
                v_remaining_payment := v_remaining_payment - v_alloc_amount;

                IF (v_st_remaining - v_alloc_amount) <= 0.005 THEN
                    UPDATE credit_card_statements
                    SET is_settled = TRUE, settled_at = NOW(), updated_at = NOW()
                    WHERE id = v_statement.id AND user_id = v_user_id;

                    v_settled_statements := array_append(v_settled_statements, v_statement.id);
                END IF;
            END IF;
        END LOOP;
    END IF;

    v_unbilled_alloc := v_remaining_payment;

    RETURN jsonb_build_object(
        'success', true,
        'already_processed', false,
        'payment_id', p_operation_id,
        'transaction_id', v_tx_id,
        'amount', v_amount,
        'statement_allocated', v_total_statement_alloc,
        'unbilled_allocated', v_unbilled_alloc,
        'settled_statement_ids', v_settled_statements
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 14d. post_credit_card_cashback
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION post_credit_card_cashback(
    p_operation_id UUID,
    p_card_id UUID,
    p_destination_account_id UUID,
    p_destination_type VARCHAR(30),
    p_amount NUMERIC(14, 2),
    p_reward_date DATE,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_card_name TEXT;
    v_card_kind TEXT;
    v_dest_name TEXT;
    v_dest_kind TEXT;
    v_target_account_id UUID;
    v_target_account_name TEXT;
    v_transaction_id UUID;
    v_tx_note TEXT;
    v_tx_category TEXT;
    v_existing_record RECORD;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required' USING ERRCODE = '42501';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: Cashback amount must be greater than zero' USING ERRCODE = '22023';
    END IF;

    IF p_destination_type NOT IN ('card_statement_credit', 'bank_deposit') THEN
        RAISE EXCEPTION 'INVALID_TYPE: Invalid destination type: %. Must be card_statement_credit or bank_deposit.', p_destination_type
            USING ERRCODE = '22023';
    END IF;

    SELECT 
        c.id, c.account_id, c.destination_account_id, c.destination_type,
        c.amount, c.transaction_id, c.reward_date, c.note, c.created_at
    INTO v_existing_record
    FROM credit_card_cashback_records c
    WHERE c.id = p_operation_id AND c.user_id = v_user_id;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'is_duplicate', true,
            'record', jsonb_build_object(
                'id', v_existing_record.id,
                'userId', v_user_id,
                'cardId', v_existing_record.account_id,
                'destinationAccountId', v_existing_record.destination_account_id,
                'creditDestination', v_existing_record.destination_type,
                'amount', v_existing_record.amount,
                'transactionId', v_existing_record.transaction_id,
                'date', v_existing_record.reward_date,
                'note', v_existing_record.note,
                'createdAt', v_existing_record.created_at
            )
        );
    END IF;

    SELECT name, kind INTO v_card_name, v_card_kind
    FROM user_accounts
    WHERE id = p_card_id AND user_id = v_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Credit card account not found or access denied.' USING ERRCODE = '22023';
    END IF;

    IF v_card_kind <> 'credit_card' THEN
        RAISE EXCEPTION 'Account % is not a credit card.', v_card_name USING ERRCODE = '22023';
    END IF;

    SELECT name, kind INTO v_dest_name, v_dest_kind
    FROM user_accounts
    WHERE id = p_destination_account_id AND user_id = v_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Destination account not found or access denied.' USING ERRCODE = '22023';
    END IF;

    IF p_destination_type = 'bank_deposit' AND v_dest_kind = 'credit_card' THEN
        RAISE EXCEPTION 'Bank deposit destination cannot be a credit card.' USING ERRCODE = '22023';
    END IF;

    IF p_destination_type = 'card_statement_credit' THEN
        v_target_account_id := p_card_id;
        v_target_account_name := v_card_name;
        v_tx_category := 'Card Statement Credit';
        v_tx_note := COALESCE(p_note, 'Statement credit cashback (' || v_card_name || ')');
    ELSE
        v_target_account_id := p_destination_account_id;
        v_target_account_name := v_dest_name;
        v_tx_category := 'Cashback & Rewards';
        v_tx_note := COALESCE(p_note, 'Cashback deposit from ' || v_card_name);
    END IF;

    v_transaction_id := gen_random_uuid();

    INSERT INTO transactions (
        id,
        user_id,
        type,
        amount,
        category,
        account,
        account_id,
        date,
        note,
        credit_card_tx_type,
        status,
        created_at
    ) VALUES (
        v_transaction_id,
        v_user_id,
        'Income',
        p_amount,
        v_tx_category,
        v_target_account_name,
        v_target_account_id,
        p_reward_date::timestamptz,
        v_tx_note,
        'cashback',
        'cleared',
        NOW()
    );

    INSERT INTO credit_card_cashback_records (
        id,
        user_id,
        account_id,
        destination_account_id,
        destination_type,
        amount,
        transaction_id,
        reward_date,
        note,
        created_at
    ) VALUES (
        p_operation_id,
        v_user_id,
        p_card_id,
        p_destination_account_id,
        p_destination_type,
        p_amount,
        v_transaction_id,
        p_reward_date,
        p_note,
        NOW()
    );

    RETURN jsonb_build_object(
        'success', true,
        'is_duplicate', false,
        'record', jsonb_build_object(
            'id', p_operation_id,
            'userId', v_user_id,
            'cardId', p_card_id,
            'destinationAccountId', p_destination_account_id,
            'creditDestination', p_destination_type,
            'amount', p_amount,
            'transactionId', v_transaction_id,
            'date', p_reward_date,
            'note', p_note,
            'createdAt', NOW()
        ),
        'transaction', jsonb_build_object(
            'id', v_transaction_id,
            'userId', v_user_id,
            'type', 'Income',
            'amount', p_amount,
            'category', v_tx_category,
            'account', v_target_account_name,
            'accountId', v_target_account_id,
            'date', p_reward_date,
            'note', v_tx_note,
            'creditCardTxType', 'cashback',
            'status', 'cleared'
        )
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 15. PERMISSION HARDENING: RESTRICT EXECUTION TO AUTHENTICATED USERS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION check_account_dependencies(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION check_account_dependencies(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION delete_user_account(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION delete_user_account(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION record_credit_card_repayment(UUID, UUID, UUID, NUMERIC, DATE, VARCHAR, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION record_credit_card_repayment(UUID, UUID, UUID, NUMERIC, DATE, VARCHAR, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION post_credit_card_cashback(UUID, UUID, UUID, VARCHAR, NUMERIC, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION post_credit_card_cashback(UUID, UUID, UUID, VARCHAR, NUMERIC, DATE, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 14e. Shared Pools RPCs (Migration 017)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION record_pool_member_payment(
    p_operation_id UUID,
    p_pool_id UUID,
    p_member_id UUID,
    p_amount NUMERIC,
    p_payment_date DATE DEFAULT CURRENT_DATE,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_existing_op RECORD;
    v_existing_tx_json JSONB := NULL;
    v_member_json JSONB := NULL;
    v_pool RECORD;
    v_member RECORD;
    v_holding_name TEXT;
    v_holding_kind TEXT;
    v_amount NUMERIC(14, 2);
    v_pay_ts TIMESTAMPTZ;
    v_tx_note TEXT;
    v_new_tx RECORD;
    v_all_funded BOOLEAN := FALSE;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required' USING ERRCODE = '42501';
    END IF;

    IF p_operation_id IS NULL THEN
        RAISE EXCEPTION 'INVALID_OPERATION_ID: Operation ID is required' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_pool FROM shared_pools WHERE id = p_pool_id AND user_id = v_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    SELECT user_id, pool_id, op_type INTO v_existing_op
    FROM shared_pool_operations
    WHERE operation_id = p_operation_id;

    IF FOUND THEN
        IF v_existing_op.user_id <> v_user_id
           OR v_existing_op.pool_id <> p_pool_id
           OR v_existing_op.op_type <> 'member_payment' THEN
            RAISE EXCEPTION 'OPERATION_CONFLICT: Operation ID already used for another operation' USING ERRCODE = '22023';
        END IF;

        SELECT to_jsonb(t) INTO v_existing_tx_json FROM transactions t WHERE t.id = p_operation_id AND t.user_id = v_user_id;
        SELECT to_jsonb(m) INTO v_member_json FROM shared_pool_members m WHERE m.id = p_member_id AND m.user_id = v_user_id;
        RETURN jsonb_build_object(
            'success', true,
            'already_processed', true,
            'pool', to_jsonb(v_pool),
            'member', v_member_json,
            'transaction', v_existing_tx_json
        );
    END IF;

    SELECT to_jsonb(t) INTO v_existing_tx_json
    FROM transactions t
    WHERE t.id = p_operation_id AND t.user_id = v_user_id;

    IF v_existing_tx_json IS NOT NULL THEN
        SELECT to_jsonb(m) INTO v_member_json FROM shared_pool_members m WHERE m.id = p_member_id AND m.user_id = v_user_id;
        RETURN jsonb_build_object(
            'success', true,
            'already_processed', true,
            'pool', to_jsonb(v_pool),
            'member', v_member_json,
            'transaction', v_existing_tx_json
        );
    END IF;

    v_amount := ROUND(p_amount::numeric, 2);
    IF v_amount IS NULL OR v_amount <= 0.00 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: Member deposit must be strictly positive' USING ERRCODE = '22023';
    END IF;

    IF v_pool.status = 'completed' THEN
        RAISE EXCEPTION 'POOL_COMPLETED: Cannot record deposits on a completed pool' USING ERRCODE = '22023';
    END IF;

    SELECT name, kind INTO v_holding_name, v_holding_kind
    FROM user_accounts
    WHERE id = v_pool.holding_account_id AND user_id = v_user_id AND COALESCE(is_archived, FALSE) = FALSE
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_HOLDING_ACCOUNT: Holding account not found or archived' USING ERRCODE = '22023';
    END IF;
    IF v_holding_kind IN ('credit_card', 'investment') THEN
        RAISE EXCEPTION 'INVALID_HOLDING_ACCOUNT: Holding account must be a liquid cash/bank/ewallet/savings account' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_member FROM shared_pool_members WHERE id = p_member_id AND pool_id = p_pool_id AND user_id = v_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'MEMBER_NOT_FOUND: Pool member not found' USING ERRCODE = '22023';
    END IF;
    IF v_member.is_self THEN
        RAISE EXCEPTION 'INVALID_MEMBER: Use record_pool_self_prefund for self contributions' USING ERRCODE = '22023';
    END IF;

    INSERT INTO shared_pool_operations (operation_id, user_id, pool_id, op_type)
    VALUES (p_operation_id, v_user_id, p_pool_id, 'member_payment');

    v_pay_ts := (COALESCE(p_payment_date, CURRENT_DATE)::timestamp AT TIME ZONE 'UTC') + INTERVAL '12 hours';
    v_tx_note := COALESCE(NULLIF(TRIM(p_note), ''), v_pool.name || ' — ' || v_member.member_name || ' upfront deposit');

    INSERT INTO transactions (
        id, user_id, type, amount, category, account, account_id,
        date, note, status, pool_id, pool_entry_type, created_at
    ) VALUES (
        p_operation_id, v_user_id, 'Income', v_amount, 'Shared Pool', v_holding_name, v_pool.holding_account_id,
        v_pay_ts, v_tx_note, 'cleared', p_pool_id, 'pool_deposit', NOW()
    )
    RETURNING * INTO v_new_tx;

    UPDATE shared_pool_members
    SET paid_amount = ROUND((paid_amount + v_amount)::numeric, 2),
        paid_at = COALESCE(paid_at, NOW()),
        transaction_id = p_operation_id,
        updated_at = NOW()
    WHERE id = p_member_id AND user_id = v_user_id
    RETURNING * INTO v_member;

    SELECT NOT EXISTS (
        SELECT 1 FROM shared_pool_members m
        WHERE m.pool_id = p_pool_id AND m.user_id = v_user_id
          AND (m.is_self = FALSE OR v_pool.funding_mode = 'full_prefund')
          AND m.paid_amount < (m.expected_amount - 0.005)
    ) INTO v_all_funded;

    UPDATE shared_pools
    SET friends_reserve_balance = ROUND((friends_reserve_balance + v_amount)::numeric, 2),
        status = CASE WHEN status = 'collecting' AND v_all_funded THEN 'active' ELSE status END,
        updated_at = NOW()
    WHERE id = p_pool_id AND user_id = v_user_id
    RETURNING * INTO v_pool;

    RETURN jsonb_build_object(
        'success', true,
        'already_processed', false,
        'pool', to_jsonb(v_pool),
        'member', to_jsonb(v_member),
        'transaction', to_jsonb(v_new_tx)
    );
END;
$$;

CREATE OR REPLACE FUNCTION record_pool_self_prefund(
    p_operation_id UUID,
    p_pool_id UUID,
    p_source_account_id UUID,
    p_amount NUMERIC,
    p_payment_date DATE DEFAULT CURRENT_DATE,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_existing_op RECORD;
    v_existing_tx_json JSONB := NULL;
    v_member_json JSONB := NULL;
    v_pool RECORD;
    v_member RECORD;
    v_source_name TEXT;
    v_source_kind TEXT;
    v_source_currency TEXT;
    v_holding_name TEXT;
    v_holding_kind TEXT;
    v_holding_currency TEXT;
    v_amount NUMERIC(14, 2);
    v_pay_ts TIMESTAMPTZ;
    v_tx_note TEXT;
    v_new_tx JSONB := NULL;
    v_inserted_tx RECORD;
    v_all_funded BOOLEAN := FALSE;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required' USING ERRCODE = '42501';
    END IF;

    IF p_operation_id IS NULL THEN
        RAISE EXCEPTION 'INVALID_OPERATION_ID: Operation ID is required' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_pool FROM shared_pools WHERE id = p_pool_id AND user_id = v_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    SELECT user_id, pool_id, op_type INTO v_existing_op
    FROM shared_pool_operations
    WHERE operation_id = p_operation_id;

    IF FOUND THEN
        IF v_existing_op.user_id <> v_user_id
           OR v_existing_op.pool_id <> p_pool_id
           OR v_existing_op.op_type <> 'self_prefund' THEN
            RAISE EXCEPTION 'OPERATION_CONFLICT: Operation ID already used for another operation' USING ERRCODE = '22023';
        END IF;

        SELECT to_jsonb(t) INTO v_existing_tx_json FROM transactions t WHERE t.id = p_operation_id AND t.user_id = v_user_id;
        SELECT to_jsonb(m) INTO v_member_json FROM shared_pool_members m WHERE m.pool_id = p_pool_id AND m.user_id = v_user_id AND m.is_self = TRUE LIMIT 1;
        RETURN jsonb_build_object('success', true, 'already_processed', true, 'pool', to_jsonb(v_pool), 'member', v_member_json, 'transaction', v_existing_tx_json);
    END IF;

    SELECT to_jsonb(t) INTO v_existing_tx_json FROM transactions t WHERE t.id = p_operation_id AND t.user_id = v_user_id;
    IF v_existing_tx_json IS NOT NULL THEN
        SELECT to_jsonb(m) INTO v_member_json FROM shared_pool_members m WHERE m.pool_id = p_pool_id AND m.user_id = v_user_id AND m.is_self = TRUE LIMIT 1;
        RETURN jsonb_build_object('success', true, 'already_processed', true, 'pool', to_jsonb(v_pool), 'member', v_member_json, 'transaction', v_existing_tx_json);
    END IF;

    v_amount := ROUND(p_amount::numeric, 2);
    IF v_amount IS NULL OR v_amount <= 0.00 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: Prefund amount must be strictly positive' USING ERRCODE = '22023';
    END IF;

    IF v_pool.status = 'completed' THEN
        RAISE EXCEPTION 'POOL_COMPLETED: Cannot prefund a completed pool' USING ERRCODE = '22023';
    END IF;

    PERFORM 1 FROM user_accounts WHERE user_id = v_user_id AND id IN (p_source_account_id, v_pool.holding_account_id) ORDER BY id ASC FOR UPDATE;

    SELECT name, kind, COALESCE(currency_code, 'RM') INTO v_source_name, v_source_kind, v_source_currency
    FROM user_accounts WHERE id = p_source_account_id AND user_id = v_user_id AND COALESCE(is_archived, FALSE) = FALSE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_SOURCE_ACCOUNT: Source account not found or archived' USING ERRCODE = '22023';
    END IF;
    IF v_source_kind IN ('credit_card', 'investment') THEN
        RAISE EXCEPTION 'INVALID_SOURCE_ACCOUNT: Source account must be a liquid cash/bank/ewallet/savings account' USING ERRCODE = '22023';
    END IF;

    SELECT name, kind, COALESCE(currency_code, 'RM') INTO v_holding_name, v_holding_kind, v_holding_currency
    FROM user_accounts WHERE id = v_pool.holding_account_id AND user_id = v_user_id AND COALESCE(is_archived, FALSE) = FALSE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_HOLDING_ACCOUNT: Holding account not found or archived' USING ERRCODE = '22023';
    END IF;
    IF v_holding_kind IN ('credit_card', 'investment') THEN
        RAISE EXCEPTION 'INVALID_HOLDING_ACCOUNT: Holding account must be a liquid cash/bank/ewallet/savings account' USING ERRCODE = '22023';
    END IF;
    IF UPPER(v_source_currency) <> UPPER(v_holding_currency) THEN
        RAISE EXCEPTION 'CURRENCY_MISMATCH: Source account currency (%) must match holding account currency (%).', v_source_currency, v_holding_currency USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_member FROM shared_pool_members WHERE pool_id = p_pool_id AND user_id = v_user_id AND is_self = TRUE LIMIT 1 FOR UPDATE;

    INSERT INTO shared_pool_operations (operation_id, user_id, pool_id, op_type)
    VALUES (p_operation_id, v_user_id, p_pool_id, 'self_prefund');

    v_pay_ts := (COALESCE(p_payment_date, CURRENT_DATE)::timestamp AT TIME ZONE 'UTC') + INTERVAL '12 hours';
    v_tx_note := COALESCE(NULLIF(TRIM(p_note), ''), v_pool.name || ' — My prefund');

    IF p_source_account_id <> v_pool.holding_account_id THEN
        INSERT INTO transactions (
            id, user_id, type, amount, category, account, account_id, to_account, to_account_id,
            date, note, status, pool_id, pool_entry_type, created_at
        ) VALUES (
            p_operation_id, v_user_id, 'Transfer', v_amount, 'Transfer', v_source_name, p_source_account_id, v_holding_name, v_pool.holding_account_id,
            v_pay_ts, v_tx_note, 'cleared', p_pool_id, 'pool_prefund', NOW()
        )
        RETURNING * INTO v_inserted_tx;
        v_new_tx := to_jsonb(v_inserted_tx);
    END IF;

    IF v_member.id IS NOT NULL THEN
        UPDATE shared_pool_members
        SET paid_amount = ROUND((paid_amount + v_amount)::numeric, 2),
            paid_at = COALESCE(paid_at, NOW()),
            transaction_id = CASE WHEN p_source_account_id <> v_pool.holding_account_id THEN p_operation_id ELSE transaction_id END,
            updated_at = NOW()
        WHERE id = v_member.id AND user_id = v_user_id
        RETURNING * INTO v_member;
    END IF;

    SELECT NOT EXISTS (
        SELECT 1 FROM shared_pool_members m
        WHERE m.pool_id = p_pool_id AND m.user_id = v_user_id
          AND (m.is_self = FALSE OR v_pool.funding_mode = 'full_prefund')
          AND m.paid_amount < (m.expected_amount - 0.005)
    ) INTO v_all_funded;

    UPDATE shared_pools
    SET user_prefund_balance = ROUND((user_prefund_balance + v_amount)::numeric, 2),
        status = CASE WHEN status = 'collecting' AND v_all_funded THEN 'active' ELSE status END,
        updated_at = NOW()
    WHERE id = p_pool_id AND user_id = v_user_id
    RETURNING * INTO v_pool;

    RETURN jsonb_build_object('success', true, 'already_processed', false, 'pool', to_jsonb(v_pool), 'member', to_jsonb(v_member), 'transaction', v_new_tx);
END;
$$;

CREATE OR REPLACE FUNCTION log_shared_pool_cycle(
    p_operation_id UUID,
    p_pool_id UUID,
    p_billing_date DATE DEFAULT CURRENT_DATE,
    p_override_cost NUMERIC DEFAULT NULL,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_existing_op RECORD;
    v_existing_cycle RECORD;
    v_cycle_json JSONB := NULL;
    v_pool RECORD;
    v_billing_name TEXT;
    v_billing_kind TEXT;
    v_cc_tx_type TEXT;
    v_cycle_num INTEGER;
    v_cycle_cost NUMERIC(14, 2);
    v_cycle_cents BIGINT;
    v_prev_cum_user BIGINT;
    v_curr_cum_user BIGINT;
    v_user_share_cents BIGINT;
    v_friends_share_cents BIGINT;
    v_friends_reserve_cents BIGINT;
    v_user_prefund_cents BIGINT;
    v_friends_deduct_cents BIGINT;
    v_actual_user_cents BIGINT;
    v_user_prefund_deduct_cents BIGINT;
    v_dust_tolerance BIGINT;
    v_bill_date DATE;
    v_bill_ts TIMESTAMPTZ;
    v_personal_tx_id UUID := NULL;
    v_drawdown_tx_id UUID := NULL;
    v_personal_tx RECORD;
    v_drawdown_tx RECORD;
    v_txs JSONB := '[]'::jsonb;
    v_cycle RECORD;
    v_custom_note TEXT;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required' USING ERRCODE = '42501';
    END IF;

    IF p_operation_id IS NULL THEN
        RAISE EXCEPTION 'INVALID_OPERATION_ID: Operation ID is required' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_pool FROM shared_pools WHERE id = p_pool_id AND user_id = v_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    SELECT user_id, pool_id, op_type INTO v_existing_op
    FROM shared_pool_operations
    WHERE operation_id = p_operation_id;

    IF FOUND THEN
        IF v_existing_op.user_id <> v_user_id
           OR v_existing_op.pool_id <> p_pool_id
           OR v_existing_op.op_type <> 'log_cycle' THEN
            RAISE EXCEPTION 'OPERATION_CONFLICT: Operation ID already used for another operation' USING ERRCODE = '22023';
        END IF;

        SELECT * INTO v_existing_cycle FROM shared_pool_cycles WHERE id = p_operation_id AND user_id = v_user_id;
        IF FOUND THEN
            v_cycle_json := to_jsonb(v_existing_cycle);
            SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO v_txs
            FROM transactions t
            WHERE t.user_id = v_user_id AND t.id IN (v_existing_cycle.personal_tx_id, v_existing_cycle.drawdown_tx_id) AND t.deleted_at IS NULL;
        END IF;
        RETURN jsonb_build_object('success', true, 'already_processed', true, 'pool', to_jsonb(v_pool), 'cycle', v_cycle_json, 'transactions', v_txs);
    END IF;

    SELECT * INTO v_existing_cycle FROM shared_pool_cycles WHERE id = p_operation_id AND user_id = v_user_id;
    IF FOUND THEN
        SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO v_txs
        FROM transactions t
        WHERE t.user_id = v_user_id AND t.id IN (v_existing_cycle.personal_tx_id, v_existing_cycle.drawdown_tx_id) AND t.deleted_at IS NULL;
        RETURN jsonb_build_object('success', true, 'already_processed', true, 'pool', to_jsonb(v_pool), 'cycle', to_jsonb(v_existing_cycle), 'transactions', v_txs);
    END IF;

    IF v_pool.status = 'completed' OR v_pool.cycles_completed >= v_pool.cycles_total THEN
        RAISE EXCEPTION 'POOL_COMPLETED: All % cycles for this pool have already been logged.', v_pool.cycles_total USING ERRCODE = '22023';
    END IF;

    SELECT name, kind INTO v_billing_name, v_billing_kind
    FROM user_accounts WHERE id = v_pool.billing_account_id AND user_id = v_user_id AND COALESCE(is_archived, FALSE) = FALSE FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_BILLING_ACCOUNT: Billing account not found or archived' USING ERRCODE = '22023';
    END IF;

    v_cc_tx_type := CASE WHEN v_billing_kind = 'credit_card' THEN 'purchase' ELSE NULL END;
    v_cycle_num := v_pool.cycles_completed + 1;
    v_cycle_cost := ROUND(COALESCE(p_override_cost, v_pool.total_cycle_cost)::numeric, 2);
    IF v_cycle_cost IS NULL OR v_cycle_cost <= 0.00 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: Cycle cost must be strictly positive' USING ERRCODE = '22023';
    END IF;

    INSERT INTO shared_pool_operations (operation_id, user_id, pool_id, op_type)
    VALUES (p_operation_id, v_user_id, p_pool_id, 'log_cycle');

    v_cycle_cents := ROUND(v_cycle_cost * 100)::BIGINT;
    v_prev_cum_user := ((v_cycle_num - 1) * v_cycle_cents * v_pool.user_slots) / v_pool.total_members;
    v_curr_cum_user := (v_cycle_num * v_cycle_cents * v_pool.user_slots) / v_pool.total_members;
    v_user_share_cents := v_curr_cum_user - v_prev_cum_user;
    v_friends_share_cents := v_cycle_cents - v_user_share_cents;

    v_friends_reserve_cents := ROUND(v_pool.friends_reserve_balance * 100)::BIGINT;
    v_user_prefund_cents := ROUND(v_pool.user_prefund_balance * 100)::BIGINT;
    v_dust_tolerance := GREATEST(5, v_pool.total_members)::BIGINT;

    IF v_cycle_num = v_pool.cycles_total AND ABS(v_friends_reserve_cents - v_friends_share_cents) <= v_dust_tolerance THEN
        v_friends_share_cents := LEAST(v_cycle_cents, GREATEST(0::BIGINT, v_friends_reserve_cents));
        v_user_share_cents := v_cycle_cents - v_friends_share_cents;
    END IF;

    v_friends_deduct_cents := LEAST(v_friends_share_cents, v_friends_reserve_cents);
    v_actual_user_cents := v_cycle_cents - v_friends_deduct_cents;
    v_user_prefund_deduct_cents := LEAST(v_actual_user_cents, v_user_prefund_cents);

    IF v_cycle_num = v_pool.cycles_total
       AND ABS(v_user_prefund_cents - v_user_prefund_deduct_cents) <= v_dust_tolerance THEN
        v_user_prefund_deduct_cents := LEAST(v_actual_user_cents, v_user_prefund_cents);
        IF (v_user_prefund_cents - v_user_prefund_deduct_cents) <= v_dust_tolerance THEN
            v_user_prefund_deduct_cents := v_user_prefund_cents;
        END IF;
    END IF;

    v_bill_date := COALESCE(p_billing_date, CURRENT_DATE);
    v_bill_ts := (v_bill_date::timestamp AT TIME ZONE 'UTC') + INTERVAL '12 hours';
    v_custom_note := NULLIF(TRIM(p_note), '');

    IF v_actual_user_cents > 0 THEN
        v_personal_tx_id := gen_random_uuid();
        INSERT INTO transactions (
            id, user_id, type, amount, category, account, account_id, date, note, status,
            exclude_from_velocity, credit_card_tx_type, pool_id, pool_entry_type, created_at
        ) VALUES (
            v_personal_tx_id, v_user_id, 'Expense', (v_actual_user_cents::numeric / 100.0), v_pool.category,
            v_billing_name, v_pool.billing_account_id, v_bill_ts,
            COALESCE(v_custom_note, v_pool.name || ' — Cycle ' || v_cycle_num || '/' || v_pool.cycles_total || ' (My share)'),
            'cleared', FALSE, v_cc_tx_type, p_pool_id, 'pool_personal_share', NOW()
        )
        RETURNING * INTO v_personal_tx;
        v_txs := v_txs || jsonb_build_array(to_jsonb(v_personal_tx));
    END IF;

    IF v_friends_deduct_cents > 0 THEN
        v_drawdown_tx_id := gen_random_uuid();
        INSERT INTO transactions (
            id, user_id, type, amount, category, account, account_id, date, note, status,
            exclude_from_velocity, credit_card_tx_type, pool_id, pool_entry_type, created_at
        ) VALUES (
            v_drawdown_tx_id, v_user_id, 'Expense', (v_friends_deduct_cents::numeric / 100.0), v_pool.category,
            v_billing_name, v_pool.billing_account_id, v_bill_ts,
            COALESCE(v_custom_note, v_pool.name || ' — Cycle ' || v_cycle_num || '/' || v_pool.cycles_total || ' (Friends'' share · Pool Drawdown)'),
            'cleared', TRUE, v_cc_tx_type, p_pool_id, 'pool_drawdown', NOW()
        )
        RETURNING * INTO v_drawdown_tx;
        v_txs := v_txs || jsonb_build_array(to_jsonb(v_drawdown_tx));
    END IF;

    INSERT INTO shared_pool_cycles (
        id, pool_id, user_id, cycle_number, billing_date, cycle_cost, user_share, friends_share,
        friends_reserve_deducted, user_prefund_deducted, personal_tx_id, drawdown_tx_id, created_at
    ) VALUES (
        p_operation_id, p_pool_id, v_user_id, v_cycle_num, v_bill_date, v_cycle_cost,
        (v_actual_user_cents::numeric / 100.0), (v_friends_deduct_cents::numeric / 100.0),
        (v_friends_deduct_cents::numeric / 100.0), (v_user_prefund_deduct_cents::numeric / 100.0),
        v_personal_tx_id, v_drawdown_tx_id, NOW()
    )
    RETURNING * INTO v_cycle;

    UPDATE shared_pools
    SET cycles_completed = v_cycle_num,
        friends_reserve_balance = ((v_friends_reserve_cents - v_friends_deduct_cents)::numeric / 100.0),
        user_prefund_balance = ((v_user_prefund_cents - v_user_prefund_deduct_cents)::numeric / 100.0),
        last_billed_at = GREATEST(COALESCE(last_billed_at, v_bill_ts), v_bill_ts),
        status = CASE WHEN v_cycle_num >= cycles_total THEN 'completed' ELSE 'active' END,
        updated_at = NOW()
    WHERE id = p_pool_id AND user_id = v_user_id
    RETURNING * INTO v_pool;

    RETURN jsonb_build_object('success', true, 'already_processed', false, 'pool', to_jsonb(v_pool), 'cycle', to_jsonb(v_cycle), 'transactions', v_txs);
END;
$$;

CREATE OR REPLACE FUNCTION undo_last_shared_pool_cycle(
    p_pool_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_pool RECORD;
    v_cycle RECORD;
    v_billing_kind TEXT;
    v_billing_name TEXT;
    v_current_debt NUMERIC(14, 2);
    v_in_settled_stmt BOOLEAN := FALSE;
    v_deleted_tx_ids UUID[] := ARRAY[]::UUID[];
    v_new_cycles_completed INTEGER;
    v_new_friends_reserve NUMERIC(14, 2);
    v_new_user_prefund NUMERIC(14, 2);
    v_prev_billed TIMESTAMPTZ;
    v_all_funded BOOLEAN := FALSE;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_pool FROM shared_pools WHERE id = p_pool_id AND user_id = v_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    SELECT name, kind INTO v_billing_name, v_billing_kind
    FROM user_accounts WHERE id = v_pool.billing_account_id AND user_id = v_user_id FOR UPDATE;

    SELECT * INTO v_cycle FROM shared_pool_cycles WHERE pool_id = p_pool_id AND user_id = v_user_id ORDER BY cycle_number DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'NO_CYCLES_TO_UNDO: No logged cycles exist to undo for this pool.' USING ERRCODE = '22023';
    END IF;

    IF v_billing_kind = 'credit_card' THEN
        SELECT EXISTS (
            SELECT 1
            FROM credit_card_statements s
            WHERE s.user_id = v_user_id
              AND s.account_id = v_pool.billing_account_id
              AND s.statement_date >= v_cycle.billing_date
        ) INTO v_in_settled_stmt;

        IF v_in_settled_stmt THEN
            RAISE EXCEPTION 'CYCLE_IN_STATEMENT: Cannot undo Cycle % because a credit card statement has already closed on or after %.',
                v_cycle.cycle_number, v_cycle.billing_date USING ERRCODE = '22023';
        END IF;
    END IF;

    IF v_billing_kind = 'credit_card' THEN
        SELECT - (
            COALESCE(u.opening_balance, 0.00)
            + COALESCE(SUM(CASE WHEN t.type = 'Income' AND (t.account_id = v_pool.billing_account_id OR (t.account_id IS NULL AND t.account = u.name)) AND t.status <> 'pending' THEN t.amount ELSE 0.00 END), 0.00)
            - COALESCE(SUM(CASE WHEN t.type = 'Expense' AND (t.account_id = v_pool.billing_account_id OR (t.account_id IS NULL AND t.account = u.name)) THEN t.amount ELSE 0.00 END), 0.00)
            + COALESCE(SUM(CASE WHEN t.type = 'Transfer' AND (t.to_account_id = v_pool.billing_account_id OR (t.to_account_id IS NULL AND t.to_account = u.name)) THEN t.amount ELSE 0.00 END), 0.00)
            - COALESCE(SUM(CASE WHEN t.type = 'Transfer' AND (t.account_id = v_pool.billing_account_id OR (t.account_id IS NULL AND t.account = u.name)) THEN t.amount ELSE 0.00 END), 0.00)
        ) INTO v_current_debt
        FROM user_accounts u
        LEFT JOIN transactions t ON (t.account_id = u.id OR t.to_account_id = u.id OR t.account = u.name OR t.to_account = u.name) AND t.user_id = v_user_id AND t.deleted_at IS NULL
        WHERE u.id = v_pool.billing_account_id AND u.user_id = v_user_id
        GROUP BY u.opening_balance, u.name;

        IF v_current_debt IS NOT NULL AND (v_current_debt - v_cycle.cycle_cost) < -0.01 THEN
            RAISE EXCEPTION 'UNDO_REPAYMENT_CONFLICT: Cannot undo Cycle % because "%" has already been repaid below this cycle amount (current debt: %).',
                v_cycle.cycle_number, v_billing_name, v_current_debt USING ERRCODE = '22023';
        END IF;
    END IF;

    IF v_cycle.personal_tx_id IS NOT NULL THEN v_deleted_tx_ids := array_append(v_deleted_tx_ids, v_cycle.personal_tx_id); END IF;
    IF v_cycle.drawdown_tx_id IS NOT NULL THEN v_deleted_tx_ids := array_append(v_deleted_tx_ids, v_cycle.drawdown_tx_id); END IF;

    DELETE FROM shared_pool_cycles WHERE id = v_cycle.id AND user_id = v_user_id;

    IF array_length(v_deleted_tx_ids, 1) > 0 THEN
        UPDATE transactions
        SET deleted_at = NOW(),
            pool_id = NULL
        WHERE user_id = v_user_id AND id = ANY(v_deleted_tx_ids) AND deleted_at IS NULL;
    END IF;

    SELECT CASE
        WHEN MAX(billing_date) IS NOT NULL
        THEN (MAX(billing_date)::timestamp AT TIME ZONE 'UTC') + INTERVAL '12 hours'
        ELSE NULL
    END INTO v_prev_billed
    FROM shared_pool_cycles
    WHERE pool_id = p_pool_id AND user_id = v_user_id;

    v_new_cycles_completed := GREATEST(0, v_pool.cycles_completed - 1);
    v_new_friends_reserve := ROUND((v_pool.friends_reserve_balance + v_cycle.friends_reserve_deducted)::numeric, 2);
    v_new_user_prefund := ROUND((v_pool.user_prefund_balance + v_cycle.user_prefund_deducted)::numeric, 2);

    IF v_new_cycles_completed = 0 THEN
        SELECT NOT EXISTS (
            SELECT 1
            FROM shared_pool_members m
            WHERE m.pool_id = p_pool_id
              AND m.user_id = v_user_id
              AND (m.is_self = FALSE OR v_pool.funding_mode = 'full_prefund')
              AND m.paid_amount < (m.expected_amount - 0.005)
        ) INTO v_all_funded;
    END IF;

    UPDATE shared_pools
    SET cycles_completed = v_new_cycles_completed,
        friends_reserve_balance = v_new_friends_reserve,
        user_prefund_balance = v_new_user_prefund,
        last_billed_at = v_prev_billed,
        status = CASE WHEN v_new_cycles_completed = 0 AND NOT v_all_funded THEN 'collecting' ELSE 'active' END,
        updated_at = NOW()
    WHERE id = p_pool_id AND user_id = v_user_id
    RETURNING * INTO v_pool;

    RETURN jsonb_build_object('success', true, 'undone_cycle_id', v_cycle.id, 'undone_cycle_number', v_cycle.cycle_number, 'deleted_tx_ids', to_jsonb(v_deleted_tx_ids), 'pool', to_jsonb(v_pool));
END;
$$;

CREATE OR REPLACE FUNCTION update_shared_pool_cost(
    p_pool_id UUID,
    p_new_cycle_cost NUMERIC,
    p_adjust_member_expectations BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_pool RECORD;
    v_new_cost NUMERIC(14, 2);
    v_remaining_cycles INTEGER;
    v_historical_total_cents BIGINT := 0;
    v_new_total_cents BIGINT := 0;
    v_members JSONB := '[]'::jsonb;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required' USING ERRCODE = '42501';
    END IF;

    v_new_cost := ROUND(p_new_cycle_cost::numeric, 2);
    IF v_new_cost IS NULL OR v_new_cost <= 0.00 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: New cycle cost must be strictly positive' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_pool FROM shared_pools WHERE id = p_pool_id AND user_id = v_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    IF v_pool.status = 'completed' THEN
        RAISE EXCEPTION 'POOL_COMPLETED: Cannot update cycle cost on a completed pool' USING ERRCODE = '22023';
    END IF;

    UPDATE shared_pools SET total_cycle_cost = v_new_cost, updated_at = NOW() WHERE id = p_pool_id AND user_id = v_user_id RETURNING * INTO v_pool;
    v_remaining_cycles := GREATEST(0, v_pool.cycles_total - v_pool.cycles_completed);

    IF p_adjust_member_expectations AND v_remaining_cycles > 0 THEN
        SELECT COALESCE(SUM(ROUND(cycle_cost * 100)::BIGINT), 0) INTO v_historical_total_cents
        FROM shared_pool_cycles WHERE pool_id = p_pool_id AND user_id = v_user_id;
        v_new_total_cents := v_historical_total_cents + (v_remaining_cycles * ROUND(v_new_cost * 100)::BIGINT);

        UPDATE shared_pool_members
        SET expected_amount = ROUND((v_new_total_cents::numeric * slots::numeric) / v_pool.total_members::numeric) / 100.0,
            updated_at = NOW()
        WHERE pool_id = p_pool_id AND user_id = v_user_id;
    END IF;

    SELECT COALESCE(jsonb_agg(to_jsonb(m) ORDER BY m.is_self DESC, m.created_at ASC), '[]'::jsonb)
    INTO v_members FROM shared_pool_members m WHERE m.pool_id = p_pool_id AND m.user_id = v_user_id;

    RETURN jsonb_build_object('success', true, 'pool', to_jsonb(v_pool), 'members', v_members);
END;
$$;

CREATE OR REPLACE FUNCTION update_shared_pool_settings(
    p_pool_id UUID,
    p_name VARCHAR DEFAULT NULL,
    p_category VARCHAR DEFAULT NULL,
    p_billing_day INTEGER DEFAULT NULL,
    p_new_cycle_cost NUMERIC DEFAULT NULL,
    p_adjust_member_expectations BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_pool RECORD;
    v_next_name VARCHAR(255);
    v_next_category VARCHAR(255);
    v_next_billing_day INTEGER;
    v_next_cost NUMERIC(14, 2);
    v_cost_changed BOOLEAN := FALSE;
    v_remaining_cycles INTEGER;
    v_historical_total_cents BIGINT := 0;
    v_new_total_cents BIGINT := 0;
    v_members JSONB := '[]'::jsonb;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_pool FROM shared_pools WHERE id = p_pool_id AND user_id = v_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    IF p_name IS NOT NULL THEN
        v_next_name := NULLIF(TRIM(p_name), '');
        IF v_next_name IS NULL THEN
            RAISE EXCEPTION 'INVALID_NAME: Pool name cannot be empty' USING ERRCODE = '22023';
        END IF;
    ELSE
        v_next_name := v_pool.name;
    END IF;

    IF p_category IS NOT NULL THEN
        v_next_category := COALESCE(NULLIF(TRIM(p_category), ''), v_pool.category);
    ELSE
        v_next_category := v_pool.category;
    END IF;

    IF p_billing_day IS NOT NULL THEN
        IF p_billing_day < 1 OR p_billing_day > 31 THEN
            RAISE EXCEPTION 'INVALID_BILLING_DAY: Billing day must be between 1 and 31' USING ERRCODE = '22023';
        END IF;
        v_next_billing_day := p_billing_day;
    ELSE
        v_next_billing_day := v_pool.billing_day;
    END IF;

    IF p_new_cycle_cost IS NOT NULL THEN
        v_next_cost := ROUND(p_new_cycle_cost::numeric, 2);
        IF v_next_cost IS NULL OR v_next_cost <= 0.00 THEN
            RAISE EXCEPTION 'INVALID_AMOUNT: Cycle cost must be strictly positive' USING ERRCODE = '22023';
        END IF;
        v_cost_changed := (v_next_cost <> v_pool.total_cycle_cost);
        IF v_cost_changed AND v_pool.status = 'completed' THEN
            RAISE EXCEPTION 'POOL_COMPLETED: Cannot update cycle cost on a completed pool' USING ERRCODE = '22023';
        END IF;
    ELSE
        v_next_cost := v_pool.total_cycle_cost;
    END IF;

    UPDATE shared_pools
    SET name = v_next_name,
        category = v_next_category,
        billing_day = v_next_billing_day,
        total_cycle_cost = v_next_cost,
        updated_at = NOW()
    WHERE id = p_pool_id AND user_id = v_user_id
    RETURNING * INTO v_pool;

    v_remaining_cycles := GREATEST(0, v_pool.cycles_total - v_pool.cycles_completed);

    IF v_cost_changed AND COALESCE(p_adjust_member_expectations, TRUE) AND v_remaining_cycles > 0 THEN
        SELECT COALESCE(SUM(ROUND(cycle_cost * 100)::BIGINT), 0) INTO v_historical_total_cents
        FROM shared_pool_cycles WHERE pool_id = p_pool_id AND user_id = v_user_id;
        v_new_total_cents := v_historical_total_cents + (v_remaining_cycles * ROUND(v_next_cost * 100)::BIGINT);

        UPDATE shared_pool_members
        SET expected_amount = ROUND((v_new_total_cents::numeric * slots::numeric) / v_pool.total_members::numeric) / 100.0,
            updated_at = NOW()
        WHERE pool_id = p_pool_id AND user_id = v_user_id;
    END IF;

    SELECT COALESCE(jsonb_agg(to_jsonb(m) ORDER BY m.is_self DESC, m.created_at ASC), '[]'::jsonb)
    INTO v_members FROM shared_pool_members m WHERE m.pool_id = p_pool_id AND m.user_id = v_user_id;

    RETURN jsonb_build_object('success', true, 'pool', to_jsonb(v_pool), 'members', v_members);
END;
$$;

DROP FUNCTION IF EXISTS delete_shared_pool(UUID);

CREATE OR REPLACE FUNCTION delete_shared_pool(
    p_pool_id UUID,
    p_mode VARCHAR DEFAULT 'empty_only'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_mode VARCHAR(30);
    v_pool RECORD;
    v_has_active_data BOOLEAN := FALSE;
    v_active_tx_ids_json JSONB := '[]'::jsonb;
    v_billing_name TEXT;
    v_billing_kind TEXT;
    v_earliest_cycle_date DATE;
    v_total_cycle_cost NUMERIC(14, 2) := 0.00;
    v_in_settled_stmt BOOLEAN := FALSE;
    v_current_debt NUMERIC(14, 2);
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required' USING ERRCODE = '42501';
    END IF;

    v_mode := COALESCE(NULLIF(TRIM(p_mode), ''), 'empty_only');
    IF v_mode NOT IN ('empty_only', 'keep_history', 'reverse_all') THEN
        RAISE EXCEPTION 'INVALID_DELETE_MODE: Mode must be empty_only, keep_history, or reverse_all' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_pool FROM shared_pools WHERE id = p_pool_id AND user_id = v_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    PERFORM 1 FROM user_accounts
    WHERE user_id = v_user_id AND id IN (v_pool.holding_account_id, v_pool.billing_account_id)
    ORDER BY id ASC FOR UPDATE;

    SELECT COALESCE(jsonb_agg(id), '[]'::jsonb) INTO v_active_tx_ids_json
    FROM transactions WHERE user_id = v_user_id AND pool_id = p_pool_id AND deleted_at IS NULL;

    IF v_mode = 'empty_only' THEN
        v_has_active_data := (
            v_pool.cycles_completed > 0
            OR v_pool.friends_reserve_balance > 0
            OR v_pool.user_prefund_balance > 0
            OR EXISTS (SELECT 1 FROM shared_pool_cycles WHERE pool_id = p_pool_id AND user_id = v_user_id)
            OR EXISTS (SELECT 1 FROM shared_pool_members WHERE pool_id = p_pool_id AND user_id = v_user_id AND paid_amount > 0)
            OR EXISTS (SELECT 1 FROM transactions WHERE pool_id = p_pool_id AND user_id = v_user_id AND deleted_at IS NULL)
        );

        IF v_has_active_data THEN
            RAISE EXCEPTION 'POOL_NOT_EMPTY: Cannot delete a shared pool with recorded deposits, reserves, or active transactions.' USING ERRCODE = '22023';
        END IF;

        DELETE FROM shared_pool_cycles WHERE pool_id = p_pool_id AND user_id = v_user_id;
        DELETE FROM shared_pool_members WHERE pool_id = p_pool_id AND user_id = v_user_id;
        DELETE FROM shared_pool_operations WHERE pool_id = p_pool_id AND user_id = v_user_id;

        UPDATE transactions SET pool_id = NULL WHERE pool_id = p_pool_id AND user_id = v_user_id AND deleted_at IS NOT NULL;
        DELETE FROM shared_pools WHERE id = p_pool_id AND user_id = v_user_id;

        RETURN jsonb_build_object(
            'success', true, 'deleted_pool_id', p_pool_id, 'mode', v_mode,
            'deleted_tx_ids', '[]'::jsonb, 'detached_tx_ids', '[]'::jsonb
        );
    END IF;

    IF v_mode = 'keep_history' THEN
        DELETE FROM shared_pool_cycles WHERE pool_id = p_pool_id AND user_id = v_user_id;
        DELETE FROM shared_pool_members WHERE pool_id = p_pool_id AND user_id = v_user_id;
        DELETE FROM shared_pool_operations WHERE pool_id = p_pool_id AND user_id = v_user_id;

        UPDATE transactions SET pool_id = NULL WHERE pool_id = p_pool_id AND user_id = v_user_id;
        DELETE FROM shared_pools WHERE id = p_pool_id AND user_id = v_user_id;

        RETURN jsonb_build_object(
            'success', true, 'deleted_pool_id', p_pool_id, 'mode', v_mode,
            'deleted_tx_ids', '[]'::jsonb, 'detached_tx_ids', v_active_tx_ids_json
        );
    END IF;

    SELECT name, kind INTO v_billing_name, v_billing_kind
    FROM user_accounts WHERE id = v_pool.billing_account_id AND user_id = v_user_id;

    SELECT MIN(billing_date), COALESCE(SUM(cycle_cost), 0.00)
    INTO v_earliest_cycle_date, v_total_cycle_cost
    FROM shared_pool_cycles WHERE pool_id = p_pool_id AND user_id = v_user_id;

    IF v_billing_kind = 'credit_card' AND v_earliest_cycle_date IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM credit_card_statements s
            WHERE s.user_id = v_user_id AND s.account_id = v_pool.billing_account_id AND s.statement_date >= v_earliest_cycle_date
        ) INTO v_in_settled_stmt;

        IF v_in_settled_stmt THEN
            RAISE EXCEPTION 'POOL_IN_STATEMENT: Cannot reverse all transactions because a credit card statement closed on or after %. Choose "Delete Pool & Keep Transactions" instead.',
                v_earliest_cycle_date USING ERRCODE = '22023';
        END IF;

        SELECT
            - (
                COALESCE(u.opening_balance, 0.00)
                + COALESCE(SUM(CASE WHEN t.type = 'Income' AND (t.account_id = v_pool.billing_account_id OR (t.account_id IS NULL AND t.account = u.name)) AND t.status <> 'pending' THEN t.amount ELSE 0.00 END), 0.00)
                - COALESCE(SUM(CASE WHEN t.type = 'Expense' AND (t.account_id = v_pool.billing_account_id OR (t.account_id IS NULL AND t.account = u.name)) THEN t.amount ELSE 0.00 END), 0.00)
                + COALESCE(SUM(CASE WHEN t.type = 'Transfer' AND (t.to_account_id = v_pool.billing_account_id OR (t.to_account_id IS NULL AND t.to_account = u.name)) THEN t.amount ELSE 0.00 END), 0.00)
                - COALESCE(SUM(CASE WHEN t.type = 'Transfer' AND (t.account_id = v_pool.billing_account_id OR (t.account_id IS NULL AND t.account = u.name)) THEN t.amount ELSE 0.00 END), 0.00)
            ) INTO v_current_debt
        FROM user_accounts u
        LEFT JOIN transactions t
            ON (t.account_id = u.id OR t.to_account_id = u.id OR t.account = u.name OR t.to_account = u.name)
           AND t.user_id = v_user_id AND t.deleted_at IS NULL
        WHERE u.id = v_pool.billing_account_id AND u.user_id = v_user_id
        GROUP BY u.opening_balance, u.name;

        IF v_current_debt IS NOT NULL AND (v_current_debt - v_total_cycle_cost) < -0.01 THEN
            RAISE EXCEPTION 'REVERSE_REPAYMENT_CONFLICT: Cannot reverse pool cycles because "%" has already been repaid below the pool charges (current debt: %). Choose "Delete Pool & Keep Transactions" instead.',
                v_billing_name, v_current_debt USING ERRCODE = '22023';
        END IF;
    END IF;

    DELETE FROM shared_pool_cycles WHERE pool_id = p_pool_id AND user_id = v_user_id;
    DELETE FROM shared_pool_members WHERE pool_id = p_pool_id AND user_id = v_user_id;
    DELETE FROM shared_pool_operations WHERE pool_id = p_pool_id AND user_id = v_user_id;

    UPDATE transactions SET deleted_at = COALESCE(deleted_at, NOW()), pool_id = NULL WHERE pool_id = p_pool_id AND user_id = v_user_id;
    DELETE FROM shared_pools WHERE id = p_pool_id AND user_id = v_user_id;

    RETURN jsonb_build_object(
        'success', true, 'deleted_pool_id', p_pool_id, 'mode', v_mode,
        'deleted_tx_ids', v_active_tx_ids_json, 'detached_tx_ids', '[]'::jsonb
    );
END;
$$;

CREATE OR REPLACE FUNCTION clear_all_user_ledger_data()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_user_id UUID;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required' USING ERRCODE = '42501';
    END IF;

    DELETE FROM credit_card_payment_allocations WHERE user_id = v_user_id;
    DELETE FROM credit_card_payments WHERE user_id = v_user_id;
    DELETE FROM credit_card_cashback_records WHERE user_id = v_user_id;
    DELETE FROM credit_card_statements WHERE user_id = v_user_id;
    DELETE FROM shared_pool_cycles WHERE user_id = v_user_id;
    DELETE FROM shared_pool_members WHERE user_id = v_user_id;
    DELETE FROM shared_pool_operations WHERE user_id = v_user_id;
    DELETE FROM transactions WHERE user_id = v_user_id;
    DELETE FROM shared_pools WHERE user_id = v_user_id;

    RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION record_pool_member_payment(UUID, UUID, UUID, NUMERIC, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION record_pool_member_payment(UUID, UUID, UUID, NUMERIC, DATE, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION record_pool_self_prefund(UUID, UUID, UUID, NUMERIC, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION record_pool_self_prefund(UUID, UUID, UUID, NUMERIC, DATE, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION log_shared_pool_cycle(UUID, UUID, DATE, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION log_shared_pool_cycle(UUID, UUID, DATE, NUMERIC, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION undo_last_shared_pool_cycle(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION undo_last_shared_pool_cycle(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION update_shared_pool_cost(UUID, NUMERIC, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION update_shared_pool_cost(UUID, NUMERIC, BOOLEAN) TO authenticated, service_role;

REVOKE ALL ON FUNCTION update_shared_pool_settings(UUID, VARCHAR, VARCHAR, INTEGER, NUMERIC, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION update_shared_pool_settings(UUID, VARCHAR, VARCHAR, INTEGER, NUMERIC, BOOLEAN) TO authenticated, service_role;

REVOKE ALL ON FUNCTION delete_shared_pool(UUID, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION delete_shared_pool(UUID, VARCHAR) TO authenticated, service_role;

REVOKE ALL ON FUNCTION clear_all_user_ledger_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION clear_all_user_ledger_data() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

