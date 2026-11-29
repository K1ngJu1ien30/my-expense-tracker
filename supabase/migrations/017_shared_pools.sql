-- ============================================================================
-- Migration 017: Prepaid Shared Subscription Pools & Reserve Safeguards
-- Universal Expense Tracker — Release v3.6.0
-- ============================================================================
-- OBJECTIVES:
--   1. Create `shared_pools`, `shared_pool_members`, and `shared_pool_cycles`
--      tables with strict RLS (`auth.uid() = user_id`), composite FKs to
--      `user_accounts (id, user_id) ON DELETE RESTRICT`, and non-negative
--      reserve CHECK constraints.
--   2. Add minimal additive columns (`pool_id`, `pool_entry_type`) and partial
--      index to `public.transactions` while preserving Migration 014 keyset
--      pagination and Migration 015 delta-sync `updated_at` triggers.
--   3. Provide atomic, idempotent SECURITY DEFINER RPCs with deterministic row
--      locking (`FOR UPDATE`):
--        - `record_pool_member_payment`
--        - `record_pool_self_prefund`
--        - `log_shared_pool_cycle` (exact integer-cent split + final-cycle settle)
--        - `undo_last_shared_pool_cycle` (exact reserve restore + 013 debt guard)
--        - `update_shared_pool_cost` (mid-year price hike support)
--   4. Update `check_account_dependencies` so accounts linked to pools or
--      holding active pool reserves cannot be deleted accidentally.
--   5. Strictly revoke PUBLIC/anon EXECUTE privileges and grant only to
--      `authenticated, service_role` with `SET search_path = public, auth`.
--
-- DO NOT EXECUTE AUTOMATICALLY.
-- Review this script, then apply manually in the Supabase Dashboard SQL Editor:
--   Supabase Dashboard → SQL Editor → New Query → Paste → Run.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- SECTION 1: READ-ONLY PRE-FLIGHT INSPECTION QUERIES
-- ----------------------------------------------------------------------------
-- Run these read-only queries BEFORE executing Section 2–4:
--
-- A. Confirm `transactions` columns & existing indexes:
--   SELECT column_name, data_type, is_nullable
--   FROM information_schema.columns
--   WHERE table_schema = 'public'
--     AND table_name = 'transactions'
--     AND column_name IN ('id', 'user_id', 'account_id', 'to_account_id', 'deleted_at', 'updated_at', 'pool_id', 'pool_entry_type');
--
-- B. Confirm composite unique constraints on `user_accounts` and `transactions`:
--   SELECT conname, conrelid::regclass AS table_name
--   FROM pg_constraint
--   WHERE conname IN ('user_accounts_id_user_id_unique', 'transactions_id_user_id_unique');
--
-- C. Confirm existing `check_account_dependencies` & `delete_user_account` routines:
--   SELECT routine_name, security_type
--   FROM information_schema.routines
--   WHERE routine_schema = 'public'
--     AND routine_name IN ('check_account_dependencies', 'delete_user_account');
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- SECTION 2: ADDITIVE TABLES, COLUMNS, INDEXES & RLS
-- ----------------------------------------------------------------------------

-- 2a. `public.shared_pools`
CREATE TABLE IF NOT EXISTS public.shared_pools (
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
        REFERENCES public.user_accounts (id, user_id) ON DELETE RESTRICT,
    CONSTRAINT fk_shared_pools_billing_account FOREIGN KEY (billing_account_id, user_id)
        REFERENCES public.user_accounts (id, user_id) ON DELETE RESTRICT
);

ALTER TABLE public.shared_pools ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for shared_pools" ON public.shared_pools;
CREATE POLICY "Strict isolation for shared_pools" ON public.shared_pools
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_shared_pools_user_status
    ON public.shared_pools (user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shared_pools_user_holding
    ON public.shared_pools (user_id, holding_account_id);

CREATE INDEX IF NOT EXISTS idx_shared_pools_user_billing
    ON public.shared_pools (user_id, billing_account_id);

-- 2b. `public.shared_pool_members`
CREATE TABLE IF NOT EXISTS public.shared_pool_members (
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
        REFERENCES public.shared_pools (id, user_id) ON DELETE CASCADE,
    CONSTRAINT fk_shared_pool_members_tx FOREIGN KEY (transaction_id, user_id)
        REFERENCES public.transactions (id, user_id) ON DELETE RESTRICT
);

ALTER TABLE public.shared_pool_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for shared_pool_members" ON public.shared_pool_members;
CREATE POLICY "Strict isolation for shared_pool_members" ON public.shared_pool_members
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_shared_pool_members_user_pool
    ON public.shared_pool_members (user_id, pool_id);

-- 2c. `public.shared_pool_cycles`
CREATE TABLE IF NOT EXISTS public.shared_pool_cycles (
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
        REFERENCES public.shared_pools (id, user_id) ON DELETE CASCADE,
    CONSTRAINT fk_shared_pool_cycles_personal_tx FOREIGN KEY (personal_tx_id, user_id)
        REFERENCES public.transactions (id, user_id) ON DELETE RESTRICT,
    CONSTRAINT fk_shared_pool_cycles_drawdown_tx FOREIGN KEY (drawdown_tx_id, user_id)
        REFERENCES public.transactions (id, user_id) ON DELETE RESTRICT
);

ALTER TABLE public.shared_pool_cycles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Strict isolation for shared_pool_cycles" ON public.shared_pool_cycles;
CREATE POLICY "Strict isolation for shared_pool_cycles" ON public.shared_pool_cycles
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_shared_pool_cycles_user_pool
    ON public.shared_pool_cycles (user_id, pool_id, cycle_number DESC);

-- 2d. Extend `public.transactions` additively
ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS pool_id UUID DEFAULT NULL;

ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS pool_entry_type VARCHAR(30) DEFAULT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_transactions_pool_entry_type'
    ) THEN
        ALTER TABLE public.transactions
            ADD CONSTRAINT chk_transactions_pool_entry_type
            CHECK (
                pool_entry_type IS NULL
                OR pool_entry_type IN ('pool_deposit', 'pool_prefund', 'pool_drawdown', 'pool_personal_share')
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_transactions_shared_pool'
    ) THEN
        ALTER TABLE public.transactions
            ADD CONSTRAINT fk_transactions_shared_pool
            FOREIGN KEY (pool_id, user_id)
            REFERENCES public.shared_pools (id, user_id)
            ON DELETE RESTRICT;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_transactions_user_pool
    ON public.transactions (user_id, pool_id)
    WHERE pool_id IS NOT NULL AND deleted_at IS NULL;

-- ----------------------------------------------------------------------------
-- SECTION 3: ATOMIC SECURITY DEFINER RPCs
-- ----------------------------------------------------------------------------

-- 3a. record_pool_member_payment
CREATE OR REPLACE FUNCTION public.record_pool_member_payment(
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
SET search_path = public, auth
AS $$
DECLARE
    v_user_id UUID;
    v_existing_tx RECORD;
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

    -- Idempotency check
    SELECT * INTO v_existing_tx
    FROM public.transactions
    WHERE id = p_operation_id AND user_id = v_user_id;

    IF FOUND THEN
        SELECT * INTO v_pool FROM public.shared_pools WHERE id = p_pool_id AND user_id = v_user_id;
        SELECT * INTO v_member FROM public.shared_pool_members WHERE id = p_member_id AND user_id = v_user_id;
        RETURN jsonb_build_object(
            'success', true,
            'already_processed', true,
            'pool', to_jsonb(v_pool),
            'member', to_jsonb(v_member),
            'transaction', to_jsonb(v_existing_tx)
        );
    END IF;

    v_amount := ROUND(p_amount::numeric, 2);
    IF v_amount IS NULL OR v_amount <= 0.00 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: Member deposit must be strictly positive' USING ERRCODE = '22023';
    END IF;

    -- Lock pool row
    SELECT * INTO v_pool
    FROM public.shared_pools
    WHERE id = p_pool_id AND user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    IF v_pool.status = 'completed' THEN
        RAISE EXCEPTION 'POOL_COMPLETED: Cannot record deposits on a completed pool' USING ERRCODE = '22023';
    END IF;

    -- Lock holding account row
    SELECT name, kind INTO v_holding_name, v_holding_kind
    FROM public.user_accounts
    WHERE id = v_pool.holding_account_id
      AND user_id = v_user_id
      AND COALESCE(is_archived, FALSE) = FALSE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_HOLDING_ACCOUNT: Holding account not found or archived' USING ERRCODE = '22023';
    END IF;

    IF v_holding_kind IN ('credit_card', 'investment') THEN
        RAISE EXCEPTION 'INVALID_HOLDING_ACCOUNT: Holding account must be a liquid cash/bank/ewallet/savings account' USING ERRCODE = '22023';
    END IF;

    -- Lock member row
    SELECT * INTO v_member
    FROM public.shared_pool_members
    WHERE id = p_member_id AND pool_id = p_pool_id AND user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'MEMBER_NOT_FOUND: Pool member not found' USING ERRCODE = '22023';
    END IF;

    IF v_member.is_self THEN
        RAISE EXCEPTION 'INVALID_MEMBER: Use record_pool_self_prefund for self contributions' USING ERRCODE = '22023';
    END IF;

    v_pay_ts := COALESCE(p_payment_date, CURRENT_DATE)::timestamptz;
    v_tx_note := COALESCE(
        NULLIF(TRIM(p_note), ''),
        v_pool.name || ' — ' || v_member.member_name || ' upfront deposit'
    );

    INSERT INTO public.transactions (
        id, user_id, type, amount, category,
        account, account_id, date, note, status,
        pool_id, pool_entry_type, created_at
    ) VALUES (
        p_operation_id, v_user_id, 'Income', v_amount, 'Shared Pool',
        v_holding_name, v_pool.holding_account_id, v_pay_ts, v_tx_note, 'cleared',
        p_pool_id, 'pool_deposit', NOW()
    )
    RETURNING * INTO v_new_tx;

    UPDATE public.shared_pool_members
    SET paid_amount = ROUND((paid_amount + v_amount)::numeric, 2),
        paid_at = COALESCE(paid_at, NOW()),
        transaction_id = p_operation_id,
        updated_at = NOW()
    WHERE id = p_member_id AND user_id = v_user_id
    RETURNING * INTO v_member;

    -- Check whether all required members are now funded
    SELECT NOT EXISTS (
        SELECT 1
        FROM public.shared_pool_members m
        WHERE m.pool_id = p_pool_id
          AND m.user_id = v_user_id
          AND (m.is_self = FALSE OR v_pool.funding_mode = 'full_prefund')
          AND m.paid_amount < (m.expected_amount - 0.005)
    ) INTO v_all_funded;

    UPDATE public.shared_pools
    SET friends_reserve_balance = ROUND((friends_reserve_balance + v_amount)::numeric, 2),
        status = CASE
            WHEN status = 'collecting' AND v_all_funded THEN 'active'
            ELSE status
        END,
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

-- 3b. record_pool_self_prefund
CREATE OR REPLACE FUNCTION public.record_pool_self_prefund(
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
SET search_path = public, auth
AS $$
DECLARE
    v_user_id UUID;
    v_existing_tx RECORD;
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

    -- Idempotency check (for external transfer prefunds)
    SELECT * INTO v_existing_tx
    FROM public.transactions
    WHERE id = p_operation_id AND user_id = v_user_id;

    IF FOUND THEN
        SELECT * INTO v_pool FROM public.shared_pools WHERE id = p_pool_id AND user_id = v_user_id;
        SELECT * INTO v_member FROM public.shared_pool_members WHERE pool_id = p_pool_id AND user_id = v_user_id AND is_self = TRUE LIMIT 1;
        RETURN jsonb_build_object(
            'success', true,
            'already_processed', true,
            'pool', to_jsonb(v_pool),
            'member', to_jsonb(v_member),
            'transaction', to_jsonb(v_existing_tx)
        );
    END IF;

    v_amount := ROUND(p_amount::numeric, 2);
    IF v_amount IS NULL OR v_amount <= 0.00 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: Prefund amount must be strictly positive' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_pool
    FROM public.shared_pools
    WHERE id = p_pool_id AND user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    IF v_pool.status = 'completed' THEN
        RAISE EXCEPTION 'POOL_COMPLETED: Cannot prefund a completed pool' USING ERRCODE = '22023';
    END IF;

    -- Deterministic lock ordering on involved accounts
    PERFORM 1 FROM public.user_accounts
    WHERE user_id = v_user_id
      AND id IN (p_source_account_id, v_pool.holding_account_id)
    ORDER BY id ASC
    FOR UPDATE;

    SELECT name, kind, COALESCE(currency_code, 'RM')
    INTO v_source_name, v_source_kind, v_source_currency
    FROM public.user_accounts
    WHERE id = p_source_account_id
      AND user_id = v_user_id
      AND COALESCE(is_archived, FALSE) = FALSE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_SOURCE_ACCOUNT: Source account not found or archived' USING ERRCODE = '22023';
    END IF;

    IF v_source_kind IN ('credit_card', 'investment') THEN
        RAISE EXCEPTION 'INVALID_SOURCE_ACCOUNT: Source account must be a liquid cash/bank/ewallet/savings account' USING ERRCODE = '22023';
    END IF;

    SELECT name, kind, COALESCE(currency_code, 'RM')
    INTO v_holding_name, v_holding_kind, v_holding_currency
    FROM public.user_accounts
    WHERE id = v_pool.holding_account_id
      AND user_id = v_user_id
      AND COALESCE(is_archived, FALSE) = FALSE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_HOLDING_ACCOUNT: Holding account not found or archived' USING ERRCODE = '22023';
    END IF;

    IF UPPER(v_source_currency) <> UPPER(v_holding_currency) THEN
        RAISE EXCEPTION 'CURRENCY_MISMATCH: Source account currency (%) must match holding account currency (%).',
            v_source_currency, v_holding_currency USING ERRCODE = '22023';
    END IF;

    -- Lock self member row if present
    SELECT * INTO v_member
    FROM public.shared_pool_members
    WHERE pool_id = p_pool_id AND user_id = v_user_id AND is_self = TRUE
    LIMIT 1
    FOR UPDATE;

    -- Same-account earmark guard: idempotency when already earmarked via member row
    IF p_source_account_id = v_pool.holding_account_id AND FOUND AND v_member.transaction_id = p_operation_id THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_processed', true,
            'pool', to_jsonb(v_pool),
            'member', to_jsonb(v_member),
            'transaction', NULL
        );
    END IF;

    v_pay_ts := COALESCE(p_payment_date, CURRENT_DATE)::timestamptz;
    v_tx_note := COALESCE(NULLIF(TRIM(p_note), ''), v_pool.name || ' — My prefund');

    IF p_source_account_id <> v_pool.holding_account_id THEN
        INSERT INTO public.transactions (
            id, user_id, type, amount, category,
            account, account_id, to_account, to_account_id,
            date, note, status, pool_id, pool_entry_type, created_at
        ) VALUES (
            p_operation_id, v_user_id, 'Transfer', v_amount, 'Transfer',
            v_source_name, p_source_account_id, v_holding_name, v_pool.holding_account_id,
            v_pay_ts, v_tx_note, 'cleared', p_pool_id, 'pool_prefund', NOW()
        )
        RETURNING * INTO v_inserted_tx;

        v_new_tx := to_jsonb(v_inserted_tx);
    END IF;

    IF v_member.id IS NOT NULL THEN
        UPDATE public.shared_pool_members
        SET paid_amount = ROUND((paid_amount + v_amount)::numeric, 2),
            paid_at = COALESCE(paid_at, NOW()),
            transaction_id = CASE
                WHEN p_source_account_id <> v_pool.holding_account_id THEN p_operation_id
                ELSE transaction_id
            END,
            updated_at = NOW()
        WHERE id = v_member.id AND user_id = v_user_id
        RETURNING * INTO v_member;
    END IF;

    SELECT NOT EXISTS (
        SELECT 1
        FROM public.shared_pool_members m
        WHERE m.pool_id = p_pool_id
          AND m.user_id = v_user_id
          AND (m.is_self = FALSE OR v_pool.funding_mode = 'full_prefund')
          AND m.paid_amount < (m.expected_amount - 0.005)
    ) INTO v_all_funded;

    UPDATE public.shared_pools
    SET user_prefund_balance = ROUND((user_prefund_balance + v_amount)::numeric, 2),
        status = CASE
            WHEN status = 'collecting' AND v_all_funded THEN 'active'
            ELSE status
        END,
        updated_at = NOW()
    WHERE id = p_pool_id AND user_id = v_user_id
    RETURNING * INTO v_pool;

    RETURN jsonb_build_object(
        'success', true,
        'already_processed', false,
        'pool', to_jsonb(v_pool),
        'member', to_jsonb(v_member),
        'transaction', v_new_tx
    );
END;
$$;

-- 3c. log_shared_pool_cycle
CREATE OR REPLACE FUNCTION public.log_shared_pool_cycle(
    p_operation_id UUID,
    p_pool_id UUID,
    p_billing_date DATE DEFAULT CURRENT_DATE,
    p_override_cost NUMERIC DEFAULT NULL,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_user_id UUID;
    v_existing_cycle RECORD;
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

    -- Idempotency check
    SELECT * INTO v_existing_cycle
    FROM public.shared_pool_cycles
    WHERE id = p_operation_id AND user_id = v_user_id;

    IF FOUND THEN
        SELECT * INTO v_pool FROM public.shared_pools WHERE id = p_pool_id AND user_id = v_user_id;
        SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO v_txs
        FROM public.transactions t
        WHERE t.user_id = v_user_id
          AND t.id IN (v_existing_cycle.personal_tx_id, v_existing_cycle.drawdown_tx_id)
          AND t.deleted_at IS NULL;

        RETURN jsonb_build_object(
            'success', true,
            'already_processed', true,
            'pool', to_jsonb(v_pool),
            'cycle', to_jsonb(v_existing_cycle),
            'transactions', v_txs
        );
    END IF;

    -- Lock pool row
    SELECT * INTO v_pool
    FROM public.shared_pools
    WHERE id = p_pool_id AND user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    IF v_pool.status = 'completed' OR v_pool.cycles_completed >= v_pool.cycles_total THEN
        RAISE EXCEPTION 'POOL_COMPLETED: All % cycles for this pool have already been logged.', v_pool.cycles_total
            USING ERRCODE = '22023';
    END IF;

    -- Lock billing account row
    SELECT name, kind INTO v_billing_name, v_billing_kind
    FROM public.user_accounts
    WHERE id = v_pool.billing_account_id
      AND user_id = v_user_id
      AND COALESCE(is_archived, FALSE) = FALSE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_BILLING_ACCOUNT: Billing account not found or archived' USING ERRCODE = '22023';
    END IF;

    v_cc_tx_type := CASE WHEN v_billing_kind = 'credit_card' THEN 'purchase' ELSE NULL END;

    v_cycle_num := v_pool.cycles_completed + 1;
    v_cycle_cost := ROUND(COALESCE(p_override_cost, v_pool.total_cycle_cost)::numeric, 2);
    IF v_cycle_cost IS NULL OR v_cycle_cost <= 0.00 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: Cycle cost must be strictly positive' USING ERRCODE = '22023';
    END IF;

    -- Exact integer-cent cumulative floor split (matches TypeScript engine)
    v_cycle_cents := ROUND(v_cycle_cost * 100)::BIGINT;
    v_prev_cum_user := ((v_cycle_num - 1) * v_cycle_cents * v_pool.user_slots) / v_pool.total_members;
    v_curr_cum_user := (v_cycle_num * v_cycle_cents * v_pool.user_slots) / v_pool.total_members;
    v_user_share_cents := v_curr_cum_user - v_prev_cum_user;
    v_friends_share_cents := v_cycle_cents - v_user_share_cents;

    v_friends_reserve_cents := ROUND(v_pool.friends_reserve_balance * 100)::BIGINT;
    v_user_prefund_cents := ROUND(v_pool.user_prefund_balance * 100)::BIGINT;
    v_dust_tolerance := GREATEST(5, v_pool.total_members)::BIGINT;

    -- Final cycle auto-settle for half-sen / repeating-decimal dust
    IF v_cycle_num = v_pool.cycles_total
       AND ABS(v_friends_reserve_cents - v_friends_share_cents) <= v_dust_tolerance THEN
        v_friends_share_cents := LEAST(v_cycle_cents, GREATEST(0::BIGINT, v_friends_reserve_cents));
        v_user_share_cents := v_cycle_cents - v_friends_share_cents;
    END IF;

    -- Clamp reserve deductions so reserve balances never go negative
    v_friends_deduct_cents := LEAST(v_friends_share_cents, v_friends_reserve_cents);
    v_actual_user_cents := v_cycle_cents - v_friends_deduct_cents;
    v_user_prefund_deduct_cents := LEAST(v_actual_user_cents, v_user_prefund_cents);

    IF v_cycle_num = v_pool.cycles_total
       AND ABS(v_user_prefund_cents - v_user_prefund_deduct_cents) <= v_dust_tolerance THEN
        v_user_prefund_deduct_cents := LEAST(v_actual_user_cents, v_user_prefund_cents);
        -- Also settle tiny remaining user prefund dust if within tolerance
        IF (v_user_prefund_cents - v_user_prefund_deduct_cents) <= v_dust_tolerance THEN
            v_user_prefund_deduct_cents := v_user_prefund_cents;
        END IF;
    END IF;

    v_bill_date := COALESCE(p_billing_date, CURRENT_DATE);
    v_bill_ts := v_bill_date::timestamptz;
    v_custom_note := NULLIF(TRIM(p_note), '');

    -- Transaction 1: User's personal expense share (counts in Expenses, Analytics & Velocity)
    IF v_actual_user_cents > 0 THEN
        v_personal_tx_id := uuid_generate_v4();
        INSERT INTO public.transactions (
            id, user_id, type, amount, category,
            account, account_id, date, note, status,
            exclude_from_velocity, credit_card_tx_type,
            pool_id, pool_entry_type, created_at
        ) VALUES (
            v_personal_tx_id, v_user_id, 'Expense',
            (v_actual_user_cents::numeric / 100.0), v_pool.category,
            v_billing_name, v_pool.billing_account_id, v_bill_ts,
            COALESCE(
                v_custom_note,
                v_pool.name || ' — Cycle ' || v_cycle_num || '/' || v_pool.cycles_total || ' (My share)'
            ),
            'cleared', FALSE, v_cc_tx_type,
            p_pool_id, 'pool_personal_share', NOW()
        )
        RETURNING * INTO v_personal_tx;

        v_txs := v_txs || jsonb_build_array(to_jsonb(v_personal_tx));
    END IF;

    -- Transaction 2: Friends' pool drawdown (real card liability, excluded from Personal Expenses & Velocity)
    IF v_friends_deduct_cents > 0 THEN
        v_drawdown_tx_id := uuid_generate_v4();
        INSERT INTO public.transactions (
            id, user_id, type, amount, category,
            account, account_id, date, note, status,
            exclude_from_velocity, credit_card_tx_type,
            pool_id, pool_entry_type, created_at
        ) VALUES (
            v_drawdown_tx_id, v_user_id, 'Expense',
            (v_friends_deduct_cents::numeric / 100.0), v_pool.category,
            v_billing_name, v_pool.billing_account_id, v_bill_ts,
            COALESCE(
                v_custom_note,
                v_pool.name || ' — Cycle ' || v_cycle_num || '/' || v_pool.cycles_total || ' (Friends'' share · Pool Drawdown)'
            ),
            'cleared', TRUE, v_cc_tx_type,
            p_pool_id, 'pool_drawdown', NOW()
        )
        RETURNING * INTO v_drawdown_tx;

        v_txs := v_txs || jsonb_build_array(to_jsonb(v_drawdown_tx));
    END IF;

    INSERT INTO public.shared_pool_cycles (
        id, pool_id, user_id, cycle_number, billing_date,
        cycle_cost, user_share, friends_share,
        friends_reserve_deducted, user_prefund_deducted,
        personal_tx_id, drawdown_tx_id, created_at
    ) VALUES (
        p_operation_id, p_pool_id, v_user_id, v_cycle_num, v_bill_date,
        v_cycle_cost,
        (v_actual_user_cents::numeric / 100.0),
        (v_friends_deduct_cents::numeric / 100.0),
        (v_friends_deduct_cents::numeric / 100.0),
        (v_user_prefund_deduct_cents::numeric / 100.0),
        v_personal_tx_id, v_drawdown_tx_id, NOW()
    )
    RETURNING * INTO v_cycle;

    UPDATE public.shared_pools
    SET cycles_completed = v_cycle_num,
        friends_reserve_balance = ((v_friends_reserve_cents - v_friends_deduct_cents)::numeric / 100.0),
        user_prefund_balance = ((v_user_prefund_cents - v_user_prefund_deduct_cents)::numeric / 100.0),
        last_billed_at = NOW(),
        status = CASE
            WHEN v_cycle_num >= cycles_total THEN 'completed'
            ELSE 'active'
        END,
        updated_at = NOW()
    WHERE id = p_pool_id AND user_id = v_user_id
    RETURNING * INTO v_pool;

    RETURN jsonb_build_object(
        'success', true,
        'already_processed', false,
        'pool', to_jsonb(v_pool),
        'cycle', to_jsonb(v_cycle),
        'transactions', v_txs
    );
END;
$$;

-- 3d. undo_last_shared_pool_cycle
CREATE OR REPLACE FUNCTION public.undo_last_shared_pool_cycle(
    p_pool_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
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
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_pool
    FROM public.shared_pools
    WHERE id = p_pool_id AND user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    SELECT name, kind INTO v_billing_name, v_billing_kind
    FROM public.user_accounts
    WHERE id = v_pool.billing_account_id AND user_id = v_user_id
    FOR UPDATE;

    SELECT * INTO v_cycle
    FROM public.shared_pool_cycles
    WHERE pool_id = p_pool_id AND user_id = v_user_id
    ORDER BY cycle_number DESC
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'NO_CYCLES_TO_UNDO: No logged cycles exist to undo for this pool.' USING ERRCODE = '22023';
    END IF;

    -- Safeguard 1: Check if cycle transactions are linked to a settled credit card statement
    SELECT EXISTS (
        SELECT 1
        FROM public.transactions t
        JOIN public.credit_card_statements s
          ON s.id = t.statement_id AND s.user_id = v_user_id
        WHERE t.user_id = v_user_id
          AND t.id IN (v_cycle.personal_tx_id, v_cycle.drawdown_tx_id)
          AND s.is_settled = TRUE
    ) INTO v_in_settled_stmt;

    IF v_in_settled_stmt THEN
        RAISE EXCEPTION 'CYCLE_IN_SETTLED_STATEMENT: Cannot undo Cycle % because it belongs to an already settled credit card statement.',
            v_cycle.cycle_number USING ERRCODE = '22023';
    END IF;

    -- Safeguard 2 (013 compatibility): Ensure removing this cycle does not push a credit card into negative debt / overpaid state
    IF v_billing_kind = 'credit_card' THEN
        SELECT
            - (
                COALESCE(u.opening_balance, 0.00)
                + COALESCE(SUM(CASE
                    WHEN t.type = 'Income' AND (t.account_id = v_pool.billing_account_id OR (t.account_id IS NULL AND t.account = u.name)) AND t.status <> 'pending' THEN t.amount
                    ELSE 0.00 END), 0.00)
                - COALESCE(SUM(CASE
                    WHEN t.type = 'Expense' AND (t.account_id = v_pool.billing_account_id OR (t.account_id IS NULL AND t.account = u.name)) THEN t.amount
                    ELSE 0.00 END), 0.00)
                + COALESCE(SUM(CASE
                    WHEN t.type = 'Transfer' AND (t.to_account_id = v_pool.billing_account_id OR (t.to_account_id IS NULL AND t.to_account = u.name)) THEN t.amount
                    ELSE 0.00 END), 0.00)
                - COALESCE(SUM(CASE
                    WHEN t.type = 'Transfer' AND (t.account_id = v_pool.billing_account_id OR (t.account_id IS NULL AND t.account = u.name)) THEN t.amount
                    ELSE 0.00 END), 0.00)
            ) INTO v_current_debt
        FROM public.user_accounts u
        LEFT JOIN public.transactions t
            ON (t.account_id = u.id OR t.to_account_id = u.id OR t.account = u.name OR t.to_account = u.name)
           AND t.user_id = v_user_id
           AND t.deleted_at IS NULL
        WHERE u.id = v_pool.billing_account_id AND u.user_id = v_user_id
        GROUP BY u.opening_balance, u.name;

        IF v_current_debt IS NOT NULL AND (v_current_debt - v_cycle.cycle_cost) < -0.01 THEN
            RAISE EXCEPTION 'UNDO_REPAYMENT_CONFLICT: Cannot undo Cycle % because "%" has already been repaid below this cycle amount (current debt: %).',
                v_cycle.cycle_number, v_billing_name, v_current_debt USING ERRCODE = '22023';
        END IF;
    END IF;

    IF v_cycle.personal_tx_id IS NOT NULL THEN
        v_deleted_tx_ids := array_append(v_deleted_tx_ids, v_cycle.personal_tx_id);
    END IF;
    IF v_cycle.drawdown_tx_id IS NOT NULL THEN
        v_deleted_tx_ids := array_append(v_deleted_tx_ids, v_cycle.drawdown_tx_id);
    END IF;

    DELETE FROM public.shared_pool_cycles
    WHERE id = v_cycle.id AND user_id = v_user_id;

    IF array_length(v_deleted_tx_ids, 1) > 0 THEN
        UPDATE public.transactions
        SET deleted_at = NOW()
        WHERE user_id = v_user_id
          AND id = ANY(v_deleted_tx_ids)
          AND deleted_at IS NULL;
    END IF;

    SELECT MAX(created_at) INTO v_prev_billed
    FROM public.shared_pool_cycles
    WHERE pool_id = p_pool_id AND user_id = v_user_id;

    v_new_cycles_completed := GREATEST(0, v_pool.cycles_completed - 1);
    v_new_friends_reserve := ROUND((v_pool.friends_reserve_balance + v_cycle.friends_reserve_deducted)::numeric, 2);
    v_new_user_prefund := ROUND((v_pool.user_prefund_balance + v_cycle.user_prefund_deducted)::numeric, 2);

    UPDATE public.shared_pools
    SET cycles_completed = v_new_cycles_completed,
        friends_reserve_balance = v_new_friends_reserve,
        user_prefund_balance = v_new_user_prefund,
        last_billed_at = v_prev_billed,
        status = CASE
            WHEN v_new_cycles_completed = 0 AND v_new_friends_reserve = 0 AND v_new_user_prefund = 0 THEN 'collecting'
            ELSE 'active'
        END,
        updated_at = NOW()
    WHERE id = p_pool_id AND user_id = v_user_id
    RETURNING * INTO v_pool;

    RETURN jsonb_build_object(
        'success', true,
        'undone_cycle_id', v_cycle.id,
        'undone_cycle_number', v_cycle.cycle_number,
        'deleted_tx_ids', to_jsonb(v_deleted_tx_ids),
        'pool', to_jsonb(v_pool)
    );
END;
$$;

-- 3e. update_shared_pool_cost (Mid-year price hike support)
CREATE OR REPLACE FUNCTION public.update_shared_pool_cost(
    p_pool_id UUID,
    p_new_cycle_cost NUMERIC,
    p_adjust_member_expectations BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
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

    SELECT * INTO v_pool
    FROM public.shared_pools
    WHERE id = p_pool_id AND user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    UPDATE public.shared_pools
    SET total_cycle_cost = v_new_cost,
        updated_at = NOW()
    WHERE id = p_pool_id AND user_id = v_user_id
    RETURNING * INTO v_pool;

    v_remaining_cycles := GREATEST(0, v_pool.cycles_total - v_pool.cycles_completed);

    IF p_adjust_member_expectations AND v_remaining_cycles > 0 THEN
        SELECT COALESCE(SUM(ROUND(cycle_cost * 100)::BIGINT), 0)
        INTO v_historical_total_cents
        FROM public.shared_pool_cycles
        WHERE pool_id = p_pool_id AND user_id = v_user_id;

        v_new_total_cents := v_historical_total_cents + (v_remaining_cycles * ROUND(v_new_cost * 100)::BIGINT);

        UPDATE public.shared_pool_members
        SET expected_amount = ROUND((v_new_total_cents::numeric * slots::numeric) / v_pool.total_members::numeric) / 100.0,
            updated_at = NOW()
        WHERE pool_id = p_pool_id AND user_id = v_user_id;
    END IF;

    SELECT COALESCE(jsonb_agg(to_jsonb(m) ORDER BY m.is_self DESC, m.created_at ASC), '[]'::jsonb)
    INTO v_members
    FROM public.shared_pool_members m
    WHERE m.pool_id = p_pool_id AND m.user_id = v_user_id;

    RETURN jsonb_build_object(
        'success', true,
        'pool', to_jsonb(v_pool),
        'members', v_members
    );
END;
$$;

-- 3f. Update check_account_dependencies to guard accounts linked to Shared Pools / active reserves
CREATE OR REPLACE FUNCTION public.check_account_dependencies(
    p_account_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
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
    FROM public.user_accounts
    WHERE id = p_account_id AND user_id = v_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: Account does not exist or is not owned by user'
            USING ERRCODE = '22023';
    END IF;

    SELECT COUNT(*) INTO v_tx_count
    FROM public.transactions
    WHERE user_id = v_user_id
      AND (account_id = p_account_id OR to_account_id = p_account_id OR account = v_acc_name OR to_account = v_acc_name);

    SELECT COUNT(*) INTO v_stmt_count
    FROM public.credit_card_statements
    WHERE user_id = v_user_id AND account_id = p_account_id;

    SELECT COUNT(*) INTO v_pay_count
    FROM public.credit_card_payments
    WHERE user_id = v_user_id AND (account_id = p_account_id OR source_account_id = p_account_id);

    SELECT COUNT(*) INTO v_sub_count
    FROM public.subscriptions
    WHERE user_id = v_user_id AND (source_account_id = p_account_id OR source_account = v_acc_name);

    SELECT COUNT(*) INTO v_cb_count
    FROM public.credit_card_cashback_records
    WHERE user_id = v_user_id AND (account_id = p_account_id OR destination_account_id = p_account_id);

    SELECT COUNT(*) INTO v_pool_count
    FROM public.shared_pools
    WHERE user_id = v_user_id AND (holding_account_id = p_account_id OR billing_account_id = p_account_id);

    SELECT COALESCE(SUM(friends_reserve_balance + user_prefund_balance), 0.00) INTO v_active_pool_reserve
    FROM public.shared_pools
    WHERE user_id = v_user_id
      AND holding_account_id = p_account_id
      AND status <> 'completed';

    v_has_dependencies := (
        v_tx_count > 0
        OR v_stmt_count > 0
        OR v_pay_count > 0
        OR v_sub_count > 0
        OR v_cb_count > 0
        OR v_pool_count > 0
        OR v_active_pool_reserve > 0.00
    );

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
-- SECTION 4: PERMISSION HARDENING
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.record_pool_member_payment(UUID, UUID, UUID, NUMERIC, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_pool_member_payment(UUID, UUID, UUID, NUMERIC, DATE, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_pool_self_prefund(UUID, UUID, UUID, NUMERIC, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_pool_self_prefund(UUID, UUID, UUID, NUMERIC, DATE, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.log_shared_pool_cycle(UUID, UUID, DATE, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_shared_pool_cycle(UUID, UUID, DATE, NUMERIC, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.undo_last_shared_pool_cycle(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.undo_last_shared_pool_cycle(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.update_shared_pool_cost(UUID, NUMERIC, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_shared_pool_cost(UUID, NUMERIC, BOOLEAN) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.check_account_dependencies(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_account_dependencies(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- SECTION 5: POST-MIGRATION VERIFICATION QUERIES
-- ----------------------------------------------------------------------------
-- A. Verify new tables have RLS enabled:
--   SELECT tablename, rowsecurity
--   FROM pg_tables
--   WHERE schemaname = 'public'
--     AND tablename IN ('shared_pools', 'shared_pool_members', 'shared_pool_cycles');
--
-- B. Verify transactions additive columns and partial index:
--   SELECT column_name, data_type
--   FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name = 'transactions'
--     AND column_name IN ('pool_id', 'pool_entry_type');
--
--   SELECT indexname FROM pg_indexes
--   WHERE schemaname = 'public' AND tablename = 'transactions' AND indexname = 'idx_transactions_user_pool';
--
-- C. Verify RPC permissions (0 rows for anon/PUBLIC, authenticated/service_role present):
--   SELECT routine_name, grantee, privilege_type
--   FROM information_schema.routine_privileges
--   WHERE routine_schema = 'public'
--     AND routine_name IN (
--       'record_pool_member_payment',
--       'record_pool_self_prefund',
--       'log_shared_pool_cycle',
--       'undo_last_shared_pool_cycle',
--       'update_shared_pool_cost',
--       'check_account_dependencies'
--     )
--   ORDER BY routine_name, grantee;
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- SECTION 6: SAFE ROLLBACK SCRIPT (Execute only if reverting Migration 017)
-- ----------------------------------------------------------------------------
--   DROP FUNCTION IF EXISTS public.update_shared_pool_cost(UUID, NUMERIC, BOOLEAN);
--   DROP FUNCTION IF EXISTS public.undo_last_shared_pool_cycle(UUID);
--   DROP FUNCTION IF EXISTS public.log_shared_pool_cycle(UUID, UUID, DATE, NUMERIC, TEXT);
--   DROP FUNCTION IF EXISTS public.record_pool_self_prefund(UUID, UUID, UUID, NUMERIC, DATE, TEXT);
--   DROP FUNCTION IF EXISTS public.record_pool_member_payment(UUID, UUID, UUID, NUMERIC, DATE, TEXT);
--   DROP INDEX IF EXISTS public.idx_transactions_user_pool;
--   ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS fk_transactions_shared_pool;
--   ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS chk_transactions_pool_entry_type;
--   ALTER TABLE public.transactions DROP COLUMN IF EXISTS pool_entry_type;
--   ALTER TABLE public.transactions DROP COLUMN IF EXISTS pool_id;
--   DROP TABLE IF EXISTS public.shared_pool_cycles;
--   DROP TABLE IF EXISTS public.shared_pool_members;
--   DROP TABLE IF EXISTS public.shared_pools;
--   -- Then re-run check_account_dependencies from Migration 010/012.
-- ----------------------------------------------------------------------------
