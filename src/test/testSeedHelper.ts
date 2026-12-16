import { vi } from 'vitest';
import { cloudStore } from '../services/cloudStore';
import { buildSyntheticSeedData } from './syntheticFixtures';

export function seedCloudStoreForTest(): void {
  const {
    user,
    plan,
    templates,
    weeks,
    library,
    programmeTemplates,
    scheduledWorkouts,
    sessions,
    exerciseLogs,
    setRecords,
    sessionNotes,
  } = buildSyntheticSeedData();

  cloudStore.clear();
  cloudStore.setUser({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    hasAthleteAccess: true,
  });
  cloudStore.hydrateFromPayload({
    workoutPlans: [plan],
    workoutTemplates: templates,
    workoutWeeks: weeks,
    programmeTemplates,
    exerciseLibrary: library,
    scheduledWorkouts,
    sessions,
    exerciseLogs,
    setRecords,
    sessionNotes,
  });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/.netlify/functions/mutate')) {
        return new Response(JSON.stringify({ ok: true, newVersion: 2 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/.netlify/functions/auth-me')) {
        return new Response(
          JSON.stringify({
            authenticated: true,
            roleContext: 'athlete',
            user: {
              id: user.id,
              name: user.name,
              email: user.email,
              role: user.role,
              hasAthleteAccess: true,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/.netlify/functions/sessions')) {
        return new Response(
          JSON.stringify({
            workoutPlans: [plan],
            workoutTemplates: templates,
            workoutWeeks: weeks,
            programmeTemplates,
            exerciseLibrary: library,
            scheduledWorkouts,
            sessions,
            exerciseLogs,
            setRecords,
            sessionNotes,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    })
  );
}
