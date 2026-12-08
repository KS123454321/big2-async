-- 啟用必要擴充套件
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. 玩家資料表
CREATE TABLE public.players (
    id UUID PRIMARY KEY,
    secret_token TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '神秘玩家',
    avatar_icon TEXT NOT NULL DEFAULT '🦊',
    theme_color TEXT NOT NULL DEFAULT '#10B981',
    push_subscription JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. 對局主表 (僅存放公開狀態，不含手牌)
CREATE TABLE public.games (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_code VARCHAR(6) UNIQUE NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing', 'finished')),
    player1_id UUID NOT NULL REFERENCES public.players(id),
    player2_id UUID REFERENCES public.players(id),
    player1_ready BOOLEAN NOT NULL DEFAULT FALSE,
    player2_ready BOOLEAN NOT NULL DEFAULT FALSE,
    player1_card_count INT NOT NULL DEFAULT 0,
    player2_card_count INT NOT NULL DEFAULT 0,
    current_turn UUID REFERENCES public.players(id),
    last_play_by UUID REFERENCES public.players(id),
    last_played_cards JSONB NOT NULL DEFAULT '[]'::jsonb,
    last_play_type TEXT,
    discard_pile JSONB NOT NULL DEFAULT '[]'::jsonb,
    move_number INT NOT NULL DEFAULT 0,
    winner_id UUID REFERENCES public.players(id),
    finish_reason TEXT CHECK (finish_reason IN ('normal', 'surrender')),
    score_summary JSONB,
    next_game_id UUID REFERENCES public.games(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_games_player1 ON public.games(player1_id);
CREATE INDEX idx_games_player2 ON public.games(player2_id);
CREATE INDEX idx_games_room_code ON public.games(room_code);

-- 3. 私密手牌表 (嚴格隔離，前端不可直接 SELECT)
CREATE TABLE public.game_hands (
    game_id UUID NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
    player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    cards JSONB NOT NULL DEFAULT '[]'::jsonb,
    initial_cards JSONB NOT NULL DEFAULT '[]'::jsonb,
    PRIMARY KEY (game_id, player_id)
);

-- 4. 動作日誌表
CREATE TABLE public.game_moves (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    game_id UUID NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
    move_number INT NOT NULL,
    player_id UUID NOT NULL REFERENCES public.players(id),
    action_type TEXT NOT NULL CHECK (action_type IN ('start', 'play', 'pass', 'surrender')),
    cards JSONB,
    play_type TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (game_id, move_number)
);

CREATE INDEX idx_game_moves_game_move ON public.game_moves(game_id, move_number);

-- 5. 房間聊天室持久化表
CREATE TABLE public.game_messages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    game_id UUID NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES public.players(id),
    content TEXT NOT NULL CHECK (char_length(content) <= 300),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_game_messages_game_id ON public.game_messages(game_id, id);

-- 開啟 Supabase Realtime 監聽 games 與 game_messages
ALTER PUBLICATION supabase_realtime ADD TABLE public.games;
ALTER PUBLICATION supabase_realtime ADD TABLE public.game_messages;