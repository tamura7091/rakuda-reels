import test from 'node:test';
import assert from 'node:assert/strict';
import { MODEL, parseGeneration, researchedURLs, responseRequest, pollResponse } from '../tools/script.mjs';
import { END } from '../tools/script-contract.mjs';
function response() {
  const hook = 'この球はどこへ行く。';
  const result = { reel: {
    title: '球が逆へ進む理由', topic: 'A rolling ball', instruction: '球を動かして向きを比べる。',
    lines: [hook, ...Array(18).fill('ここで向きを変えると、球は反対側へ進みます。'), ...END],
    experiment: { hypothesis: 'Prediction increases views', variable: 'opening', family: 'prediction', reference_slug: null },
    opening: { candidates: [{hook, visual:'球を動かす'}, {hook:'どちらが先に届く。',visual:'比べる'}, {hook:'逆向きに動きます。',visual:'逆へ動く'}], selected_index:0, reason:'Hypothesis' },
    beats: [{question:'どこへ？',prediction:'左',visual_test:'回す',reveal:'右',next_question:'なぜ？'}, {question:'なぜ？',prediction:'力',visual_test:'向きを変える',reveal:'向き',next_question:null}],
    inspiration: {url:'https://example.com/short'}, sources:[{title:'Primary',url:'https://example.com/fact'}],
  }, caption:'この動画は全てAI動画編集ツール「Rakuda」で編集しました。ツールが気になる方は「Rakuda」とコメントしてください。DMでリンクをお送りします。' };
  return { status:'completed', output:[
    {type:'web_search_call',action:{sources:[{url:'https://example.com/short'},{url:'https://example.com/fact'}]}},
    {type:'message', content:[{type:'output_text',text:JSON.stringify(result)}]},
  ] };
}
test('uses the requested GPT-6.1 model and accepts researched, validated output', () => {
  assert.equal(MODEL,'gpt-6.1-sol');
  assert.equal(parseGeneration(response(),{},[]).reel.lines[0],'この球はどこへ行く。');
});
test('rejects fabricated sources, missing research, incomplete output and recycled inspiration', () => {
  const r=response();r.output[0].action.sources.pop();
  assert.throws(()=>parseGeneration(r,{},[]),/source was not returned/);
  r.output.shift(); assert.equal(researchedURLs(r).size,0);
  assert.throws(()=>parseGeneration(r,{},[]),/web research is required/);
  assert.throws(()=>parseGeneration({...response(),status:'incomplete'},{},[]),/not completed/);
  assert.throws(()=>parseGeneration(response(),{},[{inspiration:'https://example.com/short/'}]),/already used/);
});
test('allows repair to retain verified research and never trusts URLs in generated JSON alone', () => {
  const r=response();r.output.shift();
  const known=new Set(['https://example.com/fact','https://example.com/short']);
  assert.ok(parseGeneration(r,{},[],known));
  assert.throws(()=>parseGeneration(r,{},[]),/web research/);
});
test('API failure surfaces only status/code and never a raw error containing credentials', async () => {
  await assert.rejects(responseRequest('secret-value',{},async (url, init)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.equal(init.headers.Authorization,'Bearer secret-value');
    return {ok:false,status:401,json:async()=>({error:{code:'invalid_api_key',message:'secret-value'}})};
  }),error=>error.message.includes('401') && !error.message.includes('secret-value'));
});


test('retries transient polling failures without creating another paid response', async () => {
  let requests = 0;
  const result = await pollResponse('key', 'response-id', async (url, init) => {
    assert.ok(url.includes('/response-id?')); assert.equal(init.method, undefined);
    if (++requests === 1) throw new Error('connection lost');
    if (requests === 2) return {ok:false,status:503};
    return {ok:true,json:async()=>({id:'response-id',status:'completed'})};
  },async()=>{});
  assert.equal(result.status,'completed'); assert.equal(requests,3);
  await assert.rejects(pollResponse('key','id',async()=>({ok:false,status:401}),async()=>{}),/401/);
  await assert.rejects(pollResponse('key','id',async()=>{throw new Error('key')},async()=>{}),e=>!e.message.includes('key') && /four attempts/.test(e.message));
});
