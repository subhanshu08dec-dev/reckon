import type { DayKey } from './dates.ts';
import { toDate } from './dates.ts';

/**
 * Lines for the card on Home, five for each day, in the order of the days. The words in brackets tell the voice how to say it;
 * the screen leaves them out and shows what is shouted large. Line 1 is the recording 01.mp3, and so on.
 * A rule of the owner, for every pack to come: each day has at least one line about the seat and those who are after it (see SEAT).
 * To renew them: write a new pack, give it a new name and first day, and put its recordings in the folder of that name.
 */
export const PACK = { name: 'zayn-1', from: '2026-12-26' as DayKey };
export const PER_DAY = 5;
export const LINES: readonly string[] = [
  'सीट एक है। भूखे हज़ारों हैं। [dark laugh] और तू अभी scroll कर रहा है? [shouting] छीन ले अपनी सीट!',
  'Nobody is coming to save you. [evil laugh] Good. [shouting] Save yourself!',
  '[angry] कल से पढ़ूँगा? [evil laugh] तेरा कल तीन साल से नहीं आया। [shouting] किताब खोल! अभी! इसी वक़्त!',
  'To become the person you want... [angry] destroy the person you are. [evil laugh] Start today.',
  '[slowly] तू हारा नहीं है... तूने लड़ा ही नहीं। [angry] और जो लड़ा ही नहीं, उसे रोने का हक़ भी नहीं।',

  '[angry] फ़ोन तेरे हाथ में नहीं है। तू फ़ोन के हाथ में है। [evil laugh] ग़ुलाम। [shouting] फेंक उसे, और उठा क़लम!',
  'Giving up is not in the blood, sir. [evil laugh] It never was.',
  'माँ-बाप बूढ़े हो रहे हैं, और तू अभी भी mood का इंतज़ार कर रहा है? [shouting] शर्म कर, और पढ़!',
  'Your brain is a dog that stopped obeying. [angry] Grab the leash. You lead. It follows. Or you stay a slave.',
  '[angry] नींद आ रही है? [evil laugh] जिसकी seat तू चाहता है, वो अभी भी जाग रहा है। [shouting] उठ!',

  '[slowly] दर्द होगा। हाथ काँपेंगे। दिमाग़ चीखेगा। [shouting] फिर भी रुकना मत! जीत यहीं से शुरू होती है!',
  'Carry on. [slowly] And don’t make me disappointed. [evil laugh]',
  'तेरी सीट पर किसी और का नाम लिखा जा रहा है। [whispers] इसी वक़्त। [shouting] क़लम उठा, और मिटा दे वो नाम!',
  'You are not tired. You are UNCOMMITTED. [angry] Fix it.',
  'बहाने बहुत अच्छे बनाता है तू। [evil laugh] काश selection बहानों से होता। [shouting] बंद कर ये नाटक!',

  'जिन्होंने तेरा मज़ाक उड़ाया, वो आज भी हँस रहे हैं। [whispers] सुन... [shouting] उनकी हँसी बंद कर!',
  'Win, or die trying. [angry] There is no third door.',
  'शेर शिकार से पहले motivation नहीं ढूँढता। [angry] भूख ढूँढता है। तेरी भूख कहाँ मर गई?',
  'Your excuses sound beautiful. [evil laugh] Shame they don’t clear exams.',
  'वो भी थका है। उसे भी नींद आती है। [growls] फ़र्क़ बस इतना है, वो रुका नहीं। [shouting] तू भी मत रुक!',

  'एक number से सीट जाती है। एक number! [scoffs] और वो एक number तू अभी गँवा रहा है। [shouting] एक सवाल और लगा!',
  'Pain today. Or regret for thirty years. [angry] Choose. Right now.',
  'हार मानना ख़ून में नहीं है, sir। [evil laugh] ख़ून में आग है। और आज सारे बहाने जलेंगे।',
  'You want respect? [slowly] Then stop living like someone you would never respect.',
  '[angry] जो तू है, उसे तोड़। [slowly] टुकड़े-टुकड़े कर। [shouting] तभी वो बनेगा, जो तू बनना चाहता है!',

  'अकेला है? अच्छा है। [slowly] पहाड़ की चोटी पर भीड़ नहीं होती।',
  'Somewhere, someone with less than you is working harder than you. [angry] Does that burn? [shouting] It should!',
  'तेरी किस्मत ख़राब नहीं है। [angry] तेरी आदतें ख़राब हैं। [shouting] बदल इन्हें, वरना रोता रह!',
  'Discipline does not ask how you feel. [angry] It gives the order. [shouting] MOVE!',
  'आज का दिन वापस नहीं आएगा। [evil laugh] और तूने इसे reels को दे दिया। [angry] कितना सस्ता है तेरा वक़्त?',

  'लाखों form भरते हैं। [scoffs] लड़ते सिर्फ़ कुछ सौ हैं। [growls] तू भीड़ है, या ख़तरा?',
  'They laughed. [evil laugh] Let them. [slowly] Every legend needs an audience of fools.',
  'सपना अफ़सर बनने का, मेहनत दो घंटे की? [evil laugh] मज़ाक मत कर। [shouting] बैठ, और पढ़!',
  'Comfort is killing your dream slowly, and you are thanking it. [shouting] Get up!',
  'डर लगता है exam से? [slowly] इतना पढ़, कि exam को तुझसे डर लगे। [evil laugh]',

  'तेरा competitor सो नहीं रहा। [whispers] वो तेरा नाम काट रहा है, list से। [shouting] जाग!',
  'You said tomorrow... yesterday. [evil laugh] I remember. Do you?',
  'पसीना बहा ले आज। [angry] वरना result के दिन आँसू बहेंगे, और पोंछने कोई नहीं आएगा।',
  'Break the phone’s grip, or it will break your future. [angry] One of you is the boss.',
  'तू कमज़ोर नहीं है। [angry] तू आरामपसंद है। और ये उससे भी बुरा है। [shouting] कुर्सी पर बैठ!',

  'जब तू सोता है, कोई तेरे हिस्से का syllabus ख़त्म करता है। [low chuckle] और वही तेरी कुर्सी पर बैठेगा। [shouting] जाग जा!',
  'Fear is loud. [whispers] Be louder. [shouting] ATTACK the next question!',
  'लोग कहेंगे, तुझसे नहीं होगा। [evil laugh] कहने दे। [shouting] जवाब मुँह से नहीं, marks से देना!',
  'You fell seven times? [evil laugh] Then get up angry. The eighth one is yours.',
  'ये कुर्सी नहीं है, मैदान है। [angry] और मैदान छोड़कर भागने वालों का कोई नाम नहीं होता।',

  'Cut-off को तेरे हालात से मतलब नहीं। [cold] एक number कम, और तू बाहर। [shouting] इतना पढ़, कि cut-off नीचे रह जाए!',
  'Average is a habit. [angry] And you have been feeding it. [shouting] Kill it with work!',
  'तेरे पास वक़्त नहीं है? [evil laugh] झूठ। तेरे पास हिम्मत नहीं है। [angry] ग़लत साबित कर मुझे।',
  'The clock does not hate you. [slowly] It simply does not care. [angry] Use it, or lose it.',
  'पिछला attempt गया। भूल जा। [slowly] पर उसका दर्द मत भूलना। [shouting] उसी को हथियार बना!',

  'Exam hall में तेरे बग़ल वाला तेरा दोस्त नहीं है। [low chuckle] वो तेरी सीट लेने आया है। [shouting] तैयार होकर जा!',
  'Don’t tell me your dream. [angry] Show me your last seven days.',
  'ख़ुद से किया वादा तोड़ता है, और दुनिया से इज़्ज़त चाहता है? [angry] पहले अपनी नज़रों में उठ।',
  'Weak start? Fine. Weak finish? [angry] Unforgivable. [shouting] FINISH IT!',
  'चुपचाप मेहनत कर। [whispers] किसी को मत बता। [evil laugh] धमाका result वाले दिन होगा।',

  'तेरा rival आज दस घंटे पढ़ा। [whispers] तूने कितने? [scoffs] चुप क्यों है? [shouting] जवाब दे... किताब से!',
  'Suffer now, in silence. [evil laugh] And let your result scream.',
  'पाँच मिनट और? [angry] इन्हीं पाँच मिनटों ने तेरे साल खा लिए। [shouting] Timer चालू कर! अभी!',
  'This is your war. [slowly] No one will fight it for you. [shouting] Pick up the pen, soldier!',
  'मैं तुझे देख रहा हूँ। [evil laugh] और तू फिर से बहाना ढूँढ रहा है। [shouting] मुझे निराश मत कर!',
];

/** Which lines belong to a day, by their place in the pack. The pack starts again once all its days are used. */
export function linesOf(day: DayKey): number[] {
  const days = Math.round((toDate(day).getTime() - toDate(PACK.from).getTime()) / 86_400_000), sets = Math.floor(LINES.length / PER_DAY), set = ((days % sets) + sets) % sets;
  return Array.from({ length: PER_DAY }, (_, i) => set * PER_DAY + i);
}
/** The words to read, and the shouted end apart from the rest. */
export function words(line: string): { text: string; shout: string } {
  const [a = '', b = ''] = line.split('[shouting]'), clean = (s: string): string => s.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  return { text: clean(a), shout: clean(b) };
}
/** For each day, the line about the seat, the rivals or the cut-off. */
export const SEAT: readonly number[] = [1, 10, 13, 20, 21, 27, 31, 36, 41, 46, 51, 56];
/** Lines that were rewritten after the pack came out have a recording under a number of their own, so an older app never says one thing and shows another. */
const RENEWED: Readonly<Record<number, number>> = { 1: 61, 13: 62, 20: 63, 21: 64, 31: 65, 41: 66, 46: 67, 51: 68, 56: 69 };
export const recording = (i: number): string => `${PACK.name}/${String(RENEWED[i + 1] ?? i + 1).padStart(2, '0')}.mp3`;
