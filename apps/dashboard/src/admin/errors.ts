import { AdminApiError } from './api';

/** Map an API failure on the Launch gate page to the exact copy. Server messages are never rendered. */
export function launchGateErrorText(error: unknown): string {
  if (error instanceof AdminApiError) {
    switch (error.code) {
      case 'PRICING_NOT_CONFIGURED':
        return 'Set pricing before going live.';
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
