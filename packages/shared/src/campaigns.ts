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

/** WhatsApp refuses line breaks, tabs and runs of spaces inside a template variable, so they become one space. */
export const campaignMessageSchema = z
  .string()
  .transform((text) => text.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(10).max(CAMPAIGN_MESSAGE_MAX));

/**
 * The Meta marketing templates to register, word for word. `{{1}}` is the cafe name and `{{2}}` the message.
 * Neither variable is first or last, which Meta refuses. Each template has one URL button whose link ends in the
 * player's signed stop token.
 */
export const CAMPAIGN_TEMPLATES = {
  en: {
    id: 'phirse_cafe_offer_en',
    languageCode: 'en',
    body: 'Hello from {{1}}! {{2}} See you at the cafe, and play again for a new reward. You get this message because you agreed to offers on PhirSe. Reply STOP to end them.',
  },
  hi: {
    id: 'phirse_cafe_offer_hi',
    languageCode: 'hi',
    body: 'नमस्ते! {{1}} की तरफ़ से: {{2}} कैफ़े में मिलते हैं, फिर से खेलिए और नया इनाम जीतिए। यह संदेश आपको इसलिए मिला क्योंकि आपने PhirSe पर ऑफ़र के लिए हाँ कहा था। बंद करने के लिए STOP लिखें।',
  },
} as const;

/** Hinglish is written in Latin letters, so it uses the English template. */
export const templateFor = (language: Language) => CAMPAIGN_TEMPLATES[language === 'hi' ? 'hi' : 'en'];

/** The whole message as the customer reads it. One pass, so text that looks like a variable stays as typed. */
export const renderCampaign = (language: Language, cafeName: string, message: string): string =>
  templateFor(language).body.replace(/\{\{([12])\}\}/g, (_match, which) => (which === '1' ? cafeName : message));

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
  unitPricePaise: z.int(),
  totalCostPaise: z.int(),
  walletBalancePaise: z.int(),
});
export type EstimateResponse = z.infer<typeof estimateResponseSchema>;

/** `POST /v1/owner/campaigns`. The same `requestId` never creates or charges twice. */
export const createCampaignRequestSchema = z.strictObject({
  ...targetFields,
  language: languageSchema,
  message: campaignMessageSchema,
  /** The highest total the owner has seen and accepted. */
  maxCostPaise: z.int().min(1),
  requestId: z.uuid(),
});
export type CreateCampaignRequest = z.infer<typeof createCampaignRequestSchema>;

/** Recipients by what became of the message. Counts only. */
export const campaignProgressSchema = z.object({
  waiting: z.int(),
  sent: z.int(),
  delivered: z.int(),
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
  unitPricePaise: z.int(),
  totalCostPaise: z.int(),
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
