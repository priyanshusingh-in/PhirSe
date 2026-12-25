// DPDP consent and privacy texts (spec 5.1). The version is stored with every consent, so change it whenever a
// word below changes, and never reuse one.
// The Hindi texts were written with the English ones and still need a check by a Hindi-speaking reviewer.

export const CONSENT_VERSION = '2026-12-25.2';

export type ConsentLanguage = 'en' | 'hi';

export interface ConsentTexts {
  cafe(cafeName: string): string;
  network: string;
  age: string;
  privacyLink: string;
}

export const CONSENT_TEXTS: Readonly<Record<ConsentLanguage, ConsentTexts>> = {
  en: {
    cafe: (cafeName) => `I agree to receive WhatsApp offers and voucher updates from ${cafeName} via PhirSe.`,
    network: 'I agree to receive exclusive food & cafe offers from other partner cafes on PhirSe.',
    age: 'By continuing, I confirm I am 18+ years old and accept the Privacy Notice.',
    privacyLink: 'Privacy Notice',
  },
  hi: {
    cafe: (cafeName) => `मैं PhirSe के ज़रिए ${cafeName} से WhatsApp पर ऑफ़र और वाउचर की जानकारी पाने के लिए सहमत हूँ।`,
    network: 'मैं PhirSe पर दूसरे पार्टनर कैफ़े से खाने-पीने के ख़ास ऑफ़र पाने के लिए सहमत हूँ।',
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
      body: 'Your mobile number, encrypted. Your game scores and vouchers at each cafe. The choices you made about offers, with the date, the text you saw, your browser type and a scrambled form of your IP address.',
    },
    {
      heading: 'Why',
      body: 'To send you a login code on WhatsApp, to give you the reward you won, to stop cheating, and to send offers only if you ticked the box for them.',
    },
    {
      heading: 'Who sees your number',
      body: 'Cafes never see it. PhirSe sends the messages for them. WhatsApp (Meta) delivers the messages, so it handles your number to do that.',
    },
    {
      heading: 'How often we write',
      body: 'At most one offer every 7 days from all cafes together, and at most one every 14 days from the same cafe.',
    },
    {
      heading: 'Your choices',
      body: 'Reply STOP to any offer, or use the link in it, and offers stop. You can delete your data on this page. Deleting removes your number for good. Scores, vouchers and the record of your choices, with your browser type and scrambled IP address, stay without your number.',
    },
    { heading: 'Age', body: 'PhirSe is for people aged 18 or over.' },
  ],
  hi: [
    {
      heading: 'हम क्या रखते हैं',
      body: 'आपका मोबाइल नंबर, एन्क्रिप्ट करके। हर कैफ़े में आपके गेम स्कोर और वाउचर। ऑफ़र के बारे में आपकी पसंद, उसकी तारीख़, आपने जो टेक्स्ट देखा, आपके ब्राउज़र का प्रकार और आपके IP पते का बदला हुआ रूप।',
    },
    {
      heading: 'क्यों',
      body: 'WhatsApp पर लॉगिन कोड भेजने के लिए, जीता हुआ इनाम देने के लिए, धोखाधड़ी रोकने के लिए, और ऑफ़र भेजने के लिए, वह भी तभी जब आपने उसका बॉक्स चुना हो।',
    },
    {
      heading: 'आपका नंबर कौन देखता है',
      body: 'कैफ़े इसे कभी नहीं देखते। उनकी तरफ़ से संदेश PhirSe भेजता है। संदेश WhatsApp (Meta) पहुँचाता है, इसलिए वह इस काम के लिए आपका नंबर इस्तेमाल करता है।',
    },
    {
      heading: 'हम कितनी बार लिखते हैं',
      body: 'सभी कैफ़े मिलाकर 7 दिन में ज़्यादा से ज़्यादा एक ऑफ़र, और एक ही कैफ़े से 14 दिन में ज़्यादा से ज़्यादा एक।',
    },
    {
      heading: 'आपके विकल्प',
      body: 'किसी भी ऑफ़र पर STOP लिखकर भेजें या उसमें दिया लिंक खोलें, ऑफ़र बंद हो जाएँगे। इस पेज पर आप अपना डेटा मिटा सकते हैं। मिटाने पर आपका नंबर हमेशा के लिए हट जाता है। स्कोर, वाउचर और आपकी पसंद का रिकॉर्ड, आपके ब्राउज़र के प्रकार और बदले हुए IP पते के साथ, आपके नंबर के बिना रहते हैं।',
    },
    { heading: 'उम्र', body: 'PhirSe 18 साल या उससे ज़्यादा उम्र के लोगों के लिए है।' },
  ],
};
