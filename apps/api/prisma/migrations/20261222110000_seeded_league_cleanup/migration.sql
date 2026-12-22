-- Seeded League Cleanup: explicit LeagueState, season start/end dates, and LeagueFollow
DO $$ BEGIN
  CREATE TYPE "LeagueState" AS ENUM ('LIVE', 'UPCOMING', 'OFF_SEASON', 'HIDDEN');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "League"
  ADD COLUMN IF NOT EXISTS "state" "LeagueState" NOT NULL DEFAULT 'UPCOMING',
  ADD COLUMN IF NOT EXISTS "seasonStartAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "seasonEndAt" TIMESTAMP(3);

-- Sync existing leagues cleanly: active leagues with open questions -> LIVE; active with 0 open -> UPCOMING; inactive -> HIDDEN
UPDATE "League" l
SET "state" = CASE
  WHEN l."isActive" = false THEN 'HIDDEN'::"LeagueState"
  WHEN EXISTS (
    SELECT 1 FROM "Question" q
    WHERE q."leagueId" = l.id AND q."groupId" IS NULL AND q.status = 'OPEN' AND q."closesAt" > NOW()
  ) THEN 'LIVE'::"LeagueState"
  ELSE 'UPCOMING'::"LeagueState"
END;

CREATE TABLE IF NOT EXISTS "LeagueFollow" (
  "id" TEXT NOT NULL,
  "leagueId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeagueFollow_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeagueFollow_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LeagueFollow_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LeagueFollow_leagueId_userId_key" ON "LeagueFollow"("leagueId", "userId");
CREATE INDEX IF NOT EXISTS "LeagueFollow_userId_idx" ON "LeagueFollow"("userId");
