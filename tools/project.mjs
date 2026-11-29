// Turns today's script (reels/<dir>/reel.json) into a Rakuda project the engine can edit, exactly as Rakuda's
// 「AIに全部おまかせ」 does (rakuda/web/lib/voice.ts speak + app/api/projects): the script read by ElevenLabs
// (eleven_v4, a Rakuda voice) as recording.mp3, the voice's own character timing as voice-timing.json, and
// project.json with the script, the voice, 台本のまま (asis) and 完成済みの音声 (polished), so the engine times the
// lines from the voice and never transcribes it.
//
//   node tools/project.mjs reels/<dir>     prints the project folder (rakuda/data/projects/<id>)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const VOICES = { // rakuda/web/lib/voices.ts, Japanese
  Konoha: 'T7yYq3WpB94yAuOXraRi', Harune: 'c2XJrw7TvNGtOc6r0ijG', Akari: 'EkK6wL8GaH8IgBZTTDGJ', Satomi: 'wcs09USXSN5Bl7FXohVZ',
  Hinata: 'j210dv0vWm7fCknyQpbA', Otani: '3JDquces8E8bkmvbh6Bc', Asahi: 'GKDaBI8TKSBJVhsCLD6n', Mitsuwo: 'zdWu2I1sJrZsmxJG5rie',
};
const CHANNEL = '6c5e10a070d9';
// Every reel's bar, said to the editor the way a creator would (Naoki 2026-11-29: "overall quality should be MUCH higher
// than what we uploaded"; real images and real data, a striking first 3 seconds, pattern E, no blue rim on the Earth)
const HOUSE = [
  '【最重要】品質はこれまでのリールよりはるかに高く。世界トップの解説チャンネル（Kurzgesagt、Vox、Branch Education）と並べて見劣りしない仕上がりにする。雑な図、汎用アイコン、何もない背景に文字だけの画は使わない。',
  '【最初の3秒】1フレーム目から、思わず指が止まる強烈な画がもう動いている状態で始める。テーマそのものの本物の映像（実物の写真、実際の地図・軌道・位置データ、NASAなどの本物の3Dモデル）を大きく、迫力あるカメラワークで。',
  '【本物を使う】できる限り本物の画像と実データを使い、手描きの記号で代用しない。地図は必ず実際の地図データ、宇宙は実際の天体の位置や軌道。実物の資料を見せるときは、話している一文や部分を実際に測った位置で切り抜いて手前に浮かせ、周りを暗くする（位置を推測で置かない）。黄色の蛍光マーカーは使わない。',
  '【いきなり本題】前置きや背景説明の画（タイトルカード、ロゴ、導入の風景）は入れない。最初のカットからテーマそのものを見せ、各カットが答えに向かって進む。',
  '【BGM】リズムかメロディがはっきりした曲を選ぶ（ビートのあるローファイ、エレクトロ、シネマティックなど）。アンビエントのドローン、環境音、効果音のような持続音だけの曲は声に埋もれて聞こえないので使わない。',
  '【見た目】背景は黒。文字は画面上部に載るので、主役は画面の下半分に大きく置く。地球を描くときは青い大気のふち（リム）を付けない（earth({rim: false})）。',
].join('\n'); // the channel whose learnings the engine follows (rakuda/data/channels/<id>)

const reelDir = path.resolve(process.argv[2]);
const reel = JSON.parse(fs.readFileSync(path.join(reelDir, 'reel.json'), 'utf8'));
const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error('ELEVENLABS_API_KEY is not set');
const voice = VOICES[reel.voice ?? 'Konoha'];
if (!voice) throw new Error(`unknown voice ${reel.voice}; one of ${Object.keys(VOICES).join(', ')}`);
const script = reel.lines.map((l) => l.trim()).filter(Boolean).join('\n');

const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}/with-timestamps?output_format=mp3_44100_128`, {
  method: 'POST',
  headers: { 'xi-api-key': key, 'content-type': 'application/json' },
  body: JSON.stringify({ text: script, model_id: 'eleven_v4', language_code: 'ja' }),
});
if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 400)}`);
const { audio_base64, alignment: al } = await res.json();
const round = (t) => Math.round(t * 1000) / 1000;
const timing = { text: script, chars: al.characters.map((c, k) => [c, round(al.character_start_times_seconds[k]), round(al.character_end_times_seconds[k])]) };

const id = crypto.randomUUID().slice(0, 12);
const dir = path.resolve('rakuda/data/projects', id);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'recording.mp3'), Buffer.from(audio_base64, 'base64'));
fs.writeFileSync(path.join(dir, 'voice-timing.json'), JSON.stringify(timing));
fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({
  id, created: new Date().toISOString(), source: 'recording.mp3', lang: 'ja', channel: CHANNEL,
  // 上テキスト (pattern E, Naoki 2026-11-29): the words at the top over black, the visual fills the frame below
  layout: 'top',
  script, asis: true, polished: true, voice, confirmed: true, instruction: [HOUSE, reel.instruction ?? ''].filter(Boolean).join('\n'),
  // BGM: the engine's BGM plugin picks one instrumental track (Openverse CC0 / CC BY) and ducks it under the voice,
  // at Rakuda's usual level (Naoki chose it over -6 dB, 2026-11-24; project.json bgm_db moves it in dB)
  // BGM 3 dB above Rakuda's usual bed (Naoki 2026-11-29: the Voyager reel's music was too low to hear)
  bgm_db: 3,
  bgm_beat: true, // only a track with a heard beat or melody (engine sfx.pulse): a drone is masked by the voice
  plugins: { bgm: true, ...(reel.plugins ?? {}) }, // reel.json `plugins` turns more on for one reel
}, null, 2));
const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(dir, 'recording.mp3')]).toString());
fs.writeFileSync(path.join(reelDir, 'project'), id + '\n');
console.error(`voice ${seconds.toFixed(1)} s, ${reel.lines.length} lines → ${dir}`);
console.log(dir);
