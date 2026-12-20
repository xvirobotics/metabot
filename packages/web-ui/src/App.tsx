import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { AppShell } from './layout/AppShell';
import { Button, EmptyState, Spinner, ToastProvider } from './ui';
import styles from './App.module.css';

// Route-level code splitting: each route loads its own chunk on demand so the
// initial bundle only carries the shell. This cuts first-paint
// transfer dramatically (t5t/skills/agents/chat/markdown libs load only when
// visited). New routes (Overview / Settings) are lazy for the same reason.
const Overview = lazy(() => import('./routes/overview').then((m) => ({ default: m.Overview })));
const SettingsPage = lazy(() => import('./routes/settings').then((m) => ({ default: m.SettingsPage })));
const Home = lazy(() => import('./routes/home').then((m) => ({ default: m.Home })));
const MemoryPath = lazy(() => import('./routes/memory-path').then((m) => ({ default: m.MemoryPath })));
const SkillsList = lazy(() => import('./routes/skills-list').then((m) => ({ default: m.SkillsList })));
const SkillDetail = lazy(() => import('./routes/skill-detail').then((m) => ({ default: m.SkillDetail })));
const Search = lazy(() => import('./routes/search').then((m) => ({ default: m.Search })));
const T5tBoard = lazy(() => import('./routes/t5t-board').then((m) => ({ default: m.T5tBoard })));
const T5tProject = lazy(() => import('./routes/t5t-project').then((m) => ({ default: m.T5tProject })));
const Milestone1 = lazy(() => import('./prototype/pages/Milestone1'));
const AgentsList = lazy(() => import('./routes/agents').then((m) => ({ default: m.AgentsList })));
const Chat = lazy(() => import('./routes/chat').then((m) => ({ default: m.Chat })));

function RouteFallback() {
  return (
    <div className={styles.routeFallback}>
      <Spinner label="Loading page" />
    </div>
  );
}

function NotFound() {
  const nav = useNavigate();
  return (
    <div className={styles.notFound}>
      <EmptyState
        title="404 — no such route"
        description="The page you asked for does not exist. The Overview shows what is happening now."
        action={<Button onClick={() => nav('/')}>Back to Overview</Button>}
      />
    </div>
  );
}

// Legacy `/users` merged into the Memory hub's owners view (redesign §4.2).
// The legacy deep link `/users?u=<key>` keeps working by translating `u`
// into the hub's `owner` param.
function UsersRedirect() {
  const loc = useLocation();
  const u = new URLSearchParams(loc.search).get('u');
  const target = `/memory?view=owners${u ? `&owner=${encodeURIComponent(u)}` : ''}`;
  return <Navigate to={target} replace />;
}

export default function App() {
  return (
    <ToastProvider>
      <AppShell>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            {/* `/` is now the workspace surface; the old Home became the
                Memory hub landing at /memory (component reused as-is). */}
            <Route path="/" element={<Overview />} />
            <Route path="/memory" element={<Home />} />
            <Route path="/memory/*" element={<MemoryPath />} />
            {/* Orphan route merged into Memory (redesign §4.2): /users
                redirects into the hub's owners view; ?u= keeps working. */}
            <Route path="/users" element={<UsersRedirect />} />
            <Route path="/skills" element={<SkillsList />} />
            <Route path="/skills/:name" element={<SkillDetail />} />
            <Route path="/t5t" element={<T5tBoard />} />
            <Route path="/t5t/:slug" element={<T5tProject />} />
            <Route path="/milestone-1" element={<Milestone1 />} />
            <Route path="/agents" element={<AgentsList />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/settings" element={<SettingsPage />} />
            {/* Token self-service lives in Settings now (redesign §4.2);
                the legacy /cli URL redirects to the CLI section anchor. */}
            <Route path="/cli" element={<Navigate to="/settings#cli" replace />} />
            <Route path="/search" element={<Search />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </AppShell>
    </ToastProvider>
  );
}
