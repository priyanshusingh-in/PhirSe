import { z } from 'zod';
import { languageSchema, type Language } from './fields';
import { campaignStatusSchema } from './states';

export const CAMPAIGN_SCOPES = ['CAFE_ONLY', 'NETWORK_ALL'] as const;
export const campaignScopeSchema = z.enum(CAMPAIGN_SCOPES);
export type CampaignScope = z.infer<typeof campaignScopeSchema>;

export const CAMPAIGN_SEGMENTS = ['ALL', 'WINNERS', 'NON_WINNERS'] as const;
export const campaignSegmentSchema = z.enum(CAMPAIGN_SEGMENTS);
export type CampaignSegment = z.infer<typeof campaignSegmentSchema>;

/** Strict frequency cap (spec 3, option A), in days. */
export const GLOBAL_COOLDOWN_DAYS = 7;
export const CAFE_COOLDOWN_DAYS = 14;
export const NETWORK_COOLDOWN_DAYS = 14;

export const CAMPAIGN_MESSAGE_MAX = 500;

/** Line breaks, tabs and runs of spaces become one space, so the offer reads as one paragraph. */
export const campaignMessageSchema = z
  .string()
  .transform((text) => text.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(10).max(CAMPAIGN_MESSAGE_MAX));

/**
 * The email an offer is sent as, word for word. `id` is stored with each campaign and names its language.
 * The stop link goes last, on its own line, so the customer can always end the offers.
 */
export const CAMPAIGN_TEMPLATES = {
  en: {
    id: 'phirse_cafe_offer_en',
    subject: (cafeName: string) => `An offer from ${cafeName} on PhirSe`,
    intro: (cafeName: string) => `Hello from ${cafeName}!`,
    footer:
      'See you at the cafe, and play again for a new reward. You get this email because you agreed to offers on PhirSe. To stop them, use this link:',
  },
  hi: {
    id: 'phirse_cafe_offer_hi',
    subject: (cafeName: string) => `PhirSe पर ${cafeName} का ऑफ़र`,
    intro: (cafeName: string) => `नमस्ते! ${cafeName} की तरफ़ से:`,
    footer:
      'कैफ़े में मिलते हैं, फिर से खेलिए और नया इनाम जीतिए। यह ईमेल आपको इसलिए मिला क्योंकि आपने PhirSe पर ऑफ़र के लिए हाँ कहा था। बंद करने के लिए यह लिंक खोलें:',
  },
} as const;

/** Hinglish is written in Latin letters, so it uses the English email. */
export const templateFor = (language: Language) => CAMPAIGN_TEMPLATES[language === 'hi' ? 'hi' : 'en'];

/** The email as the customer reads it: its subject and its text. `stopLink` goes last. */
export const renderCampaign = (language: Language, cafeName: string, message: string, stopLink: string) => {
  const template = templateFor(language);
  return {
    subject: template.subject(cafeName),
    text: `${template.intro(cafeName)}\n\n${message}\n\n${template.footer}\n${stopLink}`,
  };
};

/** One-click starting points for the composer. The owner edits them before sending. */
export const CAMPAIGN_STARTERS: Readonly<Record<Language, readonly { label: string; text: string }[]>> = {
  en: [
    { label: 'Rainy day chai', text: 'Rain outside, chai inside. Get a free biscuit with every kulhad chai today till 7 pm.' },
    { label: 'Weekday evening', text: 'Monday to Thursday, 4 pm to 7 pm: buy one snack and the second is half price.' },
    { label: 'Weekend breakfast', text: 'This Saturday and Sunday, breakfast plates come with a filter coffee on us till 11 am.' },
    { label: 'Festival greeting', text: 'Festival greetings from all of us. Bring the family this week and dessert for the table is free.' },
  ],
  hi: [
    { label: 'बारिश और चाय', text: 'बाहर बारिश, अंदर गरम चाय। आज शाम 7 बजे तक हर कुल्हड़ चाय के साथ बिस्कुट मुफ़्त।' },
    { label: 'सोमवार से गुरुवार', text: 'सोमवार से गुरुवार, शाम 4 से 7 बजे: एक नाश्ता लीजिए, दूसरा आधे दाम पर।' },
    { label: 'वीकेंड नाश्ता', text: 'इस शनिवार और रविवार सुबह 11 बजे तक नाश्ते की हर प्लेट के साथ फ़िल्टर कॉफ़ी हमारी तरफ़ से।' },
    { label: 'त्योहार की शुभकामना', text: 'हम सबकी तरफ़ से त्योहार की शुभकामनाएँ। इस हफ़्ते परिवार के साथ आइए, मिठाई हमारी तरफ़ से।' },
  ],
  hinglish: [
    { label: 'Baarish aur chai', text: 'Bahar baarish, andar garam chai. Aaj shaam 7 baje tak har kulhad chai ke saath biscuit free.' },
    { label: 'Weekday shaam', text: 'Monday se Thursday, shaam 4 se 7: ek snack lijiye, doosra half price mein.' },
    { label: 'Weekend nashta', text: 'Is Saturday aur Sunday subah 11 baje tak nashte ki har plate ke saath filter coffee hamari taraf se.' },
    { label: 'Tyohaar wishes', text: 'Hum sabki taraf se tyohaar ki shubhkamnayein. Is hafte family ke saath aaiye, meetha hamari taraf se.' },
  ],
};

const targetFields = { scope: campaignScopeSchema, segment: campaignSegmentSchema };

/** `POST /v1/owner/campaigns/estimate` */
export const estimateRequestSchema = z.strictObject(targetFields);
export type EstimateRequest = z.infer<typeof estimateRequestSchema>;

export const estimateResponseSchema = z.object({
  recipientCount: z.int(),
  /** Offers that can go out now, inside the platform's 80-a-day cap. */
  sendNowCount: z.int(),
  /** Offers that wait for the next days because of the cap. */
  waitingCount: z.int(),
});
export type EstimateResponse = z.infer<typeof estimateResponseSchema>;

/** `POST /v1/owner/campaigns`. The same `requestId` never creates a campaign twice. */
export const createCampaignRequestSchema = z.strictObject({
  ...targetFields,
  language: languageSchema,
  message: campaignMessageSchema,
  requestId: z.uuid(),
});
export type CreateCampaignRequest = z.infer<typeof createCampaignRequestSchema>;

/** Recipients by what became of the message. Counts only. */
export const campaignProgressSchema = z.object({
  waiting: z.int(),
  sent: z.int(),
  failed: z.int(),
  skipped: z.int(),
});

export const campaignSchema = z.object({
  id: z.uuid(),
  scope: campaignScopeSchema,
  segment: campaignSegmentSchema,
  language: languageSchema,
  message: z.string(),
  recipientCount: z.int(),
  status: campaignStatusSchema,
  progress: campaignProgressSchema,
  createdAt: z.string(),
});
export type Campaign = z.infer<typeof campaignSchema>;

/** `GET /v1/owner/campaigns`: newest first, at most 50. */
export const campaignsResponseSchema = z.object({
  campaigns: z.array(campaignSchema),
  /** False until Super-Admin has set up and switched on the copy helper. */
  canImproveCopy: z.boolean(),
});
export type CampaignsResponse = z.infer<typeof campaignsResponseSchema>;

// ---- Copy helper

export const COPY_STYLES = ['Warm Local', 'Direct Offer', 'Hinglish Friendly'] as const;
export const COPY_DRAFT_MAX = 300;

/** `POST /v1/owner/campaigns/improve-copy` */
export const improveCopyRequestSchema = z.strictObject({
  draft: z.string().trim().min(5).max(COPY_DRAFT_MAX),
  language: languageSchema,
});
export type ImproveCopyRequest = z.infer<typeof improveCopyRequestSchema>;

export const improveCopyResponseSchema = z.object({
  drafts: z.array(z.object({ style: z.enum(COPY_STYLES), text: z.string().min(1).max(CAMPAIGN_MESSAGE_MAX) })).length(3),
});
export type ImproveCopyResponse = z.infer<typeof improveCopyResponseSchema>;

// ---- Translation

/** Languages an offer can be translated into (Sarvam Mayura codes). */
export const TRANSLATION_LANGUAGES = {
  'hi-IN': 'Hindi',
  'ta-IN': 'Tamil',
  'te-IN': 'Telugu',
  'kn-IN': 'Kannada',
  'ml-IN': 'Malayalam',
  'mr-IN': 'Marathi',
  'bn-IN': 'Bengali',
  'gu-IN': 'Gujarati',
  'pa-IN': 'Punjabi',
} as const;
export type TranslationLanguage = keyof typeof TRANSLATION_LANGUAGES;

/** `POST /v1/owner/campaigns/translate` */
export const translateRequestSchema = z.strictObject({
  text: z.string().trim().min(5).max(CAMPAIGN_MESSAGE_MAX),
  to: z.enum(Object.keys(TRANSLATION_LANGUAGES) as [TranslationLanguage, ...TranslationLanguage[]]),
});
export type TranslateRequest = z.infer<typeof translateRequestSchema>;

export const translateResponseSchema = z.object({ text: z.string().min(1).max(CAMPAIGN_MESSAGE_MAX) });
export type TranslateResponse = z.infer<typeof translateResponseSchema>;
