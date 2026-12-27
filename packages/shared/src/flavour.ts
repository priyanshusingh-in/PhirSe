// The local flavour of a cafe's player screens (docs/GAME_DESIGN.md, "Language"). Buttons, facts, rewards and dates are
// always English; only these short lines change, in Latin letters as people type them. A line never carries a fact on
// its own, so someone who does not speak the language misses nothing.
import { z } from 'zod';

export const FLAVOURS = ['hindi', 'tamil', 'telugu', 'kannada', 'malayalam', 'marathi', 'bengali', 'gujarati', 'punjabi', 'none'] as const;
export const flavourSchema = z.enum(FLAVOURS);
export type Flavour = z.infer<typeof flavourSchema>;

/** For a cafe that has not chosen. */
export const DEFAULT_FLAVOUR: Flavour = 'hindi';

/** Everyday talk, the way friends say it: never crude, no second meaning, and no word for only men or only women. */
export interface FlavourLines {
  /** The headline before a round. Empty for English only. */
  hello: string;
  /** A cup of 95 or more, then of 80 or more. */
  perfect: string;
  great: string;
  overflow: string;
  /** The headline of a round lost by a little, then by more. Empty for English only. */
  close: string;
  lost: string;
  /** Above a fresh voucher. */
  won: string;
}

export const FLAVOUR_LINES: Readonly<Record<Flavour, FlavourLines>> = {
  hindi: { hello: 'Chalo, khelte hain!', perfect: 'Bilkul sahi!', great: 'Kya baat hai!', overflow: 'Arre yaar!', close: 'Bas thoda sa reh gaya!', lost: 'Koi na, phir try karo!', won: 'Kamaal ho gaya!' },
  tamil: { hello: 'Vaanga, vilayaadalaam!', perfect: 'Vera level!', great: 'Semma!', overflow: 'Aiyayo!', close: 'Konjam-la pochu!', lost: 'Paravaala, innoru thadava!', won: 'Semma mass!' },
  telugu: { hello: 'Aadukundama?', perfect: 'Keka!', great: 'Super!', overflow: 'Ayyayyo!', close: 'Konchemlo miss!', lost: 'Parvaledu, malli try cheyyi!', won: 'Adirindi!' },
  kannada: { hello: 'Ondu aata aadona?', perfect: 'Sakkath!', great: 'Super guru!', overflow: 'Ayyo!', close: 'Swalpadralli miss!', lost: 'Parvagilla, innondu sala!', won: 'Bombat!' },
  malayalam: { hello: 'Oru game aayaalo?', perfect: 'Adipoli!', great: 'Kidu!', overflow: 'Ayyo!', close: 'Cheriya vyathyasathil poyi!', lost: 'Saaramilla, onnu koodi!', won: 'Pwoli!' },
  marathi: { hello: 'Chala, khelu ya!', perfect: 'Ek number!', great: 'Lai bhari!', overflow: 'Arre deva!', close: 'Thodkyat hukla!', lost: 'Harkat nahi, parat khel!', won: 'Zabardast!' },
  bengali: { hello: 'Cholo, kheli!', perfect: 'Fatafati!', great: 'Darun!', overflow: 'Ei re!', close: 'Ektur jonno holo na!', lost: 'Chap nei, abar khelo!', won: 'Jome gelo!' },
  gujarati: { hello: 'Chalo, ramiye!', perfect: 'Jordaar!', great: 'Mast!', overflow: 'Are bapre!', close: 'Thoda mate rahi gayu!', lost: 'Vandho nahi, fari ramo!', won: 'Moj padi gai!' },
  punjabi: { hello: 'Chalo, khediye!', perfect: 'Att!', great: 'Ghaint!', overflow: 'Oh ho!', close: 'Bas thoda jeha reh gaya!', lost: 'Koi na, fer try karo!', won: 'Balle balle!' },
  none: { hello: '', perfect: 'Perfect!', great: 'Great!', overflow: 'Overflow!', close: '', lost: '', won: 'You won!' },
};
