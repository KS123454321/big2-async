-- 輔助函式：驗證玩家身份與 secret_token
CREATE OR REPLACE FUNCTION public.verify_player(p_id UUID, p_token TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.players WHERE id = p_id AND secret_token = p_token
    );
END;
$$;

-- 1. 註冊或更新玩家個人設定與 Push 訂閱
CREATE OR REPLACE FUNCTION public.upsert_player(
    p_id UUID,
    p_token TEXT,
    p_display_name TEXT DEFAULT NULL,
    p_avatar_icon TEXT DEFAULT NULL,
    p_theme_color TEXT DEFAULT NULL,
    p_push_sub JSONB DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_existing_token TEXT;
BEGIN
    SELECT secret_token INTO v_existing_token FROM public.players WHERE id = p_id;
    
    IF v_existing_token IS NULL THEN
        INSERT INTO public.players (id, secret_token, display_name, avatar_icon, theme_color, push_subscription)
        VALUES (
            p_id,
            p_token,
            COALESCE(NULLIF(trim(p_display_name), ''), '玩家_' || substr(p_id::text, 1, 4)),
            COALESCE(p_avatar_icon, '🦊'),
            COALESCE(p_theme_color, '#10B981'),
            p_push_sub
        );
    ELSE
        IF v_existing_token <> p_token THEN
            RAISE EXCEPTION 'Unauthorized player token';
        END IF;
        UPDATE public.players SET
            display_name = COALESCE(NULLIF(trim(p_display_name), ''), display_name),
            avatar_icon = COALESCE(p_avatar_icon, avatar_icon),
            theme_color = COALESCE(p_theme_color, theme_color),
            push_subscription = COALESCE(p_push_sub, push_subscription),
            updated_at = NOW()
        WHERE id = p_id;
    END IF;

    RETURN jsonb_build_object('status', 'ok');
END;
$$;

-- 2. 大老二牌型判定與比較引擎
CREATE OR REPLACE FUNCTION public.evaluate_big2_hand(p_cards INT[])
RETURNS JSONB LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_len INT := array_length(p_cards, 1);
    v_sorted INT[];
    v_ranks INT[];
    v_suits INT[];
    v_is_flush BOOLEAN := FALSE;
    v_is_straight BOOLEAN := FALSE;
    v_straight_high INT := 0;
BEGIN
    IF v_len IS NULL OR v_len NOT IN (1, 2, 3, 5) THEN
        RETURN jsonb_build_object('valid', false, 'error', '大老二只能出 1、2、3 或 5 張牌');
    END IF;

    SELECT array_agg(x ORDER BY x ASC) INTO v_sorted FROM unnest(p_cards) AS x;
    
    IF (SELECT count(DISTINCT x) FROM unnest(v_sorted) AS x) <> v_len THEN
        RETURN jsonb_build_object('valid', false, 'error', '包含重複的牌');
    END IF;

    SELECT array_agg(x / 4 ORDER BY x ASC), array_agg(x % 4 ORDER BY x ASC)
    INTO v_ranks, v_suits FROM unnest(v_sorted) AS x;

    IF v_len = 1 THEN
        RETURN jsonb_build_object('valid', true, 'type', 'single', 'weight', v_sorted[1]);
    END IF;

    IF v_len = 2 THEN
        IF v_ranks[1] = v_ranks[2] THEN
            RETURN jsonb_build_object('valid', true, 'type', 'pair', 'weight', v_sorted[2]);
        ELSE
            RETURN jsonb_build_object('valid', false, 'error', '兩張牌點數必須相同');
        END IF;
    END IF;

    IF v_len = 3 THEN
        IF v_ranks[1] = v_ranks[2] AND v_ranks[2] = v_ranks[3] THEN
            RETURN jsonb_build_object('valid', true, 'type', 'triple', 'weight', v_sorted[3]);
        ELSE
            RETURN jsonb_build_object('valid', false, 'error', '三張牌點數必須相同');
        END IF;
    END IF;

    IF v_suits[1] = v_suits[2] AND v_suits[2] = v_suits[3] AND v_suits[3] = v_suits[4] AND v_suits[4] = v_suits[5] THEN
        v_is_flush := TRUE;
    END IF;

    IF (v_ranks[1] + 1 = v_ranks[2] AND v_ranks[2] + 1 = v_ranks[3] AND v_ranks[3] + 1 = v_ranks[4] AND v_ranks[4] + 1 = v_ranks[5]) THEN
        v_is_straight := TRUE;
        v_straight_high := v_sorted[5];
    ELSIF v_ranks = ARRAY[0, 1, 2, 11, 12] THEN
        v_is_straight := TRUE;
        v_straight_high := v_sorted[5]; 
    ELSIF v_ranks = ARRAY[0, 1, 2, 3, 12] THEN
        v_is_straight := TRUE;
        v_straight_high := v_sorted[5];
    END IF;

    IF v_is_flush AND v_is_straight THEN
        RETURN jsonb_build_object('valid', true, 'type', 'straight_flush', 'weight', 400000 + v_straight_high);
    END IF;

    IF (v_ranks[1] = v_ranks[4]) OR (v_ranks[2] = v_ranks[5]) THEN
        RETURN jsonb_build_object('valid', true, 'type', 'four_of_a_kind', 'weight', 300000 + v_ranks[3] * 10);
    END IF;

    IF (v_ranks[1] = v_ranks[3] AND v_ranks[4] = v_ranks[5]) OR (v_ranks[1] = v_ranks[2] AND v_ranks[3] = v_ranks[5]) THEN
        RETURN jsonb_build_object('valid', true, 'type', 'full_house', 'weight', 200000 + v_ranks[3] * 10);
    END IF;

    IF v_is_straight THEN
        RETURN jsonb_build_object('valid', true, 'type', 'straight', 'weight', 100000 + v_straight_high);
    END IF;

    RETURN jsonb_build_object('valid', false, 'error', '不合法的五張牌型（僅支援順子、葫蘆、鐵支、同花順）');
END;
$$;

-- 3. 建立新房間
CREATE OR REPLACE FUNCTION public.create_game(p_player_id UUID, p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_game_id UUID;
    v_code VARCHAR(6);
    v_chars TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    i INT;
BEGIN
    IF NOT public.verify_player(p_player_id, p_token) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    LOOP
        v_code := '';
        FOR i IN 1..6 LOOP
            v_code := v_code || substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1);
        END LOOP;
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.games WHERE room_code = v_code);
    END LOOP;

    INSERT INTO public.games (room_code, player1_id)
    VALUES (v_code, p_player_id)
    RETURNING id INTO v_game_id;

    RETURN jsonb_build_object('game_id', v_game_id, 'room_code', v_code);
END;
$$;

-- 4. 加入房間
CREATE OR REPLACE FUNCTION public.join_game(p_player_id UUID, p_token TEXT, p_room_code TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_game RECORD;
BEGIN
    IF NOT public.verify_player(p_player_id, p_token) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    SELECT * INTO v_game FROM public.games WHERE room_code = upper(trim(p_room_code)) FOR UPDATE;
    IF v_game IS NULL THEN
        RAISE EXCEPTION '找不到此房間碼';
    END IF;

    IF v_game.player1_id = p_player_id OR v_game.player2_id = p_player_id THEN
        RETURN jsonb_build_object('game_id', v_game.id, 'status', v_game.status);
    END IF;

    IF v_game.player2_id IS NOT NULL THEN
        RAISE EXCEPTION '房間已滿';
    END IF;

    UPDATE public.games
    SET player2_id = p_player_id, updated_at = NOW()
    WHERE id = v_game.id;

    RETURN jsonb_build_object('game_id', v_game.id, 'status', v_game.status);
END;
$$;

-- 5. 玩家準備與自動發牌開局
CREATE OR REPLACE FUNCTION public.toggle_ready(p_game_id UUID, p_player_id UUID, p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_game RECORD;
    v_p1_ready BOOLEAN;
    v_p2_ready BOOLEAN;
    v_deck INT[];
    v_p1_cards INT[];
    v_p2_cards INT[];
    v_p1_min INT;
    v_p2_min INT;
    v_first_turn UUID;
BEGIN
    IF NOT public.verify_player(p_player_id, p_token) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
    IF v_game IS NULL OR v_game.status <> 'waiting' THEN
        RAISE EXCEPTION '目前無法變更準備狀態';
    END IF;

    v_p1_ready := v_game.player1_ready;
    v_p2_ready := v_game.player2_ready;

    IF p_player_id = v_game.player1_id THEN
        v_p1_ready := NOT v_p1_ready;
    ELSIF p_player_id = v_game.player2_id THEN
        v_p2_ready := NOT v_p2_ready;
    ELSE
        RAISE EXCEPTION '你不在此房間中';
    END IF;

    IF v_p1_ready AND v_p2_ready AND v_game.player2_id IS NOT NULL THEN
        SELECT array_agg(x ORDER BY random()) INTO v_deck FROM generate_series(0, 51) AS x;
        
        SELECT array_agg(x ORDER BY x ASC) INTO v_p1_cards FROM unnest(v_deck[1:17]) AS x;
        SELECT array_agg(x ORDER BY x ASC) INTO v_p2_cards FROM unnest(v_deck[18:34]) AS x;

        v_p1_min := v_p1_cards[1];
        v_p2_min := v_p2_cards[1];

        IF v_p1_min < v_p2_min THEN
            v_first_turn := v_game.player1_id;
        ELSE
            v_first_turn := v_game.player2_id;
        END IF;

        INSERT INTO public.game_hands (game_id, player_id, cards, initial_cards)
        VALUES 
            (p_game_id, v_game.player1_id, to_jsonb(v_p1_cards), to_jsonb(v_p1_cards)),
            (p_game_id, v_game.player2_id, to_jsonb(v_p2_cards), to_jsonb(v_p2_cards))
        ON CONFLICT (game_id, player_id) DO UPDATE SET cards = EXCLUDED.cards, initial_cards = EXCLUDED.initial_cards;

        UPDATE public.games SET
            status = 'playing',
            player1_ready = TRUE,
            player2_ready = TRUE,
            player1_card_count = 17,
            player2_card_count = 17,
            current_turn = v_first_turn,
            last_play_by = v_first_turn,
            move_number = 1,
            updated_at = NOW()
        WHERE id = p_game_id;

        INSERT INTO public.game_moves (game_id, move_number, player_id, action_type)
        VALUES (p_game_id, 1, v_first_turn, 'start');
    ELSE
        UPDATE public.games SET
            player1_ready = v_p1_ready,
            player2_ready = v_p2_ready,
            updated_at = NOW()
        WHERE id = p_game_id;
    END IF;

    RETURN jsonb_build_object('status', 'ok');
END;
$$;

-- 6. 玩家執行動作：出牌 (play) 或 過牌 (pass)
CREATE OR REPLACE FUNCTION public.submit_move(
    p_game_id UUID,
    p_player_id UUID,
    p_token TEXT,
    p_expected_move_number INT,
    p_action TEXT,
    p_cards INT[] DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_game RECORD;
    v_hand INT[];
    v_opponent_id UUID;
    v_opponent_hand INT[];
    v_is_free_turn BOOLEAN;
    v_eval JSONB;
    v_last_eval JSONB;
    v_last_cards INT[];
    v_min_card INT;
    v_new_hand INT[];
    v_new_move_num INT;
    v_two_count INT;
    v_opp_rem INT;
    v_score INT;
    c INT;
BEGIN
    IF NOT public.verify_player(p_player_id, p_token) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
    IF v_game IS NULL OR v_game.status <> 'playing' THEN
        RAISE EXCEPTION '遊戲不在進行中';
    END IF;

    IF v_game.current_turn <> p_player_id THEN
        RAISE EXCEPTION '還沒輪到你出牌';
    END IF;

    IF v_game.move_number <> p_expected_move_number THEN
        RAISE EXCEPTION '遊戲狀態已更新，請重新整理畫面';
    END IF;

    v_opponent_id := CASE WHEN p_player_id = v_game.player1_id THEN v_game.player2_id ELSE v_game.player1_id END;
    v_is_free_turn := (v_game.last_play_by = p_player_id) OR (jsonb_array_length(v_game.last_played_cards) = 0);
    v_new_move_num := v_game.move_number + 1;

    IF p_action = 'pass' THEN
        IF v_is_free_turn THEN
            RAISE EXCEPTION '自由出牌回合不可喊過，請出牌';
        END IF;

        UPDATE public.games SET
            current_turn = v_opponent_id,
            move_number = v_new_move_num,
            updated_at = NOW()
        WHERE id = p_game_id;

        INSERT INTO public.game_moves (game_id, move_number, player_id, action_type)
        VALUES (p_game_id, v_new_move_num, p_player_id, 'pass');

        RETURN jsonb_build_object('status', 'ok', 'move_number', v_new_move_num, 'notify_player_id', v_opponent_id);
    END IF;

    IF p_action <> 'play' OR p_cards IS NULL OR array_length(p_cards, 1) IS NULL THEN
        RAISE EXCEPTION '無效的出牌請求';
    END IF;

    SELECT ARRAY(SELECT jsonb_array_elements_text(cards)::int) INTO v_hand
    FROM public.game_hands WHERE game_id = p_game_id AND player_id = p_player_id;

    FOREACH c IN ARRAY p_cards LOOP
        IF NOT (c = ANY(v_hand)) THEN
            RAISE EXCEPTION '你並未持有打出的牌';
        END IF;
    END LOOP;

    IF v_game.move_number = 1 THEN
        SELECT ARRAY(SELECT jsonb_array_elements_text(cards)::int) INTO v_opponent_hand
        FROM public.game_hands WHERE game_id = p_game_id AND player_id = v_opponent_id;
        
        v_min_card := LEAST(v_hand[1], v_opponent_hand[1]);
        IF NOT (v_min_card = ANY(p_cards)) THEN
            RAISE EXCEPTION '首家第一手必須包含手中的最小牌';
        END IF;
    END IF;

    v_eval := public.evaluate_big2_hand(p_cards);
    IF NOT (v_eval->>'valid')::boolean THEN
        RAISE EXCEPTION '%', v_eval->>'error';
    END IF;

    IF NOT v_is_free_turn THEN
        SELECT ARRAY(SELECT jsonb_array_elements_text(v_game.last_played_cards)::int) INTO v_last_cards;
        IF array_length(p_cards, 1) <> array_length(v_last_cards, 1) THEN
            RAISE EXCEPTION '跟牌張數必須與上一手相同';
        END IF;

        v_last_eval := public.evaluate_big2_hand(v_last_cards);
        IF (v_eval->>'weight')::int <= (v_last_eval->>'weight')::int THEN
            RAISE EXCEPTION '你的牌型不夠大，無法壓過上一手';
        END IF;
    END IF;

    SELECT COALESCE(array_agg(x ORDER BY x ASC), ARRAY[]::int[]) INTO v_new_hand
    FROM unnest(v_hand) AS x WHERE NOT (x = ANY(p_cards));

    UPDATE public.game_hands SET cards = to_jsonb(v_new_hand)
    WHERE game_id = p_game_id AND player_id = p_player_id;

    INSERT INTO public.game_moves (game_id, move_number, player_id, action_type, cards, play_type)
    VALUES (p_game_id, v_new_move_num, p_player_id, 'play', to_jsonb(p_cards), v_eval->>'type');

    IF array_length(v_new_hand, 1) IS NULL OR array_length(v_new_hand, 1) = 0 THEN
        SELECT ARRAY(SELECT jsonb_array_elements_text(cards)::int) INTO v_opponent_hand
        FROM public.game_hands WHERE game_id = p_game_id AND player_id = v_opponent_id;
        
        v_opp_rem := COALESCE(array_length(v_opponent_hand, 1), 0);
        SELECT count(*) INTO v_two_count FROM unnest(v_opponent_hand) AS x WHERE (x / 4) = 12;
        v_score := v_opp_rem * (power(2, v_two_count)::int);

        UPDATE public.games SET
            status = 'finished',
            winner_id = p_player_id,
            finish_reason = 'normal',
            player1_card_count = CASE WHEN p_player_id = v_game.player1_id THEN 0 ELSE v_opp_rem END,
            player2_card_count = CASE WHEN p_player_id = v_game.player2_id THEN 0 ELSE v_opp_rem END,
            last_play_by = p_player_id,
            last_played_cards = to_jsonb(p_cards),
            last_play_type = v_eval->>'type',
            discard_pile = v_game.discard_pile || to_jsonb(p_cards),
            move_number = v_new_move_num,
            score_summary = jsonb_build_object(
                'loser_remaining_cards', v_opp_rem,
                'loser_twos_count', v_two_count,
                'multiplier', power(2, v_two_count)::int,
                'final_score', v_score
            ),
            updated_at = NOW()
        WHERE id = p_game_id;

        RETURN jsonb_build_object('status', 'finished', 'move_number', v_new_move_num, 'notify_player_id', v_opponent_id);
    END IF;

    UPDATE public.games SET
        current_turn = v_opponent_id,
        last_play_by = p_player_id,
        last_played_cards = to_jsonb(p_cards),
        last_play_type = v_eval->>'type',
        discard_pile = v_game.discard_pile || to_jsonb(p_cards),
        player1_card_count = CASE WHEN p_player_id = v_game.player1_id THEN array_length(v_new_hand, 1) ELSE v_game.player1_card_count END,
        player2_card_count = CASE WHEN p_player_id = v_game.player2_id THEN array_length(v_new_hand, 1) ELSE v_game.player2_card_count END,
        move_number = v_new_move_num,
        updated_at = NOW()
    WHERE id = p_game_id;

    RETURN jsonb_build_object('status', 'ok', 'move_number', v_new_move_num, 'notify_player_id', v_opponent_id);
END;
$$;

-- 7. 投降結束牌局
CREATE OR REPLACE FUNCTION public.surrender_game(p_game_id UUID, p_player_id UUID, p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_game RECORD;
    v_opponent_id UUID;
    v_my_hand INT[];
    v_rem INT;
    v_two_count INT;
    v_score INT;
    v_new_move_num INT;
BEGIN
    IF NOT public.verify_player(p_player_id, p_token) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
    IF v_game IS NULL OR v_game.status <> 'playing' THEN
        RAISE EXCEPTION '目前無法投降';
    END IF;

    IF p_player_id <> v_game.player1_id AND p_player_id <> v_game.player2_id THEN
        RAISE EXCEPTION '你不在此房間中';
    END IF;

    v_opponent_id := CASE WHEN p_player_id = v_game.player1_id THEN v_game.player2_id ELSE v_game.player1_id END;
    v_new_move_num := v_game.move_number + 1;

    SELECT ARRAY(SELECT jsonb_array_elements_text(cards)::int) INTO v_my_hand
    FROM public.game_hands WHERE game_id = p_game_id AND player_id = p_player_id;
    
    v_rem := COALESCE(array_length(v_my_hand, 1), 0);
    SELECT count(*) INTO v_two_count FROM unnest(v_my_hand) AS x WHERE (x / 4) = 12;
    v_score := GREATEST(v_rem, 1) * (power(2, v_two_count)::int);

    UPDATE public.games SET
        status = 'finished',
        winner_id = v_opponent_id,
        finish_reason = 'surrender',
        move_number = v_new_move_num,
        score_summary = jsonb_build_object(
            'loser_remaining_cards', v_rem,
            'loser_twos_count', v_two_count,
            'multiplier', power(2, v_two_count)::int,
            'final_score', v_score,
            'surrendered', true
        ),
        updated_at = NOW()
    WHERE id = p_game_id;

    INSERT INTO public.game_moves (game_id, move_number, player_id, action_type)
    VALUES (p_game_id, v_new_move_num, p_player_id, 'surrender');

    RETURN jsonb_build_object('status', 'finished', 'move_number', v_new_move_num, 'notify_player_id', v_opponent_id);
END;
$$;

-- 8. 結束後換到下一局 (Rematch)
CREATE OR REPLACE FUNCTION public.request_rematch(p_old_game_id UUID, p_player_id UUID, p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_old_game RECORD;
    v_new_game_id UUID;
    v_res JSONB;
BEGIN
    IF NOT public.verify_player(p_player_id, p_token) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    SELECT * INTO v_old_game FROM public.games WHERE id = p_old_game_id FOR UPDATE;
    IF v_old_game IS NULL OR v_old_game.status <> 'finished' THEN
        RAISE EXCEPTION '牌局尚未結束';
    END IF;

    IF v_old_game.next_game_id IS NOT NULL THEN
        UPDATE public.games SET
            player2_id = CASE WHEN player1_id <> p_player_id THEN p_player_id ELSE player2_id END,
            updated_at = NOW()
        WHERE id = v_old_game.next_game_id;

        PERFORM public.toggle_ready(v_old_game.next_game_id, p_player_id, p_token);
        RETURN jsonb_build_object('next_game_id', v_old_game.next_game_id);
    END IF;

    v_res := public.create_game(p_player_id, p_token);
    v_new_game_id := (v_res->>'game_id')::uuid;

    UPDATE public.games SET next_game_id = v_new_game_id WHERE id = p_old_game_id;
    PERFORM public.toggle_ready(v_new_game_id, p_player_id, p_token);

    RETURN jsonb_build_object('next_game_id', v_new_game_id);
END;
$$;

-- 9. 斷線重連與安全網輪詢同步快照
CREATE OR REPLACE FUNCTION public.sync_game_state(
    p_game_id UUID,
    p_player_id UUID,
    p_token TEXT,
    p_last_seen_move INT DEFAULT -1
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_game RECORD;
    v_my_cards JSONB := '[]'::jsonb;
    v_p1 JSONB;
    v_p2 JSONB;
    v_moves JSONB;
    v_messages JSONB;
BEGIN
    IF NOT public.verify_player(p_player_id, p_token) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    SELECT * INTO v_game FROM public.games WHERE id = p_game_id;
    IF v_game IS NULL THEN
        RAISE EXCEPTION '找不到牌局';
    END IF;

    IF p_last_seen_move >= 0 AND v_game.move_number = p_last_seen_move THEN
        RETURN jsonb_build_object('has_update', false, 'move_number', v_game.move_number);
    END IF;

    SELECT COALESCE(cards, '[]'::jsonb) INTO v_my_cards
    FROM public.game_hands WHERE game_id = p_game_id AND player_id = p_player_id;

    SELECT jsonb_build_object('id', id, 'display_name', display_name, 'avatar_icon', avatar_icon, 'theme_color', theme_color)
    INTO v_p1 FROM public.players WHERE id = v_game.player1_id;

    IF v_game.player2_id IS NOT NULL THEN
        SELECT jsonb_build_object('id', id, 'display_name', display_name, 'avatar_icon', avatar_icon, 'theme_color', theme_color)
        INTO v_p2 FROM public.players WHERE id = v_game.player2_id;
    END IF;

    SELECT COALESCE(jsonb_agg(m ORDER BY m.move_number ASC), '[]'::jsonb) INTO v_moves
    FROM public.game_moves m
    WHERE m.game_id = p_game_id AND m.move_number > GREATEST(p_last_seen_move, 0);

    IF p_last_seen_move < 0 THEN
        SELECT COALESCE(jsonb_agg(msg ORDER BY msg.id ASC), '[]'::jsonb) INTO v_messages
        FROM (
            SELECT id, sender_id, content, created_at
            FROM public.game_messages WHERE game_id = p_game_id ORDER BY id DESC LIMIT 50
        ) msg;
    ELSE
        v_messages := '[]'::jsonb;
    END IF;

    RETURN jsonb_build_object(
        'has_update', true,
        'game', row_to_json(v_game),
        'my_cards', v_my_cards,
        'player1', v_p1,
        'player2', v_p2,
        'new_moves', v_moves,
        'messages', v_messages
    );
END;
$$;

-- 10. 取得大廳我的牌局列表
CREATE OR REPLACE FUNCTION public.get_my_games(p_player_id UUID, p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_list JSONB;
BEGIN
    IF NOT public.verify_player(p_player_id, p_token) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    SELECT COALESCE(jsonb_agg(item ORDER BY item.sort_priority ASC, item.updated_at DESC), '[]'::jsonb)
    INTO v_list
    FROM (
        SELECT 
            g.id,
            g.room_code,
            g.status,
            g.current_turn,
            g.player1_id,
            g.player2_id,
            g.player1_card_count,
            g.player2_card_count,
            g.winner_id,
            g.next_game_id,
            g.updated_at,
            CASE 
                WHEN g.status = 'playing' AND g.current_turn = p_player_id THEN 1
                WHEN g.status = 'waiting' THEN 2
                WHEN g.status = 'playing' THEN 3
                ELSE 4
            END AS sort_priority,
            jsonb_build_object('id', p1.id, 'display_name', p1.display_name, 'avatar_icon', p1.avatar_icon, 'theme_color', p1.theme_color) AS player1,
            CASE WHEN p2.id IS NOT NULL THEN
                jsonb_build_object('id', p2.id, 'display_name', p2.display_name, 'avatar_icon', p2.avatar_icon, 'theme_color', p2.theme_color)
            ELSE NULL END AS player2
        FROM public.games g
        JOIN public.players p1 ON g.player1_id = p1.id
        LEFT JOIN public.players p2 ON g.player2_id = p2.id
        WHERE g.player1_id = p_player_id OR g.player2_id = p_player_id
        LIMIT 30
    ) item;

    RETURN v_list;
END;
$$;

-- 11. 發送房間聊天訊息
CREATE OR REPLACE FUNCTION public.send_chat_message(
    p_game_id UUID,
    p_player_id UUID,
    p_token TEXT,
    p_content TEXT
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_msg RECORD;
BEGIN
    IF NOT public.verify_player(p_player_id, p_token) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    IF trim(p_content) = '' OR char_length(p_content) > 300 THEN
        RAISE EXCEPTION '訊息長度不符規定';
    END IF;

    INSERT INTO public.game_messages (game_id, sender_id, content)
    VALUES (p_game_id, p_player_id, trim(p_content))
    RETURNING * INTO v_msg;

    RETURN row_to_json(v_msg)::jsonb;
END;
$$;