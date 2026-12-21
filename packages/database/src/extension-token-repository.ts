import { and, eq, gt, isNull } from 'drizzle-orm';

import type { DatabaseClient } from './client';
import { extensionAccessTokens, extensionAuthCodes, extensionRefreshTokens } from './schema';

export type NewExtensionAuthCode = {
  id: string; codeHash: string; ownerId: string; codeChallenge: string; state: string; redirectUri: string; expiresAt: Date;
};
export type NewExtensionToken = { id: string; tokenHash: string; ownerId: string; familyId: string; expiresAt: Date };

export class ExtensionTokenRepository {
  constructor(private readonly database: DatabaseClient) {}

  async createCode(input: NewExtensionAuthCode): Promise<void> {
    await this.database.insert(extensionAuthCodes).values(input);
  }

  async consumeCode(codeHash: string): Promise<{ ownerId: string; codeChallenge: string; state: string; redirectUri: string } | null> {
    const [row] = await this.database.update(extensionAuthCodes).set({ usedAt: new Date() })
      .where(and(eq(extensionAuthCodes.codeHash, codeHash), isNull(extensionAuthCodes.usedAt), gt(extensionAuthCodes.expiresAt, new Date())))
      .returning({ ownerId: extensionAuthCodes.ownerId, codeChallenge: extensionAuthCodes.codeChallenge, state: extensionAuthCodes.state, redirectUri: extensionAuthCodes.redirectUri });
    return row ?? null;
  }

  async createPair(access: NewExtensionToken, refresh: NewExtensionToken): Promise<void> {
    await this.database.transaction(async (tx) => {
      await tx.insert(extensionRefreshTokens).values(refresh);
      await tx.insert(extensionAccessTokens).values(access);
    });
  }

  async rotateRefreshToken(oldHash: string, access: NewExtensionToken, refresh: NewExtensionToken): Promise<{ ownerId: string; familyId: string } | null> {
    return this.database.transaction(async (tx) => {
      const [old] = await tx.select().from(extensionRefreshTokens).where(eq(extensionRefreshTokens.tokenHash, oldHash)).for('update');
      if (!old) return null;
      if (old.revokedAt || old.replacedByHash || old.expiresAt <= new Date()) {
        await tx.update(extensionRefreshTokens).set({ revokedAt: new Date() })
          .where(and(eq(extensionRefreshTokens.familyId, old.familyId), isNull(extensionRefreshTokens.revokedAt)));
        await tx.update(extensionAccessTokens).set({ revokedAt: new Date() })
          .where(and(eq(extensionAccessTokens.familyId, old.familyId), isNull(extensionAccessTokens.revokedAt)));
        return null;
      }
      await tx.update(extensionRefreshTokens).set({ replacedByHash: refresh.tokenHash, lastUsedAt: new Date() })
        .where(eq(extensionRefreshTokens.tokenHash, oldHash));
      await tx.insert(extensionRefreshTokens).values({ ...refresh, ownerId: old.ownerId, familyId: old.familyId });
      await tx.insert(extensionAccessTokens).values({ ...access, ownerId: old.ownerId, familyId: old.familyId });
      return { ownerId: old.ownerId, familyId: old.familyId };
    });
  }

  async revokeRefreshToken(tokenHash: string): Promise<boolean> {
    return this.database.transaction(async (tx) => {
      const [token] = await tx.select({ familyId: extensionRefreshTokens.familyId })
        .from(extensionRefreshTokens).where(eq(extensionRefreshTokens.tokenHash, tokenHash)).for('update');
      if (!token) return false;
      const now = new Date();
      await tx.update(extensionRefreshTokens).set({ revokedAt: now })
        .where(and(eq(extensionRefreshTokens.familyId, token.familyId), isNull(extensionRefreshTokens.revokedAt)));
      await tx.update(extensionAccessTokens).set({ revokedAt: now })
        .where(and(eq(extensionAccessTokens.familyId, token.familyId), isNull(extensionAccessTokens.revokedAt)));
      return true;
    });
  }

  async ownerForAccessToken(tokenHash: string): Promise<string | null> {
    const [token] = await this.database.select({ ownerId: extensionAccessTokens.ownerId })
      .from(extensionAccessTokens)
      .where(and(eq(extensionAccessTokens.tokenHash, tokenHash), isNull(extensionAccessTokens.revokedAt), gt(extensionAccessTokens.expiresAt, new Date())))
      .limit(1);
    return token?.ownerId ?? null;
  }
}
