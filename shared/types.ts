/** 前后端共享类型（契约见技术方案“Interface 与契约”）。 */
export type Side = 'red' | 'black';
export type PieceType = 'K' | 'A' | 'B' | 'N' | 'R' | 'C' | 'P';
export type Game = 'xiangqi' | 'poker';

export interface UserSelf { id: number; username: string; score: number; chips: number }

export interface LobbyRoom {
  id: string; game: Game; hostUsername: string; playerCount: number; capacity: number;
  status: 'waiting' | 'playing';
}

export interface Member { userId: number | null; username: string; isBot: boolean; connected: boolean }

export interface XPieceView { square: string; side: Side; revealed: boolean; type?: PieceType }

export interface XiangqiResult {
  winner: Side | null;
  reason: 'checkmate' | 'stalemate' | 'resign' | 'leave' | 'draw';
  scoreChanges: { userId: number; before: number; after: number }[];
}

export interface XiangqiView {
  mode: 'online' | 'bot';
  red: Member | null; black: Member | null;
  mySide: Side;
  pieces: XPieceView[];
  turn: Side;
  inCheck: Side | null;
  lastMove: { from: string; to: string; side: Side; revealedType?: PieceType; captured?: { side: Side; type: PieceType } } | null;
  captured: { side: Side; type: PieceType; wasHidden: boolean }[];
  drawOffer: { by: Side } | null;
  botThinking: boolean;
  result: XiangqiResult | null;
}

export type PokerPhase = 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'settling' | 'between-hands';

export interface PokerSeat {
  seat: number; userId: number | null; username: string; isBot: boolean; connected: boolean;
  chips: number; inHand: boolean; folded: boolean; allIn: boolean; committed: number; streetBet: number;
  lastAction: string | null; holeCards: string[] | null;
}

export interface LegalActions {
  fold: boolean; check: boolean; call: number | null;
  bet: { min: number; max: number } | null; raise: { min: number; max: number } | null; allin: number | null;
}

export interface HandResult {
  handNo: number;
  winners: { seat: number; amount: number; hand?: string; bestFive?: string[] }[];
  showdown: { seat: number; holeCards: string[] }[];
  wonWithoutShowdown: boolean;
}

export interface PokerView {
  phase: PokerPhase; handNo: number; seats: (PokerSeat | null)[]; mySeat: number | null;
  dealerSeat: number | null; smallBlindSeat: number | null; bigBlindSeat: number | null;
  board: string[]; pots: { amount: number; eligibleSeats: number[] }[]; currentBet: number;
  toActSeat: number | null; legalActions: LegalActions | null; lastHandResult: HandResult | null;
  nextHandAt: string | null;
}

export interface RoomView {
  id: string; game: Game; status: 'waiting' | 'playing' | 'finished'; version: number; hostUserId: number;
  members: Member[]; xiangqi: XiangqiView | null; poker: PokerView | null;
}

export interface ApiError { error: { code: string; message: string; fields?: Record<string, string>; currentRoomId?: string } }
