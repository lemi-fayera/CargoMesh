import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.jsx';
import * as api from './services/api.js';

describe('App', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('renders loading state and then displays API and database health status', async () => {
    vi.spyOn(api, 'getApiBaseUrl').mockReturnValue('http://localhost:5000');
    vi.spyOn(api, 'fetchHealthStatus').mockResolvedValue({
      status: 'ok',
      service: 'cargomesh-api',
      database: { status: 'connected' },
      timestamp: '2026-12-05T11:30:00.000Z',
    });

    render(<App />);

    expect(screen.getByRole('status')).toHaveTextContent(
      'Checking API and database connectivity...',
    );

    await waitFor(() => {
      expect(screen.getByText('ok')).toBeInTheDocument();
      expect(screen.getByText('connected')).toBeInTheDocument();
      expect(screen.getByText('2026-12-05T11:30:00.000Z')).toBeInTheDocument();
    });
  });

  it('displays degraded state banner when database is disconnected', async () => {
    vi.spyOn(api, 'getApiBaseUrl').mockReturnValue('http://localhost:5000');
    vi.spyOn(api, 'fetchHealthStatus').mockResolvedValue({
      status: 'degraded',
      service: 'cargomesh-api',
      database: { status: 'disconnected' },
      timestamp: '2026-12-05T11:35:00.000Z',
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Service degraded')).toBeInTheDocument();
      expect(screen.getByText('degraded')).toBeInTheDocument();
      expect(screen.getByText('disconnected')).toBeInTheDocument();
    });
  });

  it('displays an error alert when the health request fails and retries on Refresh Status', async () => {
    vi.spyOn(api, 'getApiBaseUrl').mockReturnValue('http://localhost:5000');
    const fetchSpy = vi
      .spyOn(api, 'fetchHealthStatus')
      .mockRejectedValueOnce(new Error('Unable to reach the CargoMesh API server.'))
      .mockResolvedValueOnce({
        status: 'ok',
        service: 'cargomesh-api',
        database: { status: 'connected' },
        timestamp: '2026-12-05T11:40:00.000Z',
      });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Unable to reach the CargoMesh API server.',
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Refresh Status' }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByText('ok')).toBeInTheDocument();
      expect(screen.getByText('connected')).toBeInTheDocument();
    });
  });
});
