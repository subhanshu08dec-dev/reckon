import { flow, roundSpec } from '../app.ts';
import { accuracy, isMeaningful, MIN_ANSWERS, pace } from '../core/progress.ts';
import { strategy } from '../core/strategy.ts';
import { OP_INFO, type Answered, type Problem } from '../core/types.ts';
import { home, replace, type Screen } from '../router.ts';
import { feedback } from '../services/feedback.ts';
import { store } from '../services/store.ts';
import { Bead } from '../ui/bead.ts';
import { h, minus, percent, seconds } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { animate, burst, EASE, reducedMotion, wait } from '../ui/motion.ts';
import { pressable } from '../ui/press.ts';
import { Roll } from '../ui/roll.ts';
import { Tube } from '../ui/tube.ts';

export function resultsScreen(): Screen {
  const done = flow.finished;
  if (!done) { queueMicrotask(home); return { el: h('main') }; }
  const { round, session, outcome } = done, share = accuracy(session), op = round.spec.op;
  const streakUp = outcome.streakAfter > outcome.streakBefore;

  const bead = new Bead('calm', op), score = new Roll(0, 'num'), tube = new Tube({ value: 0 });
  const flash = h('i', { class: 'rise-flash' }), sky = h('div', { class: 'rise-sky' }, flash, h('div', { class: 'rise-bead' }, bead.el), h('div', { class: 'rise-sparks' }, [0, 1, 2, 3, 4].map(() => h('i'))));
  const headline = h('h1', null, title(share, outcome.bestRound, Boolean(round.spec.problems)));

  const facts: [string, string][] = [['Accuracy', percent(share)], ['Average time', seconds(pace(session))], ['Longest run', String(session.run)]];
  const change = outcome.paceChange;
  const news = [
    outcome.bestRound && 'Your best round so far.',
    outcome.bestRun && `New longest run: ${session.run} in a row.`,
    change !== null && Math.abs(change) >= 100 && `${seconds(Math.abs(change))} per question ${change < 0 ? 'faster' : 'slower'} than your last round like this.`,
    !streakUp && outcome.streakAfter === outcome.streakBefore && !isMeaningful(session) && !store.data.progress.days[Object.keys(store.data.progress.days).at(-1)!]?.done &&
      (session.asked < MIN_ANSWERS ? `A round needs ${MIN_ANSWERS} answers to count towards your streak.` : 'Get at least half right for a round to count towards your streak.'),
  ].filter(Boolean) as string[];

  const missed = unique(round.missed);
  const next = pressable(h('button', { class: 'cta', on: { click: () => (streakUp ? replace({ name: 'celebrate' }) : home()) } }, 'Continue'), { grow: 1.03 });
  const retry = missed.length > 0 && pressable(h('button', { class: 'cta quiet', on: { click: () => again(missed) } }, missed.length === 1 ? 'Try the missed one again' : `Try the ${missed.length} missed again`), { grow: 1.02 });
  const more = h('div', { class: 'results-more' },
    h('dl', { class: 'facts  card' }, facts.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', { class: 'num' }, v)))),
    news.map((t) => h('p', { class: 'news' }, t)),
    missed.length > 0 && h('section', { class: 'missed' }, h('h2', null, 'Worth another look'), h('div', { class: 'list  card' }, missed.map(missedRow)), retry));
  const el = h('main', { class: 'results', 'data-op': op },
    sky, h('section', { class: 'score' }, headline, h('p', { class: 'score-line' }, score.el, h('span', { class: 'num' }, `/${session.asked}`)), tube.el), more,
    h('footer', { class: 'dock' }, next));

  return { el, enter: () => void rise() };

  async function rise(): Promise<void> {
    const box = sky.getBoundingClientRect(), quick = reducedMotion();
    const holder = bead.el.parentElement!;
    animate(more, [{ opacity: 0, transform: 'translateY(30px)' }, { opacity: 1, transform: 'none' }], { ease: EASE.glide, delay: 1250, fill: 'backwards' });
    animate(headline, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { ease: EASE.pop, delay: 500 + Math.min(session.correct, 9) * 75 + 420, fill: 'backwards' });
    if (quick) { score.set(session.correct, false); tube.set(share); bead.mood(share >= 0.7 ? 'happy' : 'thinking'); return; }

    // The bead shoots up, stretched by its own speed.
    feedback.leap();
    void animate(holder, [
      { transform: `translateY(${innerHeight * 0.75}px) scale(.62,1.5)`, easing: 'cubic-bezier(.12,.75,.3,1)' },
      { transform: 'translateY(-26px) scale(.93,1.1)', offset: 0.62, easing: 'ease-in-out' },
      { transform: 'translateY(6px) scale(1.06,.94)', offset: 0.82, easing: 'ease-in-out' }, { transform: 'none' },
    ], { duration: 720 });
    await wait(430);

    // Every right answer flies up as a small bead. Each catch moves the score and the tube.
    const flights = Math.min(session.correct, 9);
    for (let i = 0; i < flights; i++) {
      const d = h('i', { class: 'catch' }), side = (i % 2 ? 1 : -1) * (30 + Math.random() * 90);
      sky.append(d);
      animate(d, [
        { transform: `translate(${side * 0.4}px, ${box.height + 160}px) scale(1.5) rotateY(0)`, opacity: 1 },
        { transform: `translate(${side}px, ${box.height * 0.42}px) scale(1.1) rotateY(300deg)`, opacity: 1, offset: 0.6 },
        { transform: 'translate(0, 0) scale(.3) rotateY(620deg)', opacity: 0.9 },
      ], { duration: 460, easing: 'cubic-bezier(.3,.5,.5,1)', delay: i * 75 }).finished.then(() => {
        d.remove();
        if (!el.isConnected) return;
        bead.nudge(); feedback.collect(i);
        const got = Math.round((session.correct * (i + 1)) / flights);
        score.set(got); tube.set(got / session.asked);
      }, () => d.remove());
    }
    await wait(flights ? 460 + flights * 75 + 60 : 260);
    if (!el.isConnected) return;
    score.set(session.correct); tube.set(share);
    if (share < 0.7) { bead.mood('thinking'); return; }

    // Squash, a capsule of light, and a happy landing.
    bead.mood('happy');
    feedback.finish();
    void animate(holder, [{ transform: 'none' }, { transform: 'translateY(30px) scale(1.26,.7)', offset: 0.28 }, { transform: 'translateY(-46px) scale(.88,1.16)', offset: 0.56 }, { transform: 'translateY(4px) scale(1.05,.95)', offset: 0.82 }, { transform: 'none' }], { duration: 820, easing: 'ease-in-out' });
    animate(flash, [{ transform: 'translate(-50%,0) scale(.3,.06)', opacity: 0 }, { transform: 'translate(-50%,0) scale(1,1)', opacity: 1, offset: 0.35 }, { transform: 'translate(-50%,0) scale(1.05,1.1)', opacity: 1, offset: 0.5 }, { transform: 'translate(-50%,0) scale(1.5,1.25)', opacity: 0 }], { duration: 900, delay: 170, easing: 'ease-out' });
    setTimeout(() => { if (el.isConnected) { burst(sky, { x: box.width / 2, y: box.height * 0.5, count: 18, colors: ['#fff', 'var(--op)', 'var(--op-lit)'], spread: 170, size: 8 }); sky.classList.add('sparkle'); } }, 420);
  }
}

function title(share: number, best: boolean, retry: boolean): string {
  if (share === 1) return retry ? 'All fixed' : 'Every one right';
  if (best) return 'Your best round';
  if (share >= 0.9) return 'Nearly perfect';
  if (share >= 0.7) return 'Solid round';
  if (share >= 0.5) return 'Getting there';
  return 'A tough one';
}
function unique(list: Answered[]): Answered[] {
  const seen = new Set<string>();
  return list.filter(({ question: q }) => { const k = `${q.op}${q.a}/${q.b}`; return !seen.has(k) && seen.add(k); });
}
function missedRow({ question: q, picked }: Answered): HTMLElement {
  const s = strategy(q), how = s.steps[0] ?? s.check;
  return h('div', { class: 'row miss' }, h('span', { class: 'row-text' }, h('b', { class: 'num' }, `${q.a} ${OP_INFO[q.op].sign} ${q.b} = ${minus(q.answer)}`), how && h('small', { class: 'num' }, how)),
    h('span', { class: 'miss-pick num', 'aria-label': `You picked ${minus(picked)}` }, icon('close'), minus(picked)));
}
function again(missed: Answered[]): void {
  const problems: Problem[] = missed.map(({ question: { op, a, b, answer } }) => ({ op, a, b, answer }));
  flow.spec = roundSpec(new Set(problems.map((p) => p.op)).size === 1 ? problems[0].op : 'mix', problems);
  replace({ name: 'practice' });
}
