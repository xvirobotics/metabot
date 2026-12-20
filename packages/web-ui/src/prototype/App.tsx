import { lazy } from 'react';
import { Route, Routes } from 'react-router';
import Layout from './components/Layout';
import ProjectTreeHome from './pages/ProjectTreeHome';
const MyWorkspace = lazy(() => import('./pages/MyWorkspace'));
const Milestones = lazy(() => import('./pages/Milestones'));
const Projects = lazy(() => import('./pages/Projects'));
const ProjectDetail = lazy(() => import('./pages/ProjectDetail'));
const Analytics = lazy(() => import('./pages/Analytics'));
const People = lazy(() => import('./pages/People'));
const Memory = lazy(() => import('./pages/Memory'));
const Users = lazy(() => import('./pages/Users'));
const Skills = lazy(() => import('./pages/Skills'));
const SkillDetail = lazy(() => import('./pages/SkillDetail'));
const Agents = lazy(() => import('./pages/Agents'));
const Chat = lazy(() => import('./pages/Chat'));
const Cli = lazy(() => import('./pages/Cli'));
const BridgeInstall = lazy(() => import('./pages/BridgeInstall'));
const Search = lazy(() => import('./pages/Search'));
const Stub = lazy(() => import('./pages/Stub'));

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<ProjectTreeHome />} />
        <Route path="workspace" element={<MyWorkspace />} />
        <Route path="milestones" element={<Milestones />} />
        <Route path="milestones/:slug" element={<Milestones />} />
        <Route path="milestone-1" element={<Milestones defaultSlug="milestone-1" />} />
        <Route path="projects" element={<Projects />} />
        <Route path="projects/:slug" element={<ProjectDetail />} />
        {/* Backward-compatible T5T routes */}
        <Route path="t5t" element={<Projects />} />
        <Route path="t5t/:slug" element={<ProjectDetail />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="people" element={<People />} />
        <Route path="memory/*" element={<Memory />} />
        <Route path="users/*" element={<Users />} />
        <Route path="skills" element={<Skills />} />
        <Route path="skills/:name" element={<SkillDetail />} />
        <Route path="agents" element={<Agents />} />
        <Route path="chat" element={<Chat />} />
        <Route path="cli" element={<Cli />} />
        <Route path="bridge" element={<BridgeInstall />} />
        <Route path="search" element={<Search />} />
        <Route
          path="*"
          element={<Stub eyebrow="404" title="页面不存在" description="请从左侧导航返回项目工作台或其他模块。" />}
        />
      </Route>
    </Routes>
  );
}
