import festivals from '../../public/festivals.json';
import { dayKey } from './dates.ts';

/** What today looks like: the picture in public/marks and the words that go with it. Living.java picks the app icon the same way. */
export interface Occasion { art: string; hello: string }

const HELLO: Record<string, string> = {
  newyear: 'Happy New Year', lohri: 'Happy Lohri', sankranti: 'Happy Sankranti & Pongal', republic: 'Happy Republic Day', vasant: 'Happy Vasant Panchami',
  shivratri: 'Happy Maha Shivratri', holi: 'Happy Holi', ugadi: 'Happy Ugadi & Gudi Padwa', ramnavami: 'Happy Ram Navami', mahavir: 'Happy Mahavir Jayanti', baisakhi: 'Happy Baisakhi',
  buddha: 'Happy Buddha Purnima', rathyatra: 'Happy Rath Yatra', independence: 'Happy Independence Day', rakhi: 'Happy Raksha Bandhan', janmashtami: 'Happy Janmashtami',
  ganesh: 'Happy Ganesh Chaturthi', onam: 'Happy Onam', navratri: 'Happy Navratri', durga: 'Happy Durga Puja', dussehra: 'Happy Dussehra', gandhi: 'Gandhi Jayanti',
  dhanteras: 'Happy Dhanteras', diwali: 'Happy Diwali', chhath: 'Happy Chhath Puja', gurpurab: 'Happy Gurpurab', christmas: 'Merry Christmas',
};
const days: Record<string, string> = festivals.days, art: Record<string, string> = festivals.art;

export function occasion(now: Date): Occasion {
  const day = days[dayKey(now)], hour = now.getHours();
  if (day) return { art: art[day] ?? day, hello: HELLO[day] ?? '' };
  if (hour >= 5 && hour < 12) return { art: 'morning', hello: 'Good morning' };
  if (hour >= 12 && hour < 18) return { art: 'afternoon', hello: 'Good afternoon' };
  return { art: 'night', hello: 'Good evening' };
}
