import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { adminMeResponseSchema, type AdminSummary } from '@phirse/shared';

import { AdminApiError, adminRequest, type AdminRequestOptions, type ResponseSchema } from './api';

export type AdminSessionState =
  | { kind: 'loading' }
  | { kind: 'signed-out'; ended: boolean }
  | { kind: 'signed-in'; admin: AdminSummary }
  | { kind: 'unavailable' };

interface AdminSessionContextValue {
  state: AdminSessionState;
  /** Ask `GET /auth/me` again (the "Try again" button on the unavailable screen). */
  check: () => Promise<void>;
  signedIn: (admin: AdminSummary) => void;
  signOut: () => Promise<void>;
  /** Mark the session as ended (a 401 from any admin call) without calling the API. */
  markEnded: () => void;
}

const AdminSessionContext = createContext<AdminSessionContextValue | null>(null);

const logoutResponseSchema: ResponseSchema<{ ok: boolean }> = {
  safeParse(input: unknown) {
    if (typeof input === 'object' && input !== null && 'ok' in input && input.ok === true) {
      return { success: true, data: { ok: true } };
    }
    return { success: false };
  },
};

/** Session shell for the whole `/admin` area. On mount it asks `GET /auth/me` exactly once. */
export function AdminSessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AdminSessionState>({ kind: 'loading' });

  const check = useCallback(async () => {
    try {
      const body = await adminRequest('/auth/me', {}, adminMeResponseSchema);
      setState({ kind: 'signed-in', admin: body.admin });
    } catch (error) {
      if (error instanceof AdminApiError && error.code === 'UNAUTHENTICATED') {
        setState({ kind: 'signed-out', ended: false });
      } else {
        setState({ kind: 'unavailable' });
      }
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const signedIn = useCallback((admin: AdminSummary) => {
    setState({ kind: 'signed-in', admin });
  }, []);

  const markEnded = useCallback(() => {
    setState({ kind: 'signed-out', ended: true });
  }, []);

  const signOut = useCallback(async () => {
    try {
      await adminRequest('/auth/logout', { method: 'POST' }, logoutResponseSchema);
    } catch (error) {
      if (error instanceof AdminApiError && error.code === 'UNAUTHENTICATED') {
        setState({ kind: 'signed-out', ended: false });
        return;
      }
      throw error;
    }
    setState({ kind: 'signed-out', ended: false });
  }, []);

  const value = useMemo<AdminSessionContextValue>(
    () => ({ state, check, signedIn, signOut, markEnded }),
    [state, check, signedIn, signOut, markEnded],
  );

  return <AdminSessionContext.Provider value={value}>{children}</AdminSessionContext.Provider>;
}

export function useAdminSession(): AdminSessionContextValue {
  const context = useContext(AdminSessionContext);
  if (context === null) {
    throw new Error('useAdminSession must be used inside AdminSessionProvider');
  }
  return context;
}

/**
 * `adminRequest` for screens: when any call fails with `UNAUTHENTICATED`, the session
 * becomes "signed out, ended" (so the sign-in screen shows its note) before the error
 * is rethrown.
 */
export function useAdminRequest() {
  const { markEnded } = useAdminSession();
  return useCallback(
    async <T,>(path: string, options: AdminRequestOptions, schema: ResponseSchema<T>): Promise<T> => {
      try {
        return await adminRequest(path, options, schema);
      } catch (error) {
        if (error instanceof AdminApiError && error.code === 'UNAUTHENTICATED') {
          markEnded();
        }
        throw error;
      }
    },
    [markEnded],
  );
}
