import { useSyncExternalStore } from 'react';
import type {
  ExerciseLog,
  LibraryExercise,
  ProgrammeTemplate,
  ScheduledWorkout,
  SessionNote,
  SetRecord,
  WorkoutPlan,
  WorkoutSession,
  WorkoutTemplate,
  WorkoutWeek,
} from '../types/workout';
import type { AuthenticatedUser } from './authSession';

export type SaveState = 'idle' | 'unsaved' | 'saving' | 'saved' | 'error' | 'conflict';

export interface CloudConflict {
  message: string;
  entityType: string;
  entityId: string;
  latestRecord?: Record<string, unknown>;
}

export interface MutationRequest {
  opId?: string;
  entityType:
    | 'session'
    | 'exerciseLog'
    | 'setRecord'
    | 'sessionNote'
    | 'scheduledWorkout'
    | 'workoutWeek'
    | 'libraryExercise'
    | 'programmeTemplate';
  entityId: string;
  operation:
    | 'UPSERT_SESSION'
    | 'UPSERT_EXERCISE_LOG'
    | 'DELETE_EXERCISE_LOG'
    | 'UPSERT_SET_RECORD'
    | 'DELETE_SET_RECORD'
    | 'UPSERT_SESSION_NOTE'
    | 'UPDATE_SCHEDULED_STATUS'
    | 'UPSERT_SCHEDULED_WORKOUT'
    | 'DELETE_SCHEDULED_WORKOUT'
    | 'UPSERT_WEEK'
    | 'DELETE_WEEK'
    | 'UPSERT_LIBRARY_EXERCISE'
    | 'UPSERT_PROGRAMME_TEMPLATE'
    | 'DELETE_PROGRAMME_TEMPLATE';
  payload: Record<string, unknown>;
  expectedVersion?: number;
}

export interface CloudStoreSnapshot {
  user: AuthenticatedUser | null;
  workoutPlans: WorkoutPlan[];
  workoutTemplates: WorkoutTemplate[];
  workoutWeeks: WorkoutWeek[];
  programmeTemplates: ProgrammeTemplate[];
  exerciseLibrary: LibraryExercise[];
  scheduledWorkouts: ScheduledWorkout[];
  workoutSessions: WorkoutSession[];
  exerciseLogs: ExerciseLog[];
  setRecords: SetRecord[];
  sessionNotes: SessionNote[];
  loading: boolean;
  hydrated: boolean;
  online: boolean;
  saveState: SaveState;
  lastSavedAt: string | null;
  lastError: string | null;
  conflict: CloudConflict | null;
  prefs: Record<string, string>;
}

function makeOpId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `op-${crypto.randomUUID()}`;
  }
  return `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const INITIAL_SNAPSHOT: CloudStoreSnapshot = {
  user: null,
  workoutPlans: [],
  workoutTemplates: [],
  workoutWeeks: [],
  programmeTemplates: [],
  exerciseLibrary: [],
  scheduledWorkouts: [],
  workoutSessions: [],
  exerciseLogs: [],
  setRecords: [],
  sessionNotes: [],
  loading: false,
  hydrated: false,
  online: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  saveState: 'idle',
  lastSavedAt: null,
  lastError: null,
  conflict: null,
  prefs: {},
};

class CloudStore {
  private snapshot: CloudStoreSnapshot = { ...INITIAL_SNAPSHOT };
  private listeners = new Set<() => void>();
  private lastFailedMutation: MutationRequest | null = null;
  private initialized = false;

  initConnectivityListeners() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    window.addEventListener('online', () => {
      this.setState({ online: true });
    });
    window.addEventListener('offline', () => {
      this.setState({ online: false });
    });
    window.addEventListener('beforeunload', (e) => {
      if (
        this.snapshot.saveState === 'unsaved' ||
        this.snapshot.saveState === 'saving' ||
        this.snapshot.saveState === 'error'
      ) {
        e.preventDefault();
      }
    });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): CloudStoreSnapshot => this.snapshot;

  private setState(patch: Partial<CloudStoreSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }

  setUser(user: AuthenticatedUser | null) {
    if (!user) {
      this.clear();
      return;
    }
    this.setState({ user });
  }

  clear() {
    this.lastFailedMutation = null;
    this.snapshot = {
      ...INITIAL_SNAPSHOT,
      online: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
    };
    for (const l of this.listeners) l();
  }

  markUnsaved() {
    if (this.snapshot.saveState !== 'saving') {
      this.setState({ saveState: 'unsaved', lastError: null });
    }
  }

  setPref(key: string, value: string) {
    this.setState({ prefs: { ...this.snapshot.prefs, [key]: value } });
  }

  hydrateFromPayload(data: Partial<CloudStoreSnapshot> & { sessions?: WorkoutSession[] }) {
    this.setState({
      workoutPlans: data.workoutPlans ?? [],
      workoutTemplates: data.workoutTemplates ?? [],
      workoutWeeks: data.workoutWeeks ?? [],
      programmeTemplates: data.programmeTemplates ?? [],
      exerciseLibrary: data.exerciseLibrary ?? [],
      scheduledWorkouts: data.scheduledWorkouts ?? [],
      workoutSessions: data.sessions ?? data.workoutSessions ?? [],
      exerciseLogs: data.exerciseLogs ?? [],
      setRecords: data.setRecords ?? [],
      sessionNotes: data.sessionNotes ?? [],
      loading: false,
      hydrated: true,
      conflict: null,
      lastError: null,
    });
  }

  async refreshFromCloud(fetchFn: typeof fetch = fetch): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setState({
        online: false,
        loading: false,
        lastError: 'Internet connection unavailable. Connect to load your training journal.',
      });
      return false;
    }
    this.setState({ loading: true, lastError: null });
    try {
      const res = await fetchFn('/.netlify/functions/sessions', {
        method: 'GET',
        credentials: 'include',
      });
      if (res.status === 401) {
        this.clear();
        window.dispatchEvent(new Event('stryde:auth-changed'));
        return false;
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Failed to load cloud data (${res.status})`);
      }
      const data = await res.json();
      this.hydrateFromPayload(data);
      return true;
    } catch (err) {
      this.setState({
        loading: false,
        lastError: err instanceof Error ? err.message : 'Unable to reach STRYDE server',
      });
      return false;
    }
  }

  async mutate(
    req: MutationRequest,
    applyOptimistic?: (snap: CloudStoreSnapshot) => Partial<CloudStoreSnapshot>,
    fetchFn: typeof fetch = fetch
  ): Promise<{ ok: boolean; newVersion?: number; conflict?: CloudConflict; error?: string }> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const msg = 'Internet connection required. Changes cannot be saved while offline.';
      this.lastFailedMutation = req;
      this.setState({ online: false, saveState: 'error', lastError: msg });
      throw new Error(msg);
    }

    const opId = req.opId ?? makeOpId();
    this.setState({ saveState: 'saving', lastError: null, conflict: null });

    try {
      const res = await fetchFn('/.netlify/functions/mutate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...req, opId }),
      });

      if (res.status === 401) {
        const msg = 'Session expired. Please sign in again.';
        this.setState({ saveState: 'error', lastError: msg });
        window.dispatchEvent(new Event('stryde:auth-changed'));
        throw new Error(msg);
      }

      const data = await res.json().catch(() => ({}));

      if (res.status === 409 && data.conflict) {
        const conflict: CloudConflict = {
          message: data.error || 'Record was modified in another session.',
          entityType: req.entityType,
          entityId: req.entityId,
          latestRecord: data.latestRecord,
        };
        this.setState({ saveState: 'conflict', conflict, lastError: conflict.message });
        return { ok: false, conflict, error: conflict.message };
      }

      if (!res.ok) {
        const msg = data.error || `Save failed (${res.status})`;
        this.lastFailedMutation = { ...req, opId };
        this.setState({ saveState: 'error', lastError: msg });
        throw new Error(msg);
      }

      // Server confirmed! Now commit the confirmed state into the store
      this.lastFailedMutation = null;
      const patch = applyOptimistic ? applyOptimistic(this.snapshot) : {};
      this.setState({
        ...patch,
        saveState: 'saved',
        lastSavedAt: new Date().toISOString(),
        lastError: null,
        conflict: null,
      });
      return { ok: true, newVersion: data.newVersion };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error while saving';
      this.lastFailedMutation = { ...req, opId };
      if (this.snapshot.saveState !== 'conflict') {
        this.setState({ saveState: 'error', lastError: msg });
      }
      throw err;
    }
  }

  async retryLastMutation(): Promise<boolean> {
    if (!this.lastFailedMutation) return false;
    await this.mutate(this.lastFailedMutation);
    await this.refreshFromCloud();
    return true;
  }

  dismissConflict() {
    this.setState({ conflict: null, saveState: 'idle' });
  }
}

export const cloudStore = new CloudStore();

export function useCloudStore(): CloudStoreSnapshot {
  return useSyncExternalStore(cloudStore.subscribe, cloudStore.getSnapshot);
}
