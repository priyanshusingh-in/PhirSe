import { createContext, useContext } from 'react';
import type { OwnerCafe } from '@phirse/shared';

import { ApiError, apiRequest, type RequestOptions, type ResponseSchema } from '../shared/request';

export const ownerRequest = <T,>(path: string, options: RequestOptions, schema: ResponseSchema<T>): Promise<T> =>
  apiRequest(`/v1/owner${path}`, options, schema);

export const PLAYER_ORIGIN = import.meta.env.VITE_PLAYER_ORIGIN ?? 'https://play.phirse.in';

export const errorText = (error: unknown): string => {
  if (!(error instanceof ApiError)) return 'Something went wrong. Try again.';
  if (error.code === 'NETWORK') return 'Could not reach PhirSe. Check your connection and try again.';
  if (error.code === 'VALIDATION_ERROR') return 'Check the fields and try again.';
  return error.message;
};

/** The signed-in cafe. A 401 anywhere drops back to the sign-in screen. */
export interface OwnerContextValue {
  cafe: OwnerCafe;
  setCafe: (cafe: OwnerCafe | null) => void;
}

export const OwnerContext = createContext<OwnerContextValue | null>(null);

export function useOwner(): OwnerContextValue {
  const value = useContext(OwnerContext);
  if (value === null) throw new Error('useOwner must be used inside a signed-in partner page');
  return value;
}
