import type { NextFunction, Request, Response } from 'express';
import type { DatabaseClient } from '@/shared/helpers/database.helper.js';
import { STATUS_CODES } from '@/shared/constants/status-codes.js';
import { TOKEN_TYPES, ACCESS_TOKEN_TTL } from '../auth.constant.js';
import z from 'zod';
import bcrypt from 'bcryptjs';
import { createJWTToken } from '@/shared/utilities/token.js';

export const ValidationSchema = {
    body: z.object({
        // Registration lowercases the email, so login must too or mixed-case
        // logins never match the stored row.
        email: z.string().trim().toLowerCase().min(1).max(255),
        password: z.string().trim().min(5).max(255),
    }),
};

export async function Controller(
    req: Request,
    res: Response,
    next: NextFunction,
    db: DatabaseClient,
) {
    const { email, password } = req.body as z.infer<typeof ValidationSchema.body>;

    const user = await db.queryOne('SELECT * FROM users WHERE email = $1', [email]);

    // Same status and message for unknown email, OAuth-only account (no
    // password hash), and wrong password — anything else enumerates accounts.
    const isPasswordValid = user?.password_hash
        ? await bcrypt.compare(password, user.password_hash)
        : false;

    if (!user || !isPasswordValid)
        return res.status(STATUS_CODES.UNAUTHORIZED).json({ message: 'Invalid email or password' });

    const accessToken = await createJWTToken(
        { type: TOKEN_TYPES.USER_ACCESS_TOKEN, user_id: user.id },
        ACCESS_TOKEN_TTL,
    );

    return res.status(STATUS_CODES.OK).json({
        token: accessToken,
        user: {
            id: user.id,
            name: user.name,
            email: user.email,
        },
    });
}
