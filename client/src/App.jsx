import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute, PublicOnlyRoute } from './components/RouteGuards.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { RegisterPage } from './pages/RegisterPage.jsx';
import { TransportProvidersPage } from './pages/TransportProvidersPage.jsx';
import { VehiclesPage } from './pages/VehiclesPage.jsx';
import { DriversPage } from './pages/DriversPage.jsx';
import { ShipmentsPage } from './pages/ShipmentsPage.jsx';
import { AssignmentsPage } from './pages/AssignmentsPage.jsx';
import { OrganizationSettingsPage } from './pages/OrganizationSettingsPage.jsx';

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<PublicOnlyRoute />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/transport-providers" element={<TransportProvidersPage />} />
          <Route path="/vehicles" element={<VehiclesPage />} />
          <Route path="/drivers" element={<DriversPage />} />
          <Route path="/shipments" element={<ShipmentsPage />} />
          <Route path="/assignments" element={<AssignmentsPage />} />
          <Route path="/organization" element={<OrganizationSettingsPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </AuthProvider>
  );
}
