/** 业务错误：映射到契约中的错误码与 HTTP 状态。 */
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const E = {
  validation: (message: string, fields?: Record<string, string>) => new AppError(400, 'VALIDATION_ERROR', message, fields ? { fields } : {}),
  unauth: () => new AppError(401, 'UNAUTHENTICATED', '请先登录'),
  badCreds: () => new AppError(401, 'INVALID_CREDENTIALS', '用户名或密码错误'),
  origin: () => new AppError(403, 'FORBIDDEN_ORIGIN', '请求来源不被允许'),
  notInRoom: () => new AppError(403, 'NOT_IN_ROOM', '你不在这个房间中'),
  notHost: () => new AppError(403, 'NOT_HOST', '只有房主可以这样操作'),
  hooksDisabled: () => new AppError(403, 'TEST_HOOKS_DISABLED', '测试造数未开启'),
  roomNotFound: () => new AppError(404, 'ROOM_NOT_FOUND', '房间已不存在'),
  taken: () => new AppError(409, 'USERNAME_TAKEN', '该用户名已存在'),
  alreadyInRoom: (currentRoomId: string) => new AppError(409, 'ALREADY_IN_ROOM', '你已经在一个房间中', { currentRoomId }),
  full: () => new AppError(409, 'ROOM_FULL', '房间已满'),
  started: () => new AppError(409, 'GAME_STARTED', '对局已开始'),
  notYourTurn: () => new AppError(409, 'NOT_YOUR_TURN', '还没轮到你'),
  notActive: (message = '当前不能进行这个操作') => new AppError(409, 'GAME_NOT_ACTIVE', message),
  illegalMove: () => new AppError(422, 'ILLEGAL_MOVE', '这步棋不合规则'),
  illegalAction: (message: string) => new AppError(422, 'ILLEGAL_ACTION', message),
  notEnough: () => new AppError(409, 'NOT_ENOUGH_PLAYERS', '至少需要 2 名玩家才能开始'),
};
