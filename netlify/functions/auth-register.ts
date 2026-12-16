import type { Handler } from '@netlify/functions';
import { jsonResponse } from './_lib/auth';

// Public account registration is permanently disabled.
// Athlete accounts are provisioned exclusively by STRYDE administrators via admin-users.
export const handler: Handler = async () => {
  return jsonResponse(403, {
    error: 'Public registration is disabled. Athlete accounts are provisioned by STRYDE administrators.',
  });
};
