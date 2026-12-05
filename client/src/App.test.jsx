import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.jsx';
import * as api from './services/api.js';
import { ApiError } from './services/api.js';

function renderAppAt(initialEntries = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <App />
    </MemoryRouter>,
  );
}

describe('CargoMesh Auth & Protected Workspace', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows authentication loading state and redirects unauthenticated users to /login', async () => {
    vi.spyOn(api, 'getApiBaseUrl').mockReturnValue('http://localhost:5000');
    vi.spyOn(api, 'fetchCurrentUser').mockRejectedValue(
      new ApiError('Authentication required.', { status: 401, code: 'UNAUTHORIZED' }),
    );

    renderAppAt(['/dashboard']);

    expect(screen.getByRole('status')).toHaveTextContent('Checking session...');

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sign in to CargoMesh' })).toBeInTheDocument();
    });
  });

  it('validates registration inputs and registers a new user + organization into the dashboard', async () => {
    vi.spyOn(api, 'getApiBaseUrl').mockReturnValue('http://localhost:5000');
    vi.spyOn(api, 'fetchCurrentUser').mockRejectedValue(
      new ApiError('Authentication required.', { status: 401, code: 'UNAUTHORIZED' }),
    );
    const registerSpy = vi.spyOn(api, 'registerAccount').mockResolvedValue({
      user: { id: 'u1', fullName: 'Mekdes Alemu', email: 'mekdes@example.com' },
      organization: { id: 'o1', name: 'Awash Freight PLC', slug: 'awash-freight-plc' },
      membership: { id: 'm1', role: 'organization_owner', status: 'active' },
    });
    vi.spyOn(api, 'fetchHealthStatus').mockResolvedValue({
      status: 'ok',
      service: 'cargomesh-api',
      database: { status: 'connected' },
      timestamp: '2026-12-05T12:00:00.000Z',
    });

    renderAppAt(['/register']);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Create your CargoMesh account' }),
      ).toBeInTheDocument();
    });

    // Submit invalid short password
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Mekdes Alemu' } });
    fireEvent.change(screen.getByLabelText('Work email'), { target: { value: 'mekdes@example.com' } });
    fireEvent.change(screen.getByLabelText('Organization name'), {
      target: { value: 'Awash Freight PLC' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Password must be between 12 and 128 characters.',
    );
    expect(registerSpy).not.toHaveBeenCalled();

    // Submit valid 12+ character passphrase
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'passphrase twelve chars' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(registerSpy).toHaveBeenCalledWith({
        fullName: 'Mekdes Alemu',
        email: 'mekdes@example.com',
        password: 'passphrase twelve chars',
        organizationName: 'Awash Freight PLC',
      });
      expect(screen.getByRole('heading', { name: 'CargoMesh Workspace' })).toBeInTheDocument();
      expect(screen.getAllByText('Mekdes Alemu').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('Awash Freight PLC').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('Organization Owner')).toBeInTheDocument();
    });
  });

  it('displays API error on invalid login and succeeds on valid credentials', async () => {
    vi.spyOn(api, 'getApiBaseUrl').mockReturnValue('http://localhost:5000');
    vi.spyOn(api, 'fetchCurrentUser').mockRejectedValue(
      new ApiError('Authentication required.', { status: 401, code: 'UNAUTHORIZED' }),
    );
    const loginSpy = vi
      .spyOn(api, 'loginAccount')
      .mockRejectedValueOnce(
        new ApiError('Invalid email or password.', { status: 401, code: 'INVALID_CREDENTIALS' }),
      )
      .mockResolvedValueOnce({
        user: { id: 'u2', fullName: 'Biniyam T', email: 'biniyam@example.com' },
        organization: { id: 'o2', name: 'Sheba Logistics', slug: 'sheba-logistics' },
        membership: { id: 'm2', role: 'organization_owner', status: 'active' },
      });
    vi.spyOn(api, 'fetchHealthStatus').mockResolvedValue({
      status: 'ok',
      service: 'cargomesh-api',
      database: { status: 'connected' },
      timestamp: '2026-12-05T12:05:00.000Z',
    });

    renderAppAt(['/login']);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sign in to CargoMesh' })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'biniyam@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Invalid email or password.');
    });

    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'correct-passphrase' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(loginSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('heading', { name: 'CargoMesh Workspace' })).toBeInTheDocument();
      expect(screen.getByText('ok')).toBeInTheDocument();
      expect(screen.getByText('connected')).toBeInTheDocument();
    });
  });

  it('redirects authenticated users away from /login, displays degraded health, and logs out', async () => {
    vi.spyOn(api, 'getApiBaseUrl').mockReturnValue('http://localhost:5000');
    vi.spyOn(api, 'fetchCurrentUser').mockResolvedValue({
      user: { id: 'u3', fullName: 'Tigist K', email: 'tigist@example.com' },
      organization: { id: 'o3', name: 'Modjo Cargo', slug: 'modjo-cargo' },
      membership: { id: 'm3', role: 'operations_manager', status: 'active' },
    });
    vi.spyOn(api, 'fetchHealthStatus').mockResolvedValue({
      status: 'degraded',
      service: 'cargomesh-api',
      database: { status: 'disconnected' },
      timestamp: '2026-12-05T12:10:00.000Z',
    });
    const logoutSpy = vi.spyOn(api, 'logoutAccount').mockResolvedValue({
      message: 'Logged out successfully.',
    });

    renderAppAt(['/login']);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'CargoMesh Workspace' })).toBeInTheDocument();
      expect(screen.getByText('Operations Manager')).toBeInTheDocument();
      expect(screen.getByText('Service degraded')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('heading', { name: 'Sign in to CargoMesh' })).toBeInTheDocument();
    });
  });
});
