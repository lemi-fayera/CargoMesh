import EventEmitter from 'node:events';
import session from 'express-session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('server uncaughtException and controlled shutdown', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupMockedServerModule({ listening = true, closeDelayMs = 0 } = {}) {
    const closeIdleConnections = vi.fn();
    const closeAllConnections = vi.fn();
    const close = vi.fn((cb) => {
      mockHttpServer.listening = false;
      if (closeDelayMs > 0) {
        setTimeout(() => cb?.(), closeDelayMs);
      } else {
        cb?.();
      }
    });

    const mockHttpServer = Object.assign(new EventEmitter(), {
      listening,
      close,
      closeIdleConnections,
      closeAllConnections,
    });

    const disconnectDatabase = vi.fn().mockResolvedValue(undefined);
    const connectDatabase = vi.fn().mockResolvedValue(undefined);
    const loadAndValidateEnv = vi.fn().mockReturnValue({
      nodeEnv: 'test',
      port: 0,
      mongodbUri: 'mongodb://localhost:27017/cargomesh-test',
      corsOrigins: ['http://localhost:5173'],
    });
    const listen = vi.fn(() => {
      queueMicrotask(() => mockHttpServer.emit('listening'));
      return mockHttpServer;
    });

    vi.doMock('../app.js', () => ({
      createApp: () => ({ listen }),
    }));
    vi.doMock('connect-mongo', () => ({
      MongoStore: {
        create: vi.fn(() => new session.MemoryStore()),
      },
    }));
    vi.doMock('mongoose', () => ({
      default: {
        connection: {
          getClient: vi.fn(() => ({})),
        },
      },
    }));
    vi.doMock('../config/database.js', () => ({
      connectDatabase,
      disconnectDatabase,
    }));
    vi.doMock('../config/env.js', () => ({
      loadAndValidateEnv,
    }));

    return {
      mockHttpServer,
      disconnectDatabase,
      connectDatabase,
      close,
      closeIdleConnections,
      closeAllConnections,
    };
  }

  it('initiates controlled shutdown, closes HTTP & DB, and exits with code 1 on uncaughtException', async () => {
    const mocks = setupMockedServerModule({ listening: true });
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});

    const { registerProcessHandlers, startServer } = await import('../server.js');
    const fakeProcess = new EventEmitter();
    registerProcessHandlers(fakeProcess);
    await startServer();

    fakeProcess.emit('uncaughtException', new Error('Unexpected crash'));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(errorSpy).toHaveBeenCalledWith('[process] Uncaught exception: Unexpected crash');
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(mocks.closeAllConnections).toHaveBeenCalledTimes(1);
    expect(mocks.close.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.closeAllConnections.mock.invocationCallOrder[0],
    );
    expect(mocks.disconnectDatabase).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('initiates controlled shutdown and exits with code 1 on unhandledRejection', async () => {
    const mocks = setupMockedServerModule({ listening: true });
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});

    const { registerProcessHandlers, startServer } = await import('../server.js');
    const fakeProcess = new EventEmitter();
    registerProcessHandlers(fakeProcess);
    await startServer();

    fakeProcess.emit('unhandledRejection', new Error('Async failure'));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(errorSpy).toHaveBeenCalledWith('[process] Unhandled rejection: Async failure');
    expect(mocks.closeAllConnections).toHaveBeenCalledTimes(1);
    expect(mocks.disconnectDatabase).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('handles repeated shutdown triggers idempotently and escalates exit code to 1 on crash', async () => {
    const mocks = setupMockedServerModule({ listening: true, closeDelayMs: 25 });
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { shutdown, startServer } = await import('../server.js');
    await startServer();

    const first = shutdown('SIGINT', 0);
    const second = shutdown('uncaughtException', 1);
    const third = shutdown('SIGTERM', 0);

    expect(second).toBe(first);
    expect(third).toBe(first);

    await Promise.all([first, second, third]);

    expect(mocks.closeIdleConnections).toHaveBeenCalledTimes(1);
    expect(mocks.closeAllConnections).toHaveBeenCalledTimes(1);
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(mocks.disconnectDatabase).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('still disconnects database and exits with code 1 if HTTP server close errors', async () => {
    const mocks = setupMockedServerModule({ listening: true });
    mocks.close.mockImplementation((cb) => cb(new Error('close failure')));
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { shutdown, startServer } = await import('../server.js');
    await startServer();

    await shutdown('uncaughtException', 1);

    expect(mocks.disconnectDatabase).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('stops accepting requests on a real HTTP server socket after uncaughtException', async () => {
    vi.doUnmock('../app.js');
    vi.doUnmock('mongoose');
    const disconnectDatabase = vi.fn().mockResolvedValue(undefined);
    const connectDatabase = vi.fn().mockResolvedValue(undefined);
    const loadAndValidateEnv = vi.fn().mockReturnValue({
      nodeEnv: 'test',
      port: 0,
      mongodbUri: 'mongodb://localhost:27017/cargomesh-test',
      corsOrigins: ['http://localhost:5173'],
    });

    vi.doMock('../config/database.js', () => ({
      connectDatabase,
      disconnectDatabase,
      getDatabaseStatus: () => 'connected',
    }));
    vi.doMock('../config/env.js', () => ({
      loadAndValidateEnv,
    }));

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { registerProcessHandlers, startServer } = await import('../server.js');
    const fakeProcess = new EventEmitter();
    registerProcessHandlers(fakeProcess);

    const httpServer = await startServer();
    const { port } = httpServer.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const beforeCrash = await fetch(`${baseUrl}/api/v1/health`);
    expect(beforeCrash.status).toBe(200);

    fakeProcess.emit('uncaughtException', new Error('Socket test crash'));
    await vi.waitFor(() => {
      expect(exitSpy).toHaveBeenCalledWith(1);
    });

    expect(httpServer.listening).toBe(false);
    expect(disconnectDatabase).toHaveBeenCalledTimes(1);
    await expect(fetch(`${baseUrl}/api/v1/health`)).rejects.toThrow();
  });
});
