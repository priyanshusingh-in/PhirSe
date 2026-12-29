import { AppError } from '../errors';
import type { Env } from '../env';
import { liveGoogle } from './google';
import { createMockProviders, DevOutbox } from './mock';
import { liveEmail } from './resend';
import type { Providers } from './types';

/** One outbox per isolate: enough for local runs and tests, never used outside mock mode. */
export const devOutbox = new DevOutbox();

export function isMockMode(env: Env): boolean {
  return env.DEV_MOCK_MODE === 'true';
}

/** Providers with no live adapter yet throw the moment they are used, so nothing pretends to send. */
const notConnected = (name: string) => (): never => {
  throw new Error(`${name} is not connected yet`);
};

export function createProviders(env: Env): Providers {
  if (isMockMode(env)) return createMockProviders(devOutbox);
  return {
    google: liveGoogle(env),
    email: liveEmail(env),
    payments: {
      createOrder: notConnected('Payments'),
      isCheckoutSignature: notConnected('Payments'),
      isOrderPaid: notConnected('Payments'),
      parseWebhook: notConnected('Payments'),
    },
    sarvam: { improveCopy: notConnected('The copy helper'), translate: notConnected('Translation') },
  };
}

/** Offers and owner mail need a sender. Check before anything is queued or sent. */
export function assertEmailReady(env: Env): void {
  if (!isMockMode(env) && !env.RESEND_API_KEY) {
    throw new AppError('SECRET_NOT_CONFIGURED', 'Email is not set up yet: the Resend API key is missing');
  }
}
