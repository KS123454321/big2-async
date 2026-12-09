-- 1. 確保隱藏欄位存在
ALTER TABLE public.games 
ADD COLUMN IF NOT EXISTS p1_hidden BOOLEAN NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS p2_hidden BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. 重建大廳查詢函式：嚴格過濾已移除的牌局 (含 waiting / playing / finished 所有狀態)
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
        WHERE (g.player1_id = p_player_id AND COALESCE(g.p1_hidden, FALSE) = FALSE)
           OR (g.player2_id = p_player_id AND COALESCE(g.p2_hidden, FALSE) = FALSE)
        LIMIT 50
    ) item;

    RETURN v_list;
END;
$$;

-- 3. 強化移除牌局函式：支援移除等待中、進行中（自動投降）、已結束的牌局，並自動清理雙方皆移除或無人加入的空房
CREATE OR REPLACE FUNCTION public.remove_games(
    p_player_id UUID,
    p_token TEXT,
    p_game_ids UUID[],
    p_surrender_active BOOLEAN DEFAULT TRUE
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_gid UUID;
    v_game RECORD;
    v_notify_ids UUID[] := ARRAY[]::UUID[];
    v_opp UUID;
    v_new_p1_hidden BOOLEAN;
    v_new_p2_hidden BOOLEAN;
BEGIN
    IF NOT public.verify_player(p_player_id, p_token) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    FOREACH v_gid IN ARRAY p_game_ids LOOP
        SELECT * INTO v_game FROM public.games WHERE id = v_gid FOR UPDATE;
        IF v_game IS NOT NULL THEN
            -- 若牌局正在進行中且允許投降，先執行投降結算
            IF v_game.status = 'playing' AND p_surrender_active THEN
                PERFORM public.surrender_game(v_gid, p_player_id, p_token);
                v_opp := CASE WHEN p_player_id = v_game.player1_id THEN v_game.player2_id ELSE v_game.player1_id END;
                IF v_opp IS NOT NULL THEN
                    v_notify_ids := array_append(v_notify_ids, v_opp);
                END IF;
            END IF;

            -- 若為尚未開始 (waiting) 且只有房主一人，直接刪除該筆房間釋放資料庫空間
            IF v_game.status = 'waiting' AND v_game.player2_id IS NULL AND v_game.player1_id = p_player_id THEN
                UPDATE public.games SET next_game_id = NULL WHERE next_game_id = v_gid;
                DELETE FROM public.games WHERE id = v_gid;
            ELSE
                -- 若為尚未開始且 player2 離開，將 player2 清空讓房主可繼續等別人，同時對 player2 隱藏
                v_new_p1_hidden := CASE WHEN v_game.player1_id = p_player_id THEN TRUE ELSE COALESCE(v_game.p1_hidden, FALSE) END;
                v_new_p2_hidden := CASE WHEN v_game.player2_id = p_player_id THEN TRUE ELSE COALESCE(v_game.p2_hidden, FALSE) END;

                -- 如果雙方都已移除此牌局，直接從資料庫清除節省免費額度
                IF v_new_p1_hidden AND (v_game.player2_id IS NULL OR v_new_p2_hidden) THEN
                    UPDATE public.games SET next_game_id = NULL WHERE next_game_id = v_gid;
                    DELETE FROM public.games WHERE id = v_gid;
                ELSE
                    UPDATE public.games SET
                        p1_hidden = v_new_p1_hidden,
                        p2_hidden = v_new_p2_hidden,
                        player2_id = CASE WHEN v_game.status = 'waiting' AND v_game.player2_id = p_player_id THEN NULL ELSE player2_id END,
                        player2_ready = CASE WHEN v_game.status = 'waiting' AND v_game.player2_id = p_player_id THEN FALSE ELSE player2_ready END,
                        updated_at = NOW()
                    WHERE id = v_gid;
                END IF;
            END IF;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('status', 'ok', 'notified_opponents', to_jsonb(v_notify_ids));
END;
$$;