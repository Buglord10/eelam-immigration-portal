import { Link, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Flag } from './components/ui';
import Home from './pages/Home';
import Login from './pages/Login';
import Onboarding from './pages/Onboarding';
import Verify from './pages/Verify';
import Dashboard from './pages/Dashboard';
import Apply from './pages/Apply';
import ApplicationDetail from './pages/ApplicationDetail';
import AdminApplications from './pages/admin/AdminApplications';
import AdminApplicationDetail from './pages/admin/AdminApplicationDetail';
import AdminRegister from './pages/admin/AdminRegister';
import AdminStatistics from './pages/admin/AdminStatistics';
import AdminOfficers from './pages/admin/AdminOfficers';
import AdminSettings from './pages/admin/AdminSettings';

function NotFound() {
  return (
    <Layout>
      <section className="container-page flex flex-col items-center py-20 text-center">
        <Flag className="h-16 w-auto" />
        <p className="kicker mt-6 text-royal-green">Page not found</p>
        <h1 className="mt-2 font-display text-4xl font-bold text-royal-burgundy">This page is not part of the portal</h1>
        <p className="mt-3 max-w-md text-sm text-muted">
          The address may be wrong or the page may have moved. Use the links below to continue.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link to="/" className="btn-primary">Return to the homepage</Link>
          <Link to="/dashboard" className="btn-outline">Go to my dashboard</Link>
        </div>
      </section>
    </Layout>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/onboarding" element={<Onboarding />} />
      <Route path="/verify" element={<Verify />} />
      <Route path="/verify/:code" element={<Verify />} />
      <Route path="/dashboard" element={<Dashboard />} />
      <Route path="/apply" element={<Apply />} />
      <Route path="/applications/:id" element={<ApplicationDetail />} />
      <Route path="/admin" element={<AdminApplications />} />
      <Route path="/admin/applications/:id" element={<AdminApplicationDetail />} />
      <Route path="/admin/register" element={<AdminRegister />} />
      <Route path="/admin/register/:userId" element={<AdminRegister />} />
      <Route path="/admin/statistics" element={<AdminStatistics />} />
      <Route path="/admin/officers" element={<AdminOfficers />} />
      <Route path="/admin/settings" element={<AdminSettings />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
