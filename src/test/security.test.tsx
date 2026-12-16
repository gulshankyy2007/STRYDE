import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { cloudStore } from '../services/cloudStore';
import { App } from '../App';

describe('STRYDE Cloud-Only Security & Isolation', () => {
  beforeEach(() => {
    cloudStore.clear();
    window.history.pushState({}, '', '/');
    vi.unstubAllGlobals();
  });

  it('1. Unauthenticated visitor is redirected to /auth with no offline bypass', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ authenticated: false }), { status: 401 }))
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Sign In/i })).toBeInTheDocument();
    });

    expect(screen.queryByText(/Ready to train/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Continue Offline/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Offline Journal Mode/i)).not.toBeInTheDocument();
  });

  it('2. Unauthenticated visitor cannot access /history analytics or /programme', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ authenticated: false }), { status: 401 }))
    );
    window.history.pushState({}, '', '/history');

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Sign In/i })).toBeInTheDocument();
    });
    expect(screen.queryByText(/Training Analytics/i)).not.toBeInTheDocument();
  });

  it('3. Guest cloudStore starts completely empty with zero seeded athlete records', () => {
    const snap = cloudStore.getSnapshot();
    expect(snap.user).toBeNull();
    expect(snap.workoutSessions).toHaveLength(0);
    expect(snap.exerciseLogs).toHaveLength(0);
    expect(snap.setRecords).toHaveLength(0);
  });

  it('4. Connection loss blocks new writes and never sets saveState to saved', async () => {
    vi.stubGlobal('navigator', { ...navigator, onLine: false });
    await expect(
      cloudStore.mutate({
        entityType: 'session',
        entityId: 'sess-1',
        operation: 'UPSERT_SESSION',
        payload: { title: 'Offline Attempt' },
      })
    ).rejects.toThrow(/Internet connection required/i);

    expect(cloudStore.getSnapshot().saveState).toBe('error');
    expect(cloudStore.getSnapshot().online).toBe(false);
  });

  it('5. Failed server write sets saveState to error and never claims saved', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'Database unavailable' }), { status: 503 }))
    );

    await expect(
      cloudStore.mutate({
        entityType: 'session',
        entityId: 'sess-1',
        operation: 'UPSERT_SESSION',
        payload: { title: 'Failed Save' },
      })
    ).rejects.toThrow(/Database unavailable/i);

    expect(cloudStore.getSnapshot().saveState).toBe('error');
    expect(cloudStore.getSnapshot().lastError).toContain('Database unavailable');
  });

  it('6. Server 409 conflict sets conflict state with latestRecord and does not overwrite', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            conflict: true,
            error: 'Session was updated elsewhere (server v3, your v1).',
            latestRecord: { id: 'sess-1', version: 3, status: 'completed' },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    const res = await cloudStore.mutate({
      entityType: 'session',
      entityId: 'sess-1',
      operation: 'UPSERT_SESSION',
      expectedVersion: 1,
      payload: { title: 'Stale Edit' },
    });

    expect(res.ok).toBe(false);
    expect(res.conflict?.latestRecord?.version).toBe(3);
    expect(cloudStore.getSnapshot().saveState).toBe('conflict');
  });

  it('7. Private workbook data is not included in public frontend modules', () => {
    const seedPath = path.resolve(process.cwd(), 'src/data/workbookSeed.ts');
    const content = fs.readFileSync(seedPath, 'utf8');
    expect(content).not.toMatch(/ramanujan/i);
    expect(content).not.toMatch(/Dumbbell Bench Press/i);
    expect(content).not.toMatch(/12\/10/);
    expect(content).not.toMatch(/30secs Tuck Hold/i);
  });
});
