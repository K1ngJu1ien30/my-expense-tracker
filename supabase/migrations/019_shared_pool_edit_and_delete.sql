-- ============================================================================
-- Migration 019: Shared Pool Settings Editing (Billing Day) & Safe Pool Deletion
-- Universal Expense Tracker — Release v4.1.1
-- ============================================================================
-- OBJECTIVES:
--   1. Add `public.update_shared_pool_settings` RPC so users can safely edit a
--      Shared Pool's name, expense category, recurring billing day (1–31), and
--      monthly cycle cost (with optional member expectation recalculation) in
--      one atomic, row-locked call.
--   2. Upgrade `public.delete_shared_pool(p_pool_id, p_mode)` with three modes:
--        - 'empty_only'   (default; preserves Migration 017 empty-pool guard)
--        - 'keep_history' (removes pool & frees reserves while detaching past
--                          transactions so ledger history & balances stay intact)
--        - 'reverse_all'  (atomically soft-deletes all pool transactions,
--                          restores balances, and removes the pool — guarded
--                          against settled/closed card statements & repayments)
--   3. Strictly revoke PUBLIC/anon EXECUTE privileges, grant only to
--      `authenticated, service_role` with `SET search_path = public, auth, extensions`,
--      and end with `NOTIFY pgrst, 'reload schema';`.
--
-- DO NOT EXECUTE AUTOMATICALLY.
-- Review this script, then apply manually in the Supabase Dashboard SQL Editor:
--   Supabase Dashboard → SQL Editor → New Query → Paste → Run.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- SECTION 1: READ-ONLY PRE-FLIGHT INSPECTION QUERIES
-- ----------------------------------------------------------------------------
-- Run before applying to inspect existing Shared Pool routines & constraints:
--
-- A. Inspect existing `delete_shared_pool` / `update_shared_pool_cost` routines:
--   SELECT proname, oid::regprocedure AS signature, prosecdef, proconfig
--   FROM pg_proc
--   WHERE pronamespace = 'public'::regnamespace
--     AND proname IN ('delete_shared_pool', 'update_shared_pool_cost', 'update_shared_pool_settings')
--   ORDER BY proname;
--
-- B. Inspect foreign keys referencing `shared_pools` and `transactions`:
--   SELECT conname, conrelid::regclass AS table_name, confrelid::regclass AS ref_table
--   FROM pg_constraint
--   WHERE connamespace = 'public'::regnamespace
--     AND contype = 'f'
--     AND (conrelid::regclass::text LIKE 'shared_pool%' OR confrelid::regclass::text = 'shared_pools')
--   ORDER BY table_name, conname;
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- SECTION 2: `public.update_shared_pool_settings` RPC
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_shared_pool_settings(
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

    SELECT * INTO v_pool
    FROM public.shared_pools
    WHERE id = p_pool_id AND user_id = v_user_id
    FOR UPDATE;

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

    UPDATE public.shared_pools
    SET name = v_next_name,
        category = v_next_category,
        billing_day = v_next_billing_day,
        total_cycle_cost = v_next_cost,
        updated_at = NOW()
    WHERE id = p_pool_id AND user_id = v_user_id
    RETURNING * INTO v_pool;

    v_remaining_cycles := GREATEST(0, v_pool.cycles_total - v_pool.cycles_completed);

    IF v_cost_changed AND COALESCE(p_adjust_member_expectations, TRUE) AND v_remaining_cycles > 0 THEN
        SELECT COALESCE(SUM(ROUND(cycle_cost * 100)::BIGINT), 0)
        INTO v_historical_total_cents
        FROM public.shared_pool_cycles
        WHERE pool_id = p_pool_id AND user_id = v_user_id;

        v_new_total_cents := v_historical_total_cents + (v_remaining_cycles * ROUND(v_next_cost * 100)::BIGINT);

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

REVOKE ALL ON FUNCTION public.update_shared_pool_settings(UUID, VARCHAR, VARCHAR, INTEGER, NUMERIC, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_shared_pool_settings(UUID, VARCHAR, VARCHAR, INTEGER, NUMERIC, BOOLEAN) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- SECTION 3: UPGRADE `public.delete_shared_pool` WITH TWO-MODE DELETION
-- ----------------------------------------------------------------------------

-- Drop old 1-arg overload so PostgREST resolves the 2-arg signature with default cleanly
DROP FUNCTION IF EXISTS public.delete_shared_pool(UUID);

CREATE OR REPLACE FUNCTION public.delete_shared_pool(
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
        RAISE EXCEPTION 'INVALID_DELETE_MODE: Mode must be empty_only, keep_history, or reverse_all'
            USING ERRCODE = '22023';
    END IF;

    -- Lock pool row first
    SELECT * INTO v_pool
    FROM public.shared_pools
    WHERE id = p_pool_id AND user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'POOL_NOT_FOUND: Shared pool not found or access denied' USING ERRCODE = '22023';
    END IF;

    -- Deterministic lock ordering on linked accounts
    PERFORM 1
    FROM public.user_accounts
    WHERE user_id = v_user_id
      AND id IN (v_pool.holding_account_id, v_pool.billing_account_id)
    ORDER BY id ASC
    FOR UPDATE;

    SELECT COALESCE(jsonb_agg(id), '[]'::jsonb)
    INTO v_active_tx_ids_json
    FROM public.transactions
    WHERE user_id = v_user_id
      AND pool_id = p_pool_id
      AND deleted_at IS NULL;

    IF v_mode = 'empty_only' THEN
        v_has_active_data := (
            v_pool.cycles_completed > 0
            OR v_pool.friends_reserve_balance > 0
            OR v_pool.user_prefund_balance > 0
            OR EXISTS (
                SELECT 1 FROM public.shared_pool_cycles
                WHERE pool_id = p_pool_id AND user_id = v_user_id
            )
            OR EXISTS (
                SELECT 1 FROM public.shared_pool_members
                WHERE pool_id = p_pool_id AND user_id = v_user_id AND paid_amount > 0
            )
            OR EXISTS (
                SELECT 1 FROM public.transactions
                WHERE pool_id = p_pool_id AND user_id = v_user_id AND deleted_at IS NULL
            )
        );

        IF v_has_active_data THEN
            RAISE EXCEPTION 'POOL_NOT_EMPTY: Cannot delete a shared pool with recorded deposits, reserves, or active transactions.'
                USING ERRCODE = '22023';
        END IF;

        DELETE FROM public.shared_pool_cycles WHERE pool_id = p_pool_id AND user_id = v_user_id;
        DELETE FROM public.shared_pool_members WHERE pool_id = p_pool_id AND user_id = v_user_id;
        DELETE FROM public.shared_pool_operations WHERE pool_id = p_pool_id AND user_id = v_user_id;

        UPDATE public.transactions
        SET pool_id = NULL
        WHERE pool_id = p_pool_id
          AND user_id = v_user_id
          AND deleted_at IS NOT NULL;

        DELETE FROM public.shared_pools
        WHERE id = p_pool_id AND user_id = v_user_id;

        RETURN jsonb_build_object(
            'success', true,
            'deleted_pool_id', p_pool_id,
            'mode', v_mode,
            'deleted_tx_ids', '[]'::jsonb,
            'detached_tx_ids', '[]'::jsonb
        );
    END IF;

    IF v_mode = 'keep_history' THEN
        DELETE FROM public.shared_pool_cycles WHERE pool_id = p_pool_id AND user_id = v_user_id;
        DELETE FROM public.shared_pool_members WHERE pool_id = p_pool_id AND user_id = v_user_id;
        DELETE FROM public.shared_pool_operations WHERE pool_id = p_pool_id AND user_id = v_user_id;

        -- Preserve historical ledger rows & pool_entry_type classification while releasing pool_id FK
        UPDATE public.transactions
        SET pool_id = NULL
        WHERE pool_id = p_pool_id
          AND user_id = v_user_id;

        DELETE FROM public.shared_pools
        WHERE id = p_pool_id AND user_id = v_user_id;

        RETURN jsonb_build_object(
            'success', true,
            'deleted_pool_id', p_pool_id,
            'mode', v_mode,
            'deleted_tx_ids', '[]'::jsonb,
            'detached_tx_ids', v_active_tx_ids_json
        );
    END IF;

    -- v_mode = 'reverse_all'
    SELECT name, kind INTO v_billing_name, v_billing_kind
    FROM public.user_accounts
    WHERE id = v_pool.billing_account_id AND user_id = v_user_id;

    SELECT MIN(billing_date), COALESCE(SUM(cycle_cost), 0.00)
    INTO v_earliest_cycle_date, v_total_cycle_cost
    FROM public.shared_pool_cycles
    WHERE pool_id = p_pool_id AND user_id = v_user_id;

    IF v_billing_kind = 'credit_card' AND v_earliest_cycle_date IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1
            FROM public.credit_card_statements s
            WHERE s.user_id = v_user_id
              AND s.account_id = v_pool.billing_account_id
              AND s.statement_date >= v_earliest_cycle_date
        ) INTO v_in_settled_stmt;

        IF v_in_settled_stmt THEN
            RAISE EXCEPTION 'POOL_IN_STATEMENT: Cannot reverse all transactions because a credit card statement closed on or after %. Choose "Delete Pool & Keep Transactions" instead.',
                v_earliest_cycle_date USING ERRCODE = '22023';
        END IF;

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

        IF v_current_debt IS NOT NULL AND (v_current_debt - v_total_cycle_cost) < -0.01 THEN
            RAISE EXCEPTION 'REVERSE_REPAYMENT_CONFLICT: Cannot reverse pool cycles because "%" has already been repaid below the pool charges (current debt: %). Choose "Delete Pool & Keep Transactions" instead.',
                v_billing_name, v_current_debt USING ERRCODE = '22023';
        END IF;
    END IF;

    DELETE FROM public.shared_pool_cycles WHERE pool_id = p_pool_id AND user_id = v_user_id;
    DELETE FROM public.shared_pool_members WHERE pool_id = p_pool_id AND user_id = v_user_id;
    DELETE FROM public.shared_pool_operations WHERE pool_id = p_pool_id AND user_id = v_user_id;

    UPDATE public.transactions
    SET deleted_at = COALESCE(deleted_at, NOW()),
        pool_id = NULL
    WHERE pool_id = p_pool_id
      AND user_id = v_user_id;

    DELETE FROM public.shared_pools
    WHERE id = p_pool_id AND user_id = v_user_id;

    RETURN jsonb_build_object(
        'success', true,
        'deleted_pool_id', p_pool_id,
        'mode', v_mode,
        'deleted_tx_ids', v_active_tx_ids_json,
        'detached_tx_ids', '[]'::jsonb
    );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_shared_pool(UUID, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_shared_pool(UUID, VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- SECTION 4: RELOAD POSTGREST SCHEMA CACHE
-- ----------------------------------------------------------------------------

NOTIFY pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- SECTION 5: POST-MIGRATION VERIFICATION QUERIES
-- ----------------------------------------------------------------------------
--   SELECT proname, oid::regprocedure AS signature, prosecdef, proconfig
--   FROM pg_proc
--   WHERE pronamespace = 'public'::regnamespace
--     AND proname IN ('update_shared_pool_settings', 'delete_shared_pool')
--   ORDER BY proname;
--
--   SELECT routine_name, grantee, privilege_type
--   FROM information_schema.routine_privileges
--   WHERE routine_schema = 'public'
--     AND routine_name IN ('update_shared_pool_settings', 'delete_shared_pool')
--   ORDER BY routine_name, grantee;
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- SECTION 6: SAFE ROLLBACK SCRIPT (Execute only if reverting Migration 019)
-- ----------------------------------------------------------------------------
--   DROP FUNCTION IF EXISTS public.update_shared_pool_settings(UUID, VARCHAR, VARCHAR, INTEGER, NUMERIC, BOOLEAN);
--   DROP FUNCTION IF EXISTS public.delete_shared_pool(UUID, VARCHAR);
--   -- Then re-run Section 3f & Section 4 (`delete_shared_pool(UUID)`) from
--   -- supabase/migrations/017_shared_pools.sql and Migration 018's search_path block.
--   NOTIFY pgrst, 'reload schema';
-- ----------------------------------------------------------------------------
