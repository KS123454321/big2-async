import { store } from '../store.js';

export function evaluateHand(cards) {
  const len = cards.length;
  if (![1, 2, 3, 5].includes(len)) {
    return { valid: false, error: '大老二只能出 1、2、3 或 5 張牌' };
  }

  const sorted = [...cards].sort((a, b) => a - b);
  if (new Set(sorted).size !== len) {
    return { valid: false, error: '包含重複的牌' };
  }

  const ranks = sorted.map((c) => Math.floor(c / 4));
  const suits = sorted.map((c) => c % 4);

  if (len === 1) return { valid: true, type: 'single', weight: sorted[0] };
  if (len === 2) {
    return ranks[0] === ranks[1]
      ? { valid: true, type: 'pair', weight: sorted[1] }
      : { valid: false, error: '兩張牌點數必須相同' };
  }
  if (len === 3) {
    return ranks[0] === ranks[1] && ranks[1] === ranks[2]
      ? { valid: true, type: 'triple', weight: sorted[2] }
      : { valid: false, error: '三張牌點數必須相同' };
  }

  const isFlush = suits.every((s) => s === suits[0]);
  let isStraight = false;
  let straightHigh = 0;

  if (
    ranks[0] + 1 === ranks[1] &&
    ranks[1] + 1 === ranks[2] &&
    ranks[2] + 1 === ranks[3] &&
    ranks[3] + 1 === ranks[4]
  ) {
    isStraight = true;
    straightHigh = sorted[4];
  } else if (JSON.stringify(ranks) === '[0,1,2,11,12]' || JSON.stringify(ranks) === '[0,1,2,3,12]') {
    isStraight = true;
    straightHigh = sorted[4];
  }

  if (isFlush && isStraight) return { valid: true, type: 'straight_flush', weight: 400000 + straightHigh };
  if (ranks[0] === ranks[3] || ranks[1] === ranks[4]) return { valid: true, type: 'four_of_a_kind', weight: 300000 + ranks[2] * 10 };
  if ((ranks[0] === ranks[2] && ranks[3] === ranks[4]) || (ranks[0] === ranks[1] && ranks[2] === ranks[4])) {
    return { valid: true, type: 'full_house', weight: 200000 + ranks[2] * 10 };
  }
  if (isStraight) return { valid: true, type: 'straight', weight: 100000 + straightHigh };

  return { valid: false, error: '不合法的五張牌型（僅支援順子、葫蘆、鐵支、同花順）' };
}

class LocalAIGame {
  constructor() {
    this.active = false;
    this.aiProfile = {
      id: 'ai-bot',
      display_name: '大老二機器人',
      avatar_icon: '🤖',
      theme_color: '#3B82F6'
    };
    this.reset();
  }

  reset() {
    const deck = Array.from({ length: 52 }, (_, i) => i);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    this.myCards = deck.slice(0, 17).sort((a, b) => a - b);
    this.aiCards = deck.slice(17, 34).sort((a, b) => a - b);
    this.undealtCards = deck.slice(34, 52).sort((a, b) => a - b);

    const firstTurn = this.myCards[0] < this.aiCards[0] ? store.profile.id : this.aiProfile.id;
    const nowIso = new Date().toISOString();

    this.moves = [
      { move_number: 1, player_id: firstTurn, action_type: 'start', created_at: nowIso }
    ];

    this.game = {
      id: 'local-ai',
      room_code: 'AI單人',
      status: 'playing',
      player1_id: store.profile.id,
      player2_id: this.aiProfile.id,
      player1_ready: true,
      player2_ready: true,
      player1_card_count: 17,
      player2_card_count: 17,
      current_turn: firstTurn,
      last_play_by: firstTurn,
      last_played_cards: [],
      last_play_type: null,
      move_number: 1,
      winner_id: null,
      finish_reason: null,
      score_summary: null,
      next_game_id: null,
      updated_at: nowIso
    };
  }

  getSnapshot() {
    return {
      has_update: true,
      is_ai_mode: true,
      game: { ...this.game },
      my_cards: [...this.myCards],
      opponent_cards: this.game.status === 'finished' ? [...this.aiCards] : null,
      undealt_cards: this.game.status === 'finished' ? [...this.undealtCards] : null,
      player1: { ...store.profile },
      player2: { ...this.aiProfile },
      moves: [...this.moves],
      messages: [
        {
          id: 'ai-welcome',
          sender_id: this.aiProfile.id,
          content: '嗨！我是單人訓練 AI，本局不會產生房間號碼，祝你玩得開心！',
          created_at: new Date().toISOString()
        }
      ]
    };
  }

  playHumanMove(action, cards = []) {
    if (this.game.status !== 'playing' || this.game.current_turn !== store.profile.id) {
      throw new Error('現在不是你的回合');
    }

    const isFreeTurn = this.game.last_play_by === store.profile.id || this.game.last_played_cards.length === 0;
    const nowIso = new Date().toISOString();

    if (action === 'pass') {
      if (isFreeTurn) throw new Error('自由出牌回合不可喊過');
      this.game.current_turn = this.aiProfile.id;
      this.game.move_number += 1;
      this.game.updated_at = nowIso;
      this.moves.push({
        move_number: this.game.move_number,
        player_id: store.profile.id,
        action_type: 'pass',
        created_at: nowIso
      });
      return this.getSnapshot();
    }

    if (this.game.move_number === 1) {
      const minCard = Math.min(this.myCards[0], this.aiCards[0]);
      if (!cards.includes(minCard)) throw new Error('首家第一手必須包含手中最小牌');
    }

    const evalRes = evaluateHand(cards);
    if (!evalRes.valid) throw new Error(evalRes.error);

    if (!isFreeTurn) {
      if (cards.length !== this.game.last_played_cards.length) {
        throw new Error('跟牌張數必須與上一手相同');
      }
      const lastEval = evaluateHand(this.game.last_played_cards);
      if (evalRes.weight <= lastEval.weight) {
        throw new Error('你的牌型不夠大，無法壓過上一手');
      }
    }

    const sortedCards = [...cards].sort((a, b) => a - b);
    this.myCards = this.myCards.filter((c) => !sortedCards.includes(c));
    this.game.player1_card_count = this.myCards.length;
    this.game.last_play_by = store.profile.id;
    this.game.last_played_cards = sortedCards;
    this.game.last_play_type = evalRes.type;
    this.game.move_number += 1;
    this.game.updated_at = nowIso;

    this.moves.push({
      move_number: this.game.move_number,
      player_id: store.profile.id,
      action_type: 'play',
      cards: sortedCards,
      play_type: evalRes.type,
      created_at: nowIso
    });

    if (this.myCards.length === 0) {
      this.finishGame(store.profile.id, 'normal');
    } else {
      this.game.current_turn = this.aiProfile.id;
    }

    return this.getSnapshot();
  }

  executeAITurn() {
    if (this.game.status !== 'playing' || this.game.current_turn !== this.aiProfile.id) {
      return this.getSnapshot();
    }

    const isFreeTurn = this.game.last_play_by === this.aiProfile.id || this.game.last_played_cards.length === 0;
    const minCard = Math.min(this.myCards[0] ?? 99, this.aiCards[0] ?? 99);
    const mustIncludeMin = this.game.move_number === 1;
    const nowIso = new Date().toISOString();

    let chosenCards = null;
    const candidates = this.generateCombinations(this.aiCards);

    if (isFreeTurn) {
      for (const size of [5, 3, 2, 1]) {
        const validList = candidates[size].filter((c) => !mustIncludeMin || c.includes(minCard));
        if (validList.length > 0) {
          chosenCards = validList[0];
          break;
        }
      }
    } else {
      const targetLen = this.game.last_played_cards.length;
      const targetWeight = evaluateHand(this.game.last_played_cards).weight;
      const validList = candidates[targetLen].filter((c) => evaluateHand(c).weight > targetWeight);
      if (validList.length > 0) {
        chosenCards = validList[0];
      }
    }

    if (!chosenCards) {
      this.game.current_turn = store.profile.id;
      this.game.move_number += 1;
      this.game.updated_at = nowIso;
      this.moves.push({
        move_number: this.game.move_number,
        player_id: this.aiProfile.id,
        action_type: 'pass',
        created_at: nowIso
      });
      return this.getSnapshot();
    }

    const evalRes = evaluateHand(chosenCards);
    this.aiCards = this.aiCards.filter((c) => !chosenCards.includes(c));
    this.game.player2_card_count = this.aiCards.length;
    this.game.last_play_by = this.aiProfile.id;
    this.game.last_played_cards = chosenCards;
    this.game.last_play_type = evalRes.type;
    this.game.move_number += 1;
    this.game.updated_at = nowIso;

    this.moves.push({
      move_number: this.game.move_number,
      player_id: this.aiProfile.id,
      action_type: 'play',
      cards: chosenCards,
      play_type: evalRes.type,
      created_at: nowIso
    });

    if (this.aiCards.length === 0) {
      this.finishGame(this.aiProfile.id, 'normal');
    } else {
      this.game.current_turn = store.profile.id;
    }

    return this.getSnapshot();
  }

  surrender() {
    if (this.game.status === 'playing') {
      const nowIso = new Date().toISOString();
      this.game.move_number += 1;
      this.game.updated_at = nowIso;
      this.moves.push({
        move_number: this.game.move_number,
        player_id: store.profile.id,
        action_type: 'surrender',
        created_at: nowIso
      });
      this.finishGame(this.aiProfile.id, 'surrender');
    }
    return this.getSnapshot();
  }

  finishGame(winnerId, reason) {
    this.game.status = 'finished';
    this.game.winner_id = winnerId;
    this.game.finish_reason = reason;
    const loserCards = winnerId === store.profile.id ? this.aiCards : this.myCards;
    const rem = loserCards.length;
    const twos = loserCards.filter((c) => Math.floor(c / 4) === 12).length;
    const mult = Math.pow(2, twos);
    this.game.score_summary = {
      loser_remaining_cards: rem,
      loser_twos_count: twos,
      multiplier: mult,
      final_score: Math.max(rem, 1) * mult
    };
  }

  generateCombinations(hand) {
    const res = { 1: [], 2: [], 3: [], 5: [] };
    hand.forEach((c) => res[1].push([c]));

    const byRank = {};
    hand.forEach((c) => {
      const r = Math.floor(c / 4);
      if (!byRank[r]) byRank[r] = [];
      byRank[r].push(c);
    });

    const triples = [];
    const pairs = [];
    Object.values(byRank).forEach((group) => {
      if (group.length >= 2) {
        pairs.push([group[0], group[1]]);
        res[2].push([group[0], group[1]]);
      }
      if (group.length >= 3) {
        triples.push([group[0], group[1], group[2]]);
        res[3].push([group[0], group[1], group[2]]);
      }
      if (group.length === 4) {
        const kicker = hand.find((c) => !group.includes(c));
        if (kicker !== undefined) res[5].push([...group, kicker].sort((a, b) => a - b));
      }
    });

    triples.forEach((t) => {
      pairs.forEach((p) => {
        if (Math.floor(t[0] / 4) !== Math.floor(p[0] / 4)) {
          res[5].push([...t, ...p].sort((a, b) => a - b));
        }
      });
    });

    for (let r = 0; r <= 8; r++) {
      if (byRank[r] && byRank[r + 1] && byRank[r + 2] && byRank[r + 3] && byRank[r + 4]) {
        const straight = [byRank[r][0], byRank[r + 1][0], byRank[r + 2][0], byRank[r + 3][0], byRank[r + 4][0]];
        res[5].push(straight);
      }
    }

    res[5].sort((a, b) => evaluateHand(a).weight - evaluateHand(b).weight);
    return res;
  }
}

export const aiGame = new LocalAIGame();