// Interfaces for everything the API buys or calls outside (spec 10). Features depend on these, never on a vendor.

/** A send that did not happen. `retryable` when Meta asked us to try again (429 or 5xx). */
export class SendError extends Error {
  readonly retryable: boolean;

  constructor(retryable: boolean) {
    super('send failed');
    this.retryable = retryable;
  }
}

export interface WhatsAppProvider {
  /** Send the 4-digit code with the AUTHENTICATION template. */
  sendOtp(phone: string, code: string): Promise<{ messageId: string }>;
  /** Send an approved marketing template (campaign blasts). */
  sendTemplate(phone: string, templateId: string, vars: Record<string, string>): Promise<{ messageId: string }>;
}

export interface TurnstileVerifier {
  verify(token: string, ip: string): Promise<boolean>;
}

export interface PaymentProvider {
  createOrder(amountPaise: number, receipt: string): Promise<{ orderId: string }>;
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
}

export interface EmailProvider {
  send(to: string, subject: string, text: string): Promise<void>;
}

export interface Providers {
  whatsapp: WhatsAppProvider;
  turnstile: TurnstileVerifier;
  payments: PaymentProvider;
  sarvam: SarvamAIProvider;
  email: EmailProvider;
}
