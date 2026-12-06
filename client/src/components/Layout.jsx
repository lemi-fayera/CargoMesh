import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { NotificationBell } from './notifications/NotificationBell.jsx';

export function Layout({ children }) {
  const { status, user, organization, logout } = useAuth();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(null);

  async function handleLogout() {
    setIsLoggingOut(true);
    setLogoutError(null);
    try {
      await logout();
    } catch (error) {
      setLogoutError(error?.message || 'Unable to sign out. Please try again.');
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/" className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
                CM
              </div>
              <div>
                <span className="text-base font-semibold tracking-tight text-slate-900">
                  CargoMesh
                </span>
                <p className="text-xs text-slate-500">
                  B2B Freight Coordination &amp; Transportation Management
                </p>
              </div>
            </Link>

            {status === 'authenticated' && (
              <nav
                aria-label="Primary navigation"
                className="flex flex-wrap items-center gap-1 sm:ml-4"
              >
                <NavLink
                  to="/dashboard"
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`
                  }
                >
                  Workspace
                </NavLink>
                <NavLink
                  to="/transport-providers"
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`
                  }
                >
                  Transport Providers
                </NavLink>
                <NavLink
                  to="/vehicles"
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`
                  }
                >
                  Vehicles
                </NavLink>
                <NavLink
                  to="/drivers"
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`
                  }
                >
                  Drivers
                </NavLink>
                <NavLink
                  to="/shipments"
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`
                  }
                >
                  Shipments
                </NavLink>
                <NavLink
                  to="/assignments"
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`
                  }
                >
                  Assignments
                </NavLink>
                <NavLink
                  to="/organization"
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`
                  }
                >
                  Organization
                </NavLink>
              </nav>
            )}
          </div>

          <div className="flex items-center gap-3">
            {status === 'authenticated' && user ? (
              <>
                <NotificationBell />
                <div className="hidden text-right sm:block">
                  <p className="text-xs font-medium text-slate-900">{user.fullName}</p>
                  <p className="text-xs text-slate-500">{organization?.name}</p>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isLoggingOut ? 'Signing out...' : 'Sign out'}
                </button>
              </>
            ) : (
              <nav aria-label="Authentication navigation" className="flex items-center gap-2">
                <Link
                  to="/login"
                  className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  Register
                </Link>
              </nav>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        {logoutError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            {logoutError}
          </div>
        )}
        {children}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-col gap-1 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>CargoMesh Identity &amp; Organization Foundation</span>
          <span>REST API v1 &bull; React + Express + MongoDB</span>
        </div>
      </footer>
    </div>
  );
}
