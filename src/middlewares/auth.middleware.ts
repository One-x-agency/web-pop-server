import type { Request, Response, NextFunction } from 'express';
import db from '@/shared/helpers/database.helper.js';
import { decodeJWTToken } from '@/shared/utilities/token.js';
import { TOKEN_TYPES } from '@/modules/auth/auth.constant.js';
import Logger from '@/shared/configs/logger.js';

export const authMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }

    const token = authHeader.split('Bearer ')[1];

    // 1. Verify our local JWT Token
    const payload = await decodeJWTToken<{ user_id: string; type: string }>(token);

    if (!payload || !payload.user_id || payload.type !== TOKEN_TYPES.USER_ACCESS_TOKEN) {
      return res.status(401).json({ success: false, message: 'Invalid or expired token' });
    }

    // 2. Fetch user from DB — only safe columns; req.user is returned verbatim
    // by /auth/me, so it must never carry password_hash.
    const user = await db.queryOne(
      'SELECT id, name, email, avatar_url, created_at FROM users WHERE id = $1',
      [payload.user_id]
    );

    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }

    req.user = user as Express.AuthUser;
    next();
  } catch (error) {
    Logger.error(`Auth Middleware Error: ${error}`);
    res.status(401).json({ success: false, message: 'Invalid token' });
  }
};
