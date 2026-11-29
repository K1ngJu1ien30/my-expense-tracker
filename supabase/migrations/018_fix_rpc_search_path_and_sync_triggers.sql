-- ============================================================================
-- Migration 018: Fix RPC `search_path`, UUID Generation & Transactions Sync Trigger
-- Universal Expense Tracker — Release v4.0.1
-- ============================================================================
-- OBJECTIVES:
--   1. Ensure `public.transactions.updated_at` has `DEFAULT NOW()`, `NOT NULL`,
--      a deterministic backfill for any NULL rows, and a `BEFORE INSERT OR UPDATE`
--      trigger (`trg_transactions_set_updated_at`) so RPC inserts (e.g.,
--      `record_credit_card_repayment`, `post_credit_card_cashback`,
--      `log_shared_pool_cycle`) and direct inserts/updates always receive a
--      server-assigned `updated_at = NOW()` for cross-device delta sync.
--   2. Update `SET search_path = public, auth, extensions` and switch internal
--      UUID generation to built-in `gen_random_uuid()` on:
--        - `public.record_credit_card_repayment`
--        - `public.post_credit_card_cashback`
--        - `public.log_shared_pool_cycle`
--      so Supabase environments where `uuid-ossp` lives in `extensions` never
--      fail with `42883: function uuid_generate_v4() does not exist`.
--   3. Align `SET search_path = public, auth, extensions` on all remaining
--      `SECURITY DEFINER` RPCs in `public`.
--   4. Trigger `NOTIFY pgrst, 'reload schema';` to refresh PostgREST's RPC cache.
--
-- DO NOT EXECUTE AUTOMATICALLY.
-- Review this script, then apply manually in the Supabase Dashboard SQL Editor:
--   Supabase Dashboard → SQL Editor → New Query → Paste → Run.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- SECTION 1: READ-ONLY PRE-FLIGHT INSPECTION QUERIES
-- ----------------------------------------------------------------------------
-- Run before applying to inspect current column defaults, triggers & search_path:
--
-- A. Inspect `public.transactions.updated_at` column definition & NULL count:
--   SELECT column_name, data_type, column_default, is_nullable
--   FROM information_schema.columns
--   WHERE table_schema = 'public'
--     AND table_name = 'transactions'
--     AND column_name = 'updated_at';
--
--   SELECT COUNT(*) AS null_updated_at_rows
--   FROM public.transactions
--   WHERE updated_at IS NULL;
--
-- B. Inspect existing triggers on `public.transactions`:
--   SELECT trigger_name, event_manipulation, action_timing
--   FROM information_schema.triggers
--   WHERE event_object_schema = 'public'
--     AND event_object_table = 'transactions';
--
-- C. Inspect `proconfig` (search_path) on `SECURITY DEFINER` RPCs in `public`:
--   SELECT proname, oid::regprocedure AS signature, prosecdef, proconfig
--   FROM pg_proc
--   WHERE pronamespace = 'public'::regnamespace
--     AND prosecdef = true
--   ORDER BY proname;
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- SECTION 2: `public.transactions.updated_at` DEFAULT, BACKFILL & TRIGGER
-- ----------------------------------------------------------------------------

ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.transactions
    ALTER COLUMN updated_at SET DEFAULT NOW();

-- Stamp NOW() on any NULL rows so every device's next delta sync picks them up
UPDATE public.transactions
SET updated_at = NOW()
WHERE updated_at IS NULL;

ALTER TABLE public.transactions
    ALTER COLUMN updated_at SET NOT NULL;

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

CREATE INDEX IF NOT EXISTS idx_transactions_user_updated_at
    ON public.transactions (user_id, updated_at DESC);

-- ----------------------------------------------------------------------------
-- SECTION 3: FIX `search_path` & `gen_random_uuid()` ON TRANSACTION-CREATING RPCs
-- ----------------------------------------------------------------------------

-- 3a. `public.record_credit_card_repayment` (aligned with Migration 016)
CREATE OR REPLACE FUNCTION public.record_credit_card_repayment(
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
    v_existing_payment RECORD;
    v_card_name TEXT;
    v_card_currency TEXT;
    v_source_name TEXT;
    v_source_currency TEXT;
    v_tx_id UUID;
    v_amount NUMERIC(12,2);
    v_current_debt NUMERIC(12,2);
    v_remaining_to_allocate NUMERIC(12,2);
    v_stmt RECORD;
    v_stmt_allocated NUMERIC(12,2);
    v_stmt_remaining NUMERIC(12,2);
    v_alloc_now NUMERIC(12,2);
    v_total_stmt_allocated NUMERIC(12,2) := 0;
    v_settled_ids JSONB := '[]'::jsonb;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Authentication required to post repayments'
            USING ERRCODE = '42501';
    END IF;

    -- Idempotency check
    SELECT id, transaction_id, amount INTO v_existing_payment
    FROM public.credit_card_payments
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

    -- Deterministic lock ordering prevents deadlocks under concurrent repayments
    PERFORM 1 FROM public.user_accounts
    WHERE user_id = v_user_id
      AND id IN (p_card_account_id, p_source_account_id)
    ORDER BY id ASC
    FOR UPDATE;

    SELECT name, COALESCE(currency_code, 'RM') INTO v_card_name, v_card_currency
    FROM public.user_accounts
    WHERE id = p_card_account_id
      AND user_id = v_user_id
      AND kind = 'credit_card'
      AND COALESCE(is_archived, FALSE) = FALSE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_CARD: Destination account must be an active owned credit card'
            USING ERRCODE = '22023';
    END IF;

    SELECT name, COALESCE(currency_code, 'RM') INTO v_source_name, v_source_currency
    FROM public.user_accounts
    WHERE id = p_source_account_id
      AND user_id = v_user_id
      AND kind NOT IN ('credit_card', 'investment')
      AND COALESCE(is_archived, FALSE) = FALSE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_SOURCE: Source account must be an active owned liquid account'
            USING ERRCODE = '22023';
    END IF;

    IF UPPER(v_card_currency) <> UPPER(v_source_currency) THEN
        RAISE EXCEPTION 'CURRENCY_MISMATCH: Source account currency (%) must match credit card currency (%). Cross-currency repayments are not supported.',
            v_source_currency, v_card_currency
            USING ERRCODE = '22023';
    END IF;

    -- Live debt validation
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
    FROM public.user_accounts u
    LEFT JOIN public.transactions t
        ON (t.account_id = u.id OR t.to_account_id = u.id OR t.account = u.name OR t.to_account = u.name)
       AND t.user_id = v_user_id
       AND t.deleted_at IS NULL
    WHERE u.id = p_card_account_id AND u.user_id = v_user_id
    GROUP BY u.opening_balance, u.name;

    IF v_current_debt IS NULL OR v_current_debt <= 0.00 THEN
        RAISE EXCEPTION 'NO_OUTSTANDING_DEBT: Credit card "%" has no outstanding debt.',
            v_card_name USING ERRCODE = '22023';
    END IF;

    IF v_amount > (v_current_debt + 0.01) THEN
        RAISE EXCEPTION 'AMOUNT_EXCEEDS_DEBT: Payment amount (% %) exceeds current card debt (% %).',
            v_card_currency, v_amount, v_card_currency, v_current_debt
            USING ERRCODE = '22023';
    END IF;

    v_tx_id := gen_random_uuid();

    INSERT INTO public.transactions (
        id, user_id, type, amount, category,
        account, account_id, to_account, to_account_id,
        credit_card_tx_type, statement_id, date, note, created_at
    ) VALUES (
        v_tx_id, v_user_id, 'Transfer', v_amount, 'Transfer',
        v_source_name, p_source_account_id, v_card_name, p_card_account_id,
        'repayment', p_statement_id, COALESCE(p_payment_date, CURRENT_DATE)::timestamptz,
        COALESCE(p_note, 'Repayment for ' || v_card_name), NOW()
    );

    INSERT INTO public.credit_card_payments (
        id, user_id, account_id, source_account_id, statement_id,
        transaction_id, payment_date, amount, payment_type, note, created_at
    ) VALUES (
        p_operation_id, v_user_id, p_card_account_id, p_source_account_id, p_statement_id,
        v_tx_id, COALESCE(p_payment_date, CURRENT_DATE), v_amount, COALESCE(p_payment_type, 'custom'), p_note, NOW()
    );

    v_remaining_to_allocate := v_amount;

    FOR v_stmt IN
        SELECT id, closing_balance, is_settled
        FROM public.credit_card_statements
        WHERE user_id = v_user_id
          AND account_id = p_card_account_id
          AND is_settled = FALSE
        ORDER BY
            CASE WHEN id = p_statement_id THEN 0 ELSE 1 END ASC,
            statement_date ASC
        FOR UPDATE
    LOOP
        EXIT WHEN v_remaining_to_allocate <= 0.00;

        SELECT COALESCE(SUM(allocated_amount), 0.00) INTO v_stmt_allocated
        FROM public.credit_card_payment_allocations
        WHERE statement_id = v_stmt.id AND user_id = v_user_id;

        v_stmt_remaining := GREATEST(0.00, v_stmt.closing_balance - v_stmt_allocated);
        IF v_stmt_remaining <= 0.00 THEN
            UPDATE public.credit_card_statements
            SET is_settled = TRUE, settled_at = COALESCE(settled_at, NOW()), updated_at = NOW()
            WHERE id = v_stmt.id AND user_id = v_user_id;
            v_settled_ids := v_settled_ids || to_jsonb(v_stmt.id);
            CONTINUE;
        END IF;

        v_alloc_now := LEAST(v_remaining_to_allocate, v_stmt_remaining);

        INSERT INTO public.credit_card_payment_allocations (
            user_id, payment_id, statement_id, allocated_amount, created_at
        ) VALUES (
            v_user_id, p_operation_id, v_stmt.id, v_alloc_now, NOW()
        );

        v_remaining_to_allocate := v_remaining_to_allocate - v_alloc_now;
        v_total_stmt_allocated := v_total_stmt_allocated + v_alloc_now;

        IF (v_stmt_remaining - v_alloc_now) <= 0.005 THEN
            UPDATE public.credit_card_statements
            SET is_settled = TRUE, settled_at = NOW(), updated_at = NOW()
            WHERE id = v_stmt.id AND user_id = v_user_id;
            v_settled_ids := v_settled_ids || to_jsonb(v_stmt.id);
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'already_processed', false,
        'payment_id', p_operation_id,
        'transaction_id', v_tx_id,
        'amount', v_amount,
        'statement_allocated', v_total_stmt_allocated,
        'unbilled_allocated', v_remaining_to_allocate,
        'settled_statement_ids', v_settled_ids
    );
END;
$$;

REVOKE ALL ON FUNCTION public.record_credit_card_repayment(UUID, UUID, UUID, NUMERIC, DATE, VARCHAR, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_credit_card_repayment(UUID, UUID, UUID, NUMERIC, DATE, VARCHAR, UUID, TEXT) TO authenticated, service_role;

-- 3b. `public.post_credit_card_cashback` (aligned with Migration 016)
CREATE OR REPLACE FUNCTION public.post_credit_card_cashback(
    p_operation_id UUID,
    p_card_id UUID,
    p_destination_account_id UUID,
    p_destination_type VARCHAR,
    p_amount NUMERIC,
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
    v_card_currency TEXT;
    v_dest_name TEXT;
    v_dest_kind TEXT;
    v_dest_currency TEXT;
    v_target_account_id UUID;
    v_target_account_name TEXT;
    v_transaction_id UUID;
    v_tx_note TEXT;
    v_tx_category TEXT;
    v_existing_record RECORD;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Cashback amount must be greater than zero.' USING ERRCODE = '22023';
    END IF;

    IF p_destination_type NOT IN ('card_statement_credit', 'bank_deposit') THEN
        RAISE EXCEPTION 'Invalid destination type: %. Must be card_statement_credit or bank_deposit.', p_destination_type
            USING ERRCODE = '22023';
    END IF;

    -- Idempotency check (includes cardName & destinationAccountName for safe client hydration)
    SELECT
        c.id, c.account_id, c.destination_account_id, c.destination_type,
        c.amount, c.transaction_id, c.reward_date, c.note, c.created_at,
        ca.name AS card_name, da.name AS dest_name
    INTO v_existing_record
    FROM public.credit_card_cashback_records c
    LEFT JOIN public.user_accounts ca ON ca.id = c.account_id AND ca.user_id = v_user_id
    LEFT JOIN public.user_accounts da ON da.id = c.destination_account_id AND da.user_id = v_user_id
    WHERE c.id = p_operation_id AND c.user_id = v_user_id;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'is_duplicate', true,
            'record', jsonb_build_object(
                'id', v_existing_record.id,
                'userId', v_user_id,
                'cardId', v_existing_record.account_id,
                'cardName', COALESCE(v_existing_record.card_name, 'Credit Card'),
                'destinationAccountId', v_existing_record.destination_account_id,
                'destinationAccountName', COALESCE(v_existing_record.dest_name, 'Account'),
                'creditDestination', v_existing_record.destination_type,
                'amount', v_existing_record.amount,
                'transactionId', v_existing_record.transaction_id,
                'date', v_existing_record.reward_date,
                'note', v_existing_record.note,
                'createdAt', v_existing_record.created_at
            )
        );
    END IF;

    -- Deterministic account locking
    PERFORM 1 FROM public.user_accounts
    WHERE user_id = v_user_id
      AND id IN (p_card_id, p_destination_account_id)
    ORDER BY id ASC
    FOR UPDATE;

    SELECT name, kind, COALESCE(currency_code, 'RM')
    INTO v_card_name, v_card_kind, v_card_currency
    FROM public.user_accounts
    WHERE id = p_card_id AND user_id = v_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Credit card account not found or access denied.' USING ERRCODE = '22023';
    END IF;

    IF v_card_kind <> 'credit_card' THEN
        RAISE EXCEPTION 'Account % is not a credit card.', v_card_name USING ERRCODE = '22023';
    END IF;

    SELECT name, kind, COALESCE(currency_code, 'RM')
    INTO v_dest_name, v_dest_kind, v_dest_currency
    FROM public.user_accounts
    WHERE id = p_destination_account_id AND user_id = v_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Destination account not found or access denied.' USING ERRCODE = '22023';
    END IF;

    IF p_destination_type = 'bank_deposit' THEN
        IF v_dest_kind = 'credit_card' THEN
            RAISE EXCEPTION 'Bank deposit cashback cannot be deposited into a credit card.' USING ERRCODE = '22023';
        END IF;
        IF UPPER(v_card_currency) <> UPPER(v_dest_currency) THEN
            RAISE EXCEPTION 'Cross-currency cashback deposit unsupported (% card -> % account).',
                v_card_currency, v_dest_currency USING ERRCODE = '22023';
        END IF;
    END IF;

    IF p_destination_type = 'card_statement_credit' THEN
        v_target_account_id := p_card_id;
        v_target_account_name := v_card_name;
        v_tx_category := 'Card Statement Credit';
        v_tx_note := COALESCE(NULLIF(TRIM(p_note), ''), 'Statement credit cashback (' || v_card_name || ')');
    ELSE
        v_target_account_id := p_destination_account_id;
        v_target_account_name := v_dest_name;
        v_tx_category := 'Cashback & Rewards';
        v_tx_note := COALESCE(NULLIF(TRIM(p_note), ''), 'Cashback deposit from ' || v_card_name);
    END IF;

    v_transaction_id := gen_random_uuid();

    INSERT INTO public.transactions (
        id, user_id, type, amount, category,
        account, account_id, date, note, credit_card_tx_type, status, created_at
    ) VALUES (
        v_transaction_id, v_user_id, 'Income', ROUND(p_amount::numeric, 2), v_tx_category,
        v_target_account_name, v_target_account_id, p_reward_date::timestamptz,
        v_tx_note, 'cashback', 'cleared', NOW()
    );

    INSERT INTO public.credit_card_cashback_records (
        id, user_id, account_id, destination_account_id, destination_type,
        amount, transaction_id, reward_date, note, created_at
    ) VALUES (
        p_operation_id, v_user_id, p_card_id, p_destination_account_id, p_destination_type,
        ROUND(p_amount::numeric, 2), v_transaction_id, p_reward_date, NULLIF(TRIM(p_note), ''), NOW()
    );

    RETURN jsonb_build_object(
        'success', true,
        'is_duplicate', false,
        'record', jsonb_build_object(
            'id', p_operation_id,
            'userId', v_user_id,
            'cardId', p_card_id,
            'cardName', v_card_name,
            'destinationAccountId', p_destination_account_id,
            'destinationAccountName', v_dest_name,
            'creditDestination', p_destination_type,
            'amount', ROUND(p_amount::numeric, 2),
            'transactionId', v_transaction_id,
            'date', p_reward_date,
            'note', NULLIF(TRIM(p_note), ''),
            'createdAt', NOW()
        ),
        'transaction', jsonb_build_object(
            'id', v_transaction_id,
            'user_id', v_user_id,
            'userId', v_user_id,
            'type', 'Income',
            'amount', ROUND(p_amount::numeric, 2),
            'category', v_tx_category,
            'account', v_target_account_name,
            'account_id', v_target_account_id,
            'accountId', v_target_account_id,
            'date', p_reward_date::timestamptz,
            'note', v_tx_note,
            'credit_card_tx_type', 'cashback',
            'creditCardTxType', 'cashback',
            'status', 'cleared'
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.post_credit_card_cashback(UUID, UUID, UUID, VARCHAR, NUMERIC, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_credit_card_cashback(UUID, UUID, UUID, VARCHAR, NUMERIC, DATE, TEXT) TO authenticated, service_role;

-- 3c. `public.log_shared_pool_cycle` (aligned with Migration 017)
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

    -- Lock pool row FIRST (Fix #6 deterministic lock ordering)
    SELECT * INTO v_pool
    FROM public.shared_pools
    WHERE id = p_pool_id AND user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    -- Idempotency check via shared_pool_operations AFTER pool lock and BEFORE completed check
    SELECT user_id, pool_id, op_type INTO v_existing_op
    FROM public.shared_pool_operations
    WHERE operation_id = p_operation_id;

    IF FOUND THEN
        IF v_existing_op.user_id <> v_user_id
           OR v_existing_op.pool_id <> p_pool_id
           OR v_existing_op.op_type <> 'log_cycle' THEN
            RAISE EXCEPTION 'OPERATION_CONFLICT: Operation ID already used for another operation' USING ERRCODE = '22023';
        END IF;

        SELECT * INTO v_existing_cycle
        FROM public.shared_pool_cycles
        WHERE id = p_operation_id AND user_id = v_user_id;

        IF FOUND THEN
            v_cycle_json := to_jsonb(v_existing_cycle);
            SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO v_txs
            FROM public.transactions t
            WHERE t.user_id = v_user_id
              AND t.id IN (v_existing_cycle.personal_tx_id, v_existing_cycle.drawdown_tx_id)
              AND t.deleted_at IS NULL;
        END IF;

        RETURN jsonb_build_object(
            'success', true,
            'already_processed', true,
            'pool', to_jsonb(v_pool),
            'cycle', v_cycle_json,
            'transactions', v_txs
        );
    END IF;

    -- Backward-compatible idempotency check against shared_pool_cycles
    SELECT * INTO v_existing_cycle
    FROM public.shared_pool_cycles
    WHERE id = p_operation_id AND user_id = v_user_id;

    IF FOUND THEN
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

    INSERT INTO public.shared_pool_operations (operation_id, user_id, pool_id, op_type)
    VALUES (p_operation_id, v_user_id, p_pool_id, 'log_cycle');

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
    v_bill_ts := (v_bill_date::timestamp AT TIME ZONE 'UTC') + INTERVAL '12 hours';
    v_custom_note := NULLIF(TRIM(p_note), '');

    -- Transaction 1: User's personal expense share (counts in Expenses, Analytics & Velocity)
    IF v_actual_user_cents > 0 THEN
        v_personal_tx_id := gen_random_uuid();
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
        v_drawdown_tx_id := gen_random_uuid();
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
        last_billed_at = GREATEST(COALESCE(last_billed_at, v_bill_ts), v_bill_ts),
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

REVOKE ALL ON FUNCTION public.log_shared_pool_cycle(UUID, UUID, DATE, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_shared_pool_cycle(UUID, UUID, DATE, NUMERIC, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- SECTION 4: ALIGN `search_path` ON ALL REMAINING SECURITY DEFINER RPCs
-- ----------------------------------------------------------------------------

DO $$
DECLARE
    v_sig TEXT;
    v_sigs TEXT[] := ARRAY[
        'public.record_pool_member_payment(uuid, uuid, uuid, numeric, date, text)',
        'public.record_pool_self_prefund(uuid, uuid, uuid, numeric, date, text)',
        'public.undo_last_shared_pool_cycle(uuid)',
        'public.update_shared_pool_cost(uuid, numeric, boolean)',
        'public.delete_shared_pool(uuid)',
        'public.clear_all_user_ledger_data()',
        'public.check_account_dependencies(uuid)',
        'public.delete_user_account(uuid)'
    ];
BEGIN
    FOREACH v_sig IN ARRAY v_sigs LOOP
        IF to_regprocedure(v_sig) IS NOT NULL THEN
            EXECUTE format('ALTER FUNCTION %s SET search_path = public, auth, extensions', v_sig);
        END IF;
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- SECTION 5: RELOAD POSTGREST SCHEMA CACHE
-- ----------------------------------------------------------------------------

NOTIFY pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- SECTION 6: POST-MIGRATION VERIFICATION QUERIES
-- ----------------------------------------------------------------------------
-- Run these queries after applying the migration to verify success:
--
-- A. Confirm 0 NULL `updated_at` rows and NOT NULL + DEFAULT NOW() on `transactions`:
--   SELECT column_name, column_default, is_nullable
--   FROM information_schema.columns
--   WHERE table_schema = 'public'
--     AND table_name = 'transactions'
--     AND column_name = 'updated_at';
--
--   SELECT COUNT(*) AS null_updated_at_rows
--   FROM public.transactions
--   WHERE updated_at IS NULL;
--
-- B. Confirm `trg_transactions_set_updated_at` fires on both INSERT and UPDATE:
--   SELECT trigger_name, event_manipulation, action_timing
--   FROM information_schema.triggers
--   WHERE event_object_schema = 'public'
--     AND event_object_table = 'transactions'
--     AND trigger_name = 'trg_transactions_set_updated_at'
--   ORDER BY event_manipulation;
--
-- C. Confirm `search_path=public, auth, extensions` on all SECURITY DEFINER RPCs:
--   SELECT proname, oid::regprocedure AS signature, prosecdef, proconfig
--   FROM pg_proc
--   WHERE pronamespace = 'public'::regnamespace
--     AND prosecdef = true
--   ORDER BY proname;
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- SECTION 7: SAFE ROLLBACK SCRIPT (Execute only if reverting Migration 018)
-- ----------------------------------------------------------------------------
--   DROP TRIGGER IF EXISTS trg_transactions_set_updated_at ON public.transactions;
--   CREATE TRIGGER trg_transactions_set_updated_at
--       BEFORE UPDATE ON public.transactions
--       FOR EACH ROW
--       EXECUTE FUNCTION public.set_transactions_updated_at();
--
--   ALTER FUNCTION public.record_credit_card_repayment(uuid, uuid, uuid, numeric, date, varchar, uuid, text)
--       SET search_path = public, auth;
--   ALTER FUNCTION public.post_credit_card_cashback(uuid, uuid, uuid, varchar, numeric, date, text)
--       SET search_path = public, auth;
--   ALTER FUNCTION public.log_shared_pool_cycle(uuid, uuid, date, numeric, text)
--       SET search_path = public, auth;
--   -- Optionally re-run Migrations 016 and 017 to restore prior function bodies.
--   NOTIFY pgrst, 'reload schema';
-- ----------------------------------------------------------------------------
