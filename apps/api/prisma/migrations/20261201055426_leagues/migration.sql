-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "leagueId" TEXT,
ADD COLUMN     "matchFixture" TEXT;

-- CreateTable
CREATE TABLE "League" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "shortName" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "season" TEXT,
    "tagline" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "League_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "League_slug_key" ON "League"("slug");

-- CreateIndex
CREATE INDEX "Question_leagueId_idx" ON "Question"("leagueId");

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed the two launch leagues; admins manage the rest from the Admin page.
INSERT INTO "League" ("id", "slug", "shortName", "name", "category", "season", "tagline", "sortOrder", "updatedAt") VALUES
  (gen_random_uuid()::text, 'ipl', 'IPL', 'Indian Premier League', 'Cricket', '2026', 'Match winners, Orange & Purple Cap races, most sixes, playoff spots and live flash rooms.', 0, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'epl', 'EPL', 'Premier League', 'Sports', '2026–27', 'Match winners, the title race, Golden Boot and live flash rooms.', 1, CURRENT_TIMESTAMP);
