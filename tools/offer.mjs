// The reel's Rakuda ending follows Rakuda's free-credit offer (rakuda docs/billing.md › Free-credit offer): the reel
// promises credits by DM only while Rakuda is giving them (GET https://www.rakuda.studio/api/offer says how many),
// and otherwise only the link. Rakuda's comment DM follows the same switch, so what a reel promises is what is sent.
// The spoken ending (four lines), the caption's sentence and the pinned comment all come from here.
//
//   node tools/offer.mjs            print today's ending lines, caption sentence and comment
//   node tools/offer.mjs <reel dir> make reel.json's last four lines and caption.txt's Rakuda sentence today's
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const HEAD = ['この動画は全て、', 'AI編集サイト「Rakuda」で編集しました。', '「Rakuda」とコメントした方に、'];

/** The credits offered right now, 0 when none (or when Rakuda cannot be asked: never promise by mistake). */
export async function credits() { return (await offer()).credits; }

/** The offer right now: its credits (0: none) and how many people can still claim it. */
export async function offer() {
  try {
    const r = await fetch('https://www.rakuda.studio/api/offer', { signal: AbortSignal.timeout(15000) });
    const d = r.ok ? await r.json() : {};
    const n = Number(d.credits), left = Number(d.left);
    return Number.isInteger(n) && n > 0 && Number.isInteger(left) && left > 0 ? { credits: n, left } : { credits: 0, left: 0 };
  } catch { return { credits: 0, left: 0 }; }
}

/** The words for an offer of n credits (0: none) that `left` people can still claim. The spoken ending carries no
 *  count (a reel is watched for months); the caption and the pinned comment say it as of when they are written. */
export function words(n, left = 0) {
  const few = n && left ? `（先着順・あと${left}人）` : '';
  const gift = n ? `${n}円分の無料クレジットをDMでお送りします` : 'リンクをDMでお送りします';
  return {
    end: [...HEAD, `${gift}。`],
    caption: `この動画は全てAI編集サイト「Rakuda」で編集しました。「Rakuda」とコメントした方に、${gift}${few}。`,
    comment: `この動画は全てAI編集サイトRakudaで編集しました！Rakudaとコメントした方に${n ? `DMで${n}円分の無料クレジット` : 'DMでリンク'}をお送りします${few}🐪`,
  };
}

/** Make a staged reel say today's words: the script's ending (also its draft's) and the caption's Rakuda sentence. */
export function apply(dir, w) {
  const file = path.join(dir, 'reel.json');
  const reel = JSON.parse(fs.readFileSync(file, 'utf8'));
  const fix = (ls) => (ls?.length >= 4 && ls.at(-4)?.trim() === HEAD[0] ? [...ls.slice(0, -4), ...w.end] : ls);
  const next = { ...reel, lines: fix(reel.lines), ...(reel.draft ? { draft: fix(reel.draft) } : {}) };
  const changed = JSON.stringify(next) !== JSON.stringify(reel);
  if (changed) fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  const cap = path.join(dir, 'caption.txt');
  const was = fs.existsSync(cap) ? fs.readFileSync(cap, 'utf8') : '';
  const now = was.replace(/この動画は全てAI編集サイト「Rakuda」で編集しました。「Rakuda」とコメントした方に、[^。\n]*。/, w.caption);
  if (now !== was) fs.writeFileSync(cap, now);
  return changed || now !== was;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { credits: n, left } = await offer(), w = words(n, left);
  if (process.argv[2]) console.log(`${n ? `offer open: ${n} credits, ${left} left` : 'no offer'}; ${apply(path.resolve(process.argv[2]), w) ? 'ending updated' : 'ending already right'}`);
  else console.log(`${n ? `Offer open: ${n} credits, ${left} left.` : 'No offer open.'}\n\nThe script's last four lines:\n${w.end.join('\n')}\n\nThe caption's Rakuda sentence:\n${w.caption}\n\nThe pinned comment:\n${w.comment}`);
}
