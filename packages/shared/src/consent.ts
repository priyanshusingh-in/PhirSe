// DPDP consent and privacy texts (spec 5.1). The version is stored with every consent, so change it whenever a
// word below changes, and never reuse one.
// The Hindi texts were written with the English ones and still need a check by a Hindi-speaking reviewer.

export const CONSENT_VERSION = '2026-12-25.3';

export type ConsentLanguage = 'en' | 'hi';

export interface ConsentTexts {
  cafe(cafeName: string): string;
  network: string;
  age: string;
  privacyLink: string;
}

export const CONSENT_TEXTS: Readonly<Record<ConsentLanguage, ConsentTexts>> = {
  en: {
    cafe: (cafeName) => `I agree to receive offers and voucher updates from ${cafeName} via PhirSe, by email.`,
    network: 'I agree to receive exclusive food & cafe offers from other partner cafes on PhirSe, by email.',
    age: 'By continuing, I confirm I am 18+ years old and accept the Privacy Notice.',
    privacyLink: 'Privacy Notice',
  },
  hi: {
    cafe: (cafeName) => `मैं PhirSe के ज़रिए ${cafeName} से ईमेल पर ऑफ़र और वाउचर की जानकारी पाने के लिए सहमत हूँ।`,
    network: 'मैं PhirSe पर दूसरे पार्टनर कैफ़े से खाने-पीने के ख़ास ऑफ़र ईमेल पर पाने के लिए सहमत हूँ।',
    age: 'आगे बढ़कर मैं पुष्टि करता/करती हूँ कि मेरी उम्र 18 साल या उससे ज़्यादा है और मुझे गोपनीयता सूचना स्वीकार है।',
    privacyLink: 'गोपनीयता सूचना',
  },
};

export interface NoticeSection {
  heading: string;
  body: string;
}

export const PRIVACY_NOTICE: Readonly<Record<ConsentLanguage, readonly NoticeSection[]>> = {
  en: [
    {
      heading: 'What we keep',
      body: 'Your email address from Google, encrypted, and an ID from Google that identifies your account. Your game scores and vouchers at each cafe. The choices you made about offers, with the date, the text you saw, your browser type and a scrambled form of your IP address.',
    },
    {
      heading: 'Why',
      body: 'To sign you in with Google, to give you the reward you won, to stop cheating, and to send offers by email only if you ticked the box for them.',
    },
    {
      heading: 'Who sees your email',
      body: 'Cafes never see it. PhirSe sends the emails for them, through an email provider that uses your address to deliver them.',
    },
    {
      heading: 'How often we write',
      body: 'At most one offer every 7 days from all cafes together, and at most one every 14 days from the same cafe.',
    },
    {
      heading: 'Your choices',
      body: 'Use the link in any offer to stop offers. You can delete your account on this page. Deleting starts a 30-day wait; if you sign in during it, you can restore your account. After 30 days your email, your Google link and the browser and IP details in your consent record are removed for good. Scores, vouchers and the record of your choices stay without them.',
    },
    { heading: 'Age', body: 'PhirSe is for people aged 18 or over.' },
  ],
  hi: [
    {
      heading: 'हम क्या रखते हैं',
      body: 'आपके Google खाते का ईमेल पता, एन्क्रिप्ट करके, और Google से मिला एक ID जो आपके खाते को पहचानता है। हर कैफ़े में आपके गेम स्कोर और वाउचर। ऑफ़र के बारे में आपकी पसंद, उसकी तारीख़, आपने जो टेक्स्ट देखा, आपके ब्राउज़र का प्रकार और आपके IP पते का बदला हुआ रूप।',
    },
    {
      heading: 'क्यों',
      body: 'Google से आपको साइन इन कराने के लिए, जीता हुआ इनाम देने के लिए, धोखाधड़ी रोकने के लिए, और ईमेल से ऑफ़र भेजने के लिए, वह भी तभी जब आपने उसका बॉक्स चुना हो।',
    },
    {
      heading: 'आपका ईमेल कौन देखता है',
      body: 'कैफ़े इसे कभी नहीं देखते। उनकी तरफ़ से ईमेल PhirSe भेजता है, और ईमेल पहुँचाने वाली सेवा इस काम के लिए आपका पता इस्तेमाल करती है।',
    },
    {
      heading: 'हम कितनी बार लिखते हैं',
      body: 'सभी कैफ़े मिलाकर 7 दिन में ज़्यादा से ज़्यादा एक ऑफ़र, और एक ही कैफ़े से 14 दिन में ज़्यादा से ज़्यादा एक।',
    },
    {
      heading: 'आपके विकल्प',
      body: 'किसी भी ऑफ़र में दिया लिंक खोलकर ऑफ़र बंद कर सकते हैं। इस पेज पर आप अपना खाता मिटा सकते हैं। मिटाने पर 30 दिन का इंतज़ार शुरू होता है; इस दौरान फिर से साइन इन करके आप खाता वापस पा सकते हैं। 30 दिन बाद आपका ईमेल, Google से जुड़ी पहचान और सहमति रिकॉर्ड में ब्राउज़र व IP की जानकारी हमेशा के लिए हट जाती है। स्कोर, वाउचर और आपकी पसंद का रिकॉर्ड इनके बिना रहते हैं।',
    },
    { heading: 'उम्र', body: 'PhirSe 18 साल या उससे ज़्यादा उम्र के लोगों के लिए है।' },
  ],
};
