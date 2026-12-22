import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, Link, NavLink, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/AuthContext.js";
import { trackLandingView, trackSessionStartOnce } from "./lib/analytics.js";
import { captureReferralCodeFromUrl } from "./lib/apiBase.js";
import { api } from "./lib/api.js";
import { initTheme } from "./lib/theme.js";
import { SiteSettingsProvider } from "./lib/SiteSettingsContext.js";

// Applied at module load, before first render, so a previously-chosen theme
// is in place for the very first paint instead of flashing light-then-dark.
initTheme();
import { QuestionFeedPage } from "./pages/QuestionFeedPage.js";
import { AllQuestionsPage } from "./pages/AllQuestionsPage.js";
import { QuestionDetailPage } from "./pages/QuestionDetailPage.js";
import { CreateQuestionPage } from "./pages/CreateQuestionPage.js";
import { MyQuestionsPage } from "./pages/MyQuestionsPage.js";
import { MyPredictionsPage } from "./pages/MyPredictionsPage.js";
import { MyChallengesPage } from "./pages/MyChallengesPage.js";
import { ChallengePage } from "./pages/ChallengePage.js";
import { ProfilePage } from "./pages/ProfilePage.js";
import { PublicProfilePage } from "./pages/PublicProfilePage.js";
import { NotificationsPage } from "./pages/NotificationsPage.js";
import { RulesPage } from "./pages/RulesPage.js";
import { MyForecastStatsPage } from "./pages/MyForecastStatsPage.js";
import { PublicForecastStatsPage } from "./pages/PublicForecastStatsPage.js";
import { LoginPage } from "./pages/LoginPage.js";
import { RegisterPage } from "./pages/RegisterPage.js";
import { OAuthCallbackPage } from "./pages/OAuthCallbackPage.js";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage.js";
import { OnboardingPage } from "./pages/OnboardingPage.js";
import { PrivacyPage, TermsPage } from "./pages/LegalPages.js";
import { AdminPage } from "./pages/AdminPage.js";
import { LeaderboardPage } from "./pages/LeaderboardPage.js";
import { AboutPage } from "./pages/AboutPage.js";
import { GroupsPage } from "./pages/GroupsPage.js";
import { GroupDetailPage } from "./pages/GroupDetailPage.js";
import { JoinGroupPage } from "./pages/JoinGroupPage.js";
import { CircleStandingsSharePage } from "./pages/CircleStandingsSharePage.js";
import { LeaguePage, LeaguesIndexPage } from "./pages/LeaguesPage.js";
import { NotificationBell } from "./components/NotificationBell.js";
import { ThemeToggle } from "./components/ThemeToggle.js";
import { UserMenu } from "./components/UserMenu.js";
import { StreakBadge } from "./components/StreakBadge.js";

function TopBar() {
  const { user } = useAuth();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    if (user?.role !== "ADMIN") return;
    api
      .listQuestions({ status: "PENDING" })
      .then((rows) => setPendingCount(rows.length))
      .catch(() => {});
  }, [user?.role, location.pathname]);

  // Close the mobile menu automatically whenever the route changes, so
  // navigating from a link doesn't leave the panel stuck open underneath.
  const [lastPath, setLastPath] = useState(location.pathname);
  if (location.pathname !== lastPath) {
    setLastPath(location.pathname);
    if (menuOpen) setMenuOpen(false);
  }

  return (
    <div className="topbar-outer">
      <div className={user ? "topbar topbar--wide" : "topbar"}>
        <Link className="topbar__brand" to="/">
          <span className="topbar__brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 17l5-5 4 4 7-8" />
              <path d="M16 8h4v4" />
            </svg>
          </span>
          Mitro
        </Link>
        <nav className="topbar__primary-nav">
          <NavLink to="/" end className={({ isActive }) => (isActive ? "is-active" : "")}>
            Home
          </NavLink>
          <NavLink to="/leagues" className={({ isActive }) => (isActive ? "is-active" : "")}>
            Leagues
          </NavLink>
          {user && (
            <NavLink to="/leaderboard" className={({ isActive }) => (isActive ? "is-active" : "")}>
              Leaderboard
            </NavLink>
          )}
          {user && (
            <NavLink to="/groups" className={({ isActive }) => (isActive ? "is-active" : "")}>
              Circles
            </NavLink>
          )}
          <NavLink to="/about" className={({ isActive }) => (isActive ? "is-active" : "")}>
            About
          </NavLink>
          <NavLink to="/rules" className={({ isActive }) => (isActive ? "is-active" : "")}>
            Rules
          </NavLink>
          {user?.role === "ADMIN" && (
            <NavLink to="/admin" className={({ isActive }) => (isActive ? "is-active" : "")}>
              Moderation
              {pendingCount > 0 && <span className="nav-count">{pendingCount}</span>}
            </NavLink>
          )}
        </nav>
        <div className="topbar__nav">
          <Link className="btn" to="/new">
            <span aria-hidden="true">+</span> Ask question
          </Link>
          <ThemeToggle />
          {user ? (
            <>
              <StreakBadge />
              <NotificationBell />
              <UserMenu />
            </>
          ) : (
            <>
              <Link to="/login">Log in</Link>
              <Link to="/register">Sign up</Link>
            </>
          )}
        </div>
        <button
          type="button"
          className="topbar__burger"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
        >
          <span />
          <span />
          <span />
        </button>
      </div>

      {menuOpen && (
        <nav className="topbar__mobile-panel">
          <NavLink to="/" end className={({ isActive }) => (isActive ? "is-active" : "")}>
            Home
          </NavLink>
          <NavLink to="/leagues" className={({ isActive }) => (isActive ? "is-active" : "")}>
            Leagues
          </NavLink>
          {user && (
            <NavLink to="/leaderboard" className={({ isActive }) => (isActive ? "is-active" : "")}>
              Leaderboard
            </NavLink>
          )}
          {user && (
            <NavLink to="/groups" className={({ isActive }) => (isActive ? "is-active" : "")}>
              Circles
            </NavLink>
          )}
          <NavLink to="/about" className={({ isActive }) => (isActive ? "is-active" : "")}>
            About
          </NavLink>
          <NavLink to="/rules" className={({ isActive }) => (isActive ? "is-active" : "")}>
            Rules
          </NavLink>
          {user?.role === "ADMIN" && (
            <Link to="/admin">
              Moderation{pendingCount > 0 ? ` (${pendingCount})` : ""}
            </Link>
          )}
          <Link className="btn" to="/new">
            <span aria-hidden="true">+</span> Ask question
          </Link>
          <div className="topbar__mobile-panel-row">
            <ThemeToggle />
            {user && (
              <>
                <StreakBadge />
                <NotificationBell />
                <UserMenu />
              </>
            )}
          </div>
          {!user && (
            <>
              <Link to="/login">Log in</Link>
              <Link to="/register">Sign up</Link>
            </>
          )}
        </nav>
      )}
    </div>
  );
}

function RequireAuth({ children }: { children: JSX.Element }) {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  return children;
}

/** Login/signup pages make no sense once signed in. */
function GuestOnly({ children }: { children: JSX.Element }) {
  const { user } = useAuth();
  if (user) return <Navigate to="/" replace />;
  return children;
}

function RequireAdmin({ children }: { children: JSX.Element }) {
  const { user } = useAuth();
  if (!user || user.role !== "ADMIN") return <Navigate to="/" replace />;
  return children;
}

// Pages a signed-in user can reach before finishing onboarding (including invite/share deep-links).
const ONBOARDING_EXEMPT = ["/welcome", "/oauth/callback", "/forgot-password", "/privacy", "/terms", "/rules"];

function isOnboardingExemptPath(pathname: string): boolean {
  return (
    ONBOARDING_EXEMPT.includes(pathname) ||
    pathname.startsWith("/questions/") ||
    pathname.startsWith("/join/") ||
    pathname.startsWith("/groups/") ||
    pathname.startsWith("/leagues/")
  );
}

function AppShell() {
  const { user, needsOnboarding } = useAuth();
  const location = useLocation();
  useEffect(() => {
    trackSessionStartOnce();
    trackLandingView(location.pathname, location.search);
  }, [location.pathname, location.search]);
  if (needsOnboarding && !isOnboardingExemptPath(location.pathname)) {
    return <Navigate to="/welcome" state={{ from: location }} replace />;
  }
  return (
    <div className={user ? "app-shell app-shell--wide" : "app-shell"}>
      <Routes>
            <Route path="/" element={<QuestionFeedPage />} />
            <Route path="/questions" element={<AllQuestionsPage />} />
            <Route path="/questions/new" element={<Navigate to="/new" replace />} />
            <Route path="/questions/:id" element={<QuestionDetailPage />} />
            <Route path="/leagues" element={<LeaguesIndexPage />} />
            <Route path="/leagues/:slug" element={<LeaguePage />} />
            <Route
              path="/new"
              element={
                <RequireAuth>
                  <CreateQuestionPage />
                </RequireAuth>
              }
            />
            <Route
              path="/notifications"
              element={
                <RequireAuth>
                  <NotificationsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/me"
              element={
                <RequireAuth>
                  <ProfilePage />
                </RequireAuth>
              }
            />
            <Route
              path="/me/questions"
              element={
                <RequireAuth>
                  <MyQuestionsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/me/predictions"
              element={
                <RequireAuth>
                  <MyPredictionsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/me/challenges"
              element={
                <RequireAuth>
                  <MyChallengesPage />
                </RequireAuth>
              }
            />
            <Route path="/challenges/:code" element={<ChallengePage />} />
            <Route path="/u/:userId" element={<PublicProfilePage />} />
            <Route path="/profile/:userId" element={<PublicProfilePage />} />
            <Route path="/u/:userId/stats" element={<PublicForecastStatsPage />} />
            <Route
              path="/me/stats"
              element={
                <RequireAuth>
                  <MyForecastStatsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/login"
              element={
                <GuestOnly>
                  <LoginPage />
                </GuestOnly>
              }
            />
            <Route
              path="/register"
              element={
                <GuestOnly>
                  <RegisterPage />
                </GuestOnly>
              }
            />
            <Route path="/oauth/callback" element={<OAuthCallbackPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route
              path="/welcome"
              element={
                <RequireAuth>
                  <OnboardingPage />
                </RequireAuth>
              }
            />
            <Route
              path="/leaderboard"
              element={
                <RequireAuth>
                  <LeaderboardPage />
                </RequireAuth>
              }
            />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/rules" element={<RulesPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route
              path="/groups"
              element={
                <RequireAuth>
                  <GroupsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/groups/:id"
              element={
                <RequireAuth>
                  <GroupDetailPage />
                </RequireAuth>
              }
            />
            <Route path="/groups/join/:code" element={<JoinGroupPage />} />
            <Route path="/standings/:groupId" element={<CircleStandingsSharePage />} />
            <Route path="/questions/:id/vote/:userId" element={<VoteShareFallback />} />
            <Route path="/share/questions/:id/vote/:userId" element={<VoteShareFallback />} />
            <Route path="/share/questions/:id" element={<VoteShareFallback />} />
            <Route
              path="/admin"
              element={
                <RequireAdmin>
                  <AdminPage />
                </RequireAdmin>
              }
            />
            <Route
              path="*"
              element={
                <div className="card cjoin">
                  <h1>Page not found</h1>
                  <p className="muted-text">That link doesn't match a page on Mitro.</p>
                  <Link className="btn cjoin__cta" to="/">
                    Explore Mitro
                  </Link>
                </div>
              }
            />
      </Routes>
    </div>
  );
}

function VoteShareFallback() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const ref = searchParams.get("ref");
  const params = new URLSearchParams({ from: "share" });
  if (ref) params.set("ref", ref);
  return <Navigate to={id ? `/questions/${id}?${params.toString()}` : "/"} replace />;
}

export function App() {
  useEffect(() => {
    captureReferralCodeFromUrl();
  }, []);

  return (
    <AuthProvider>
      <SiteSettingsProvider>
        <BrowserRouter>
          <TopBar />
          <AppShell />
        </BrowserRouter>
      </SiteSettingsProvider>
    </AuthProvider>
  );
}
