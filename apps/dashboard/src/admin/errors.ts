import { AdminApiError } from './api';

/** Map an admin API failure to the exact copy. Server messages are never rendered. */
export function adminErrorText(error: unknown): string {
  if (error instanceof AdminApiError) {
    switch (error.code) {
      case 'PRICING_NOT_CONFIGURED':
        return 'Set pricing before going live.';
      case 'SECRET_NOT_CONFIGURED':
        return 'Save the key first.';
      case 'RATE_LIMITED':
        if (error.retryAfterSeconds === undefined) {
          return 'Too many tests. Try again later.';
        }
        {
          const minutes = Math.max(1, Math.ceil(error.retryAfterSeconds / 60));
          return `Too many tests. Try again in ${String(minutes)} minute${minutes === 1 ? '' : 's'}.`;
        }
      case 'VALIDATION_ERROR':
        return 'Check the fields and try again.';
      case 'NETWORK':
        return 'Could not reach PhirSe. Check your connection and try again.';
      case 'UNKNOWN':
        // A gateway status with no error-contract body means the API did not answer
        // (in dev, the Vite proxy returns 502 when the API process is down).
        if (error.status === 502 || error.status === 503 || error.status === 504) {
          return 'Could not reach PhirSe. Check your connection and try again.';
        }
        return 'Something went wrong. Try again.';
      default:
        return 'Something went wrong. Try again.';
    }
  }
  return 'Something went wrong. Try again.';
}
