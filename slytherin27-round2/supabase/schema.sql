-- ============================================================================
-- SLYTHERIN'27 - WIE TECHNICAL EVENT | CODE SWAP ROUND 2
-- Hosted at Jeppiaar Engineering College
-- Supabase PostgreSQL Schema, RLS Policies, Functions & Realtime Setup
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ADMINS TABLE
-- Maps Supabase Auth users to authorized competition administrators.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admins (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL DEFAULT 'Event Admin',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;

-- Helper function: checks if the current authenticated user is an admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.admins WHERE user_id = auth.uid()
    );
$$;

DROP POLICY IF EXISTS "Admins can view admin records" ON public.admins;
CREATE POLICY "Admins can view admin records"
    ON public.admins FOR SELECT
    USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- 2. ROUND CONFIGURATION TABLE
-- Stores public-safe round status & timer configuration.
-- Never stores reference solutions or test cases.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.round_config (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    event_title TEXT NOT NULL DEFAULT 'SLYTHERIN''27 - WIE TECHNICAL EVENT',
    round_title TEXT NOT NULL DEFAULT 'CODE SWAP - ROUND 2',
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'running', 'stopped')),
    duration_seconds INTEGER NOT NULL DEFAULT 1800 CHECK (duration_seconds > 0 AND duration_seconds <= 14400),
    started_at TIMESTAMPTZ,
    stopped_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.round_config (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.round_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read round config" ON public.round_config;
CREATE POLICY "Authenticated users can read round config"
    ON public.round_config FOR SELECT
    TO authenticated, anon
    USING (TRUE);

DROP POLICY IF EXISTS "Only admins can update round config" ON public.round_config;
CREATE POLICY "Only admins can update round config"
    ON public.round_config FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 3. PARTICIPANTS TABLE
-- Stores registered participants. Linked to auth.uid() via auth_user_id
-- so each participant can only access their own record.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.participants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    participant_id TEXT NOT NULL UNIQUE,
    participant_name TEXT NOT NULL,
    team_name TEXT NOT NULL,
    college_name TEXT NOT NULL,
    registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT participant_id_nonempty CHECK (char_length(trim(participant_id)) >= 2),
    CONSTRAINT participant_name_nonempty CHECK (char_length(trim(participant_name)) >= 2)
);

CREATE INDEX IF NOT EXISTS idx_participants_auth_user_id ON public.participants(auth_user_id);

ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Participants can view own record or admin views all" ON public.participants;
CREATE POLICY "Participants can view own record or admin views all"
    ON public.participants FOR SELECT
    TO authenticated
    USING (auth_user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Participants can register own record" ON public.participants;
CREATE POLICY "Participants can register own record"
    ON public.participants FOR INSERT
    TO authenticated
    WITH CHECK (auth_user_id = auth.uid());

DROP POLICY IF EXISTS "Admins can update or delete participants" ON public.participants;
CREATE POLICY "Admins can update or delete participants"
    ON public.participants FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 4. SUBMISSIONS TABLE
-- Allows exactly ONE final submission per participant (UNIQUE participant_id).
-- Participants can only insert & view their own submission while round is running.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.submissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_uuid UUID NOT NULL UNIQUE REFERENCES public.participants(id) ON DELETE CASCADE,
    participant_id TEXT NOT NULL UNIQUE,
    participant_name TEXT NOT NULL,
    source_code TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'c',
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completion_seconds INTEGER NOT NULL DEFAULT 0 CHECK (completion_seconds >= 0),
    evaluation_status TEXT NOT NULL DEFAULT 'Pending'
        CHECK (evaluation_status IN ('Pending', 'Correct', 'Incorrect', 'Needs Review')),
    error_count INTEGER NOT NULL DEFAULT 0 CHECK (error_count >= 0),
    is_winner BOOLEAN NOT NULL DEFAULT FALSE,
    winner_rank INTEGER CHECK (winner_rank IS NULL OR winner_rank BETWEEN 1 AND 10),
    admin_notes TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_submissions_submitted_at ON public.submissions(submitted_at DESC);

ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Participants view own submission or admin views all" ON public.submissions;
CREATE POLICY "Participants view own submission or admin views all"
    ON public.submissions FOR SELECT
    TO authenticated
    USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.participants p
            WHERE p.id = submissions.participant_uuid
              AND p.auth_user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Participants can submit once while round is running" ON public.submissions;
CREATE POLICY "Participants can submit once while round is running"
    ON public.submissions FOR INSERT
    TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.participants p
            WHERE p.id = submissions.participant_uuid
              AND p.participant_id = submissions.participant_id
              AND p.auth_user_id = auth.uid()
        )
        AND EXISTS (
            SELECT 1 FROM public.round_config rc
            WHERE rc.id = 1
              AND rc.status = 'running'
              AND rc.started_at IS NOT NULL
              AND NOW() <= (rc.started_at + (rc.duration_seconds * INTERVAL '1 second') + INTERVAL '5 seconds')
        )
    );

DROP POLICY IF EXISTS "Only admins can update submissions" ON public.submissions;
CREATE POLICY "Only admins can update submissions"
    ON public.submissions FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Only admins can delete submissions" ON public.submissions;
CREATE POLICY "Only admins can delete submissions"
    ON public.submissions FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- 5. EVALUATION CONFIG TABLE (ADMIN-ONLY)
-- Stores the reference C solution and test cases.
-- Completely locked down by RLS: participants can NEVER read this table.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.evaluation_config (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    reference_code TEXT NOT NULL DEFAULT '',
    test_cases JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.evaluation_config (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.evaluation_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Only admins can access evaluation config" ON public.evaluation_config;
CREATE POLICY "Only admins can access evaluation config"
    ON public.evaluation_config FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 6. EVALUATIONS TABLE (ADMIN-ONLY)
-- Stores automated sandbox execution results per submission.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.evaluations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id UUID NOT NULL UNIQUE REFERENCES public.submissions(id) ON DELETE CASCADE,
    compiled BOOLEAN NOT NULL DEFAULT FALSE,
    compile_error TEXT DEFAULT '',
    runtime_error TEXT DEFAULT '',
    passed_cases INTEGER NOT NULL DEFAULT 0,
    total_cases INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    verdict TEXT NOT NULL DEFAULT 'Needs Review'
        CHECK (verdict IN ('Correct', 'Incorrect', 'Needs Review')),
    case_results JSONB NOT NULL DEFAULT '[]'::jsonb,
    evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.evaluations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Only admins can access evaluations" ON public.evaluations;
CREATE POLICY "Only admins can access evaluations"
    ON public.evaluations FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 7. SERVER-SIDE HELPER RPC: SERVER TIME SYNC & COMPLETION TIME
-- Ensures completion_seconds is computed from server clock, not client clock.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_server_time()
RETURNS TIMESTAMPTZ
LANGUAGE SQL
STABLE
AS $$
    SELECT NOW();
$$;

CREATE OR REPLACE FUNCTION public.compute_completion_seconds()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_started_at TIMESTAMPTZ;
    v_duration INTEGER;
    v_elapsed INTEGER;
BEGIN
    SELECT started_at, duration_seconds
    INTO v_started_at, v_duration
    FROM public.round_config
    WHERE id = 1;

    IF v_started_at IS NOT NULL THEN
        v_elapsed := GREATEST(0, EXTRACT(EPOCH FROM (NOW() - v_started_at))::INTEGER);
        NEW.completion_seconds := LEAST(v_elapsed, v_duration);
    ELSE
        NEW.completion_seconds := 0;
    END IF;

    NEW.submitted_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_submissions_completion ON public.submissions;
CREATE TRIGGER trg_submissions_completion
    BEFORE INSERT ON public.submissions
    FOR EACH ROW
    EXECUTE FUNCTION public.compute_completion_seconds();

-- ----------------------------------------------------------------------------
-- 8. REALTIME PUBLICATION
-- Enables live updates for round_config, participants, and submissions.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'round_config'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.round_config;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'participants'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.participants;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'submissions'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.submissions;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'evaluations'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.evaluations;
    END IF;
END $$;
