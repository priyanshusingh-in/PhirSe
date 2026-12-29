// Interfaces for everything the API buys or calls outside (spec 10). Features depend on these, never on a vendor.

/**
 * What a failed send means for the queue:
 * - rate_limited: the provider asked us to try later; the queue retries with backoff.
 * - quota: the account's daily or monthly quota is spent; leave the recipient for the hourly sweep.
 * - not_accepted: nothing was sent (bad key or unverified domain); stop the run and keep the recipients waiting.
 * - refused: this recipient or payload is invalid; it will not succeed, so it fails for good.
 * - unknown: a timeout, a dropped connection or a server error; it may have been sent, so it is never sent again.
 */
export type SendErrorKind = 'rate_limited' | 'quota' | 'not_accepted' | 'refused' | 'unknown';

export class SendError extends Error {
  readonly kind: SendErrorKind;

  constructor(kind: SendErrorKind, message = 'send failed') {
    super(message);
    this.kind = kind;
  }
}

export interface GoogleProvider {
  /** Trade a sign-in code for the claims of Google's ID token. The caller checks the claims. Throws when refused. */
  exchangeCode(code: string, redirectUri: string): Promise<Record<string, unknown>>;
}

export interface PaymentProvider {
  createOrder(amountPaise: number, receipt: string): Promise<{ orderId: string }>;
  /** Is this the signature the payment window gives for this order and payment? */
  isCheckoutSignature(orderId: string, paymentId: string, signature: string): Promise<boolean>;
  /** Has the order's money been captured? Throws when the provider cannot be asked. */
  isOrderPaid(orderId: string): Promise<boolean>;
  /** Check the webhook signature and return the event, or throw if the signature is wrong. */
  parseWebhook(rawBody: string, signature: string): Promise<{ type: string; orderId: string }>;
}

export const COPY_STYLES = ['Warm Local', 'Direct Offer', 'Hinglish Friendly'] as const;

export interface SarvamAIProvider {
  improveCopy(input: {
    cafeName: string;
    draft: string;
    language: 'en' | 'hi' | 'hinglish';
  }): Promise<{ drafts: { style: (typeof COPY_STYLES)[number]; text: string }[] }>;
  /** `to` is a language code such as `ta-IN`; the source language is detected. */
  translate(input: { text: string; to: string }): Promise<{ text: string }>;
}

export interface EmailOptions {
  /** Extra message headers, such as List-Unsubscribe. */
  headers?: Record<string, string>;
  /** Makes a retried request send nothing twice on the provider's side. */
  idempotencyKey?: string;
}

export interface EmailProvider {
  /** Sends one email and returns the provider's id for it. Throws a SendError when it did not go. */
  send(to: string, subject: string, text: string, options?: EmailOptions): Promise<string>;
}

export interface Providers {
  google: GoogleProvider;
  payments: PaymentProvider;
  sarvam: SarvamAIProvider;
  email: EmailProvider;
}
