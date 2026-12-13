import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const queue=html.split('<script id="score-queue">')[1].split('</script>')[0];
function cut(from,to){const a=html.indexOf(from),b=html.indexOf(to,a+1);assert.ok(a>=0&&b>a,from);return html.slice(a,b)}
const body=[cut('function roundToTwo','function formatSeconds'),cut('function safeGetItem','function clearAllTimers'),
 cut('function finishGame','function renderResult('),cut('function scoreSecondsToSubmit','function scoreIntToDisplay'),
 cut('function saveResultSnapshot','async function loadRankings'),cut('let queueStorage','function normalizeRankingRows'),
 cut("elements.retrySendBtn.addEventListener","elements.retryRankingBtn.addEventListener")].join('\n');
const key='anatano_1byou_result_v2', id='aaaaaaaa-1111-4111-8111-111111111111';
const tomb='anatano_1byou:score-pending:v1:'+id;
const ack=[{accepted:true,result_display_name:'A',result_normalized_name:'A',result_first_score:33,
 result_best_score:33,result_play_count:1,was_duplicate:false,is_first_play:true,is_new_best:true}];
function disk(){
  const entries=new Map(),writes=[];
  return {entries,writes,get length(){return entries.size},key:i=>[...entries.keys()][i],
    setItem(k,v){if(this.quota&&(k===tomb||k===key))throw Error('quota');if(this.full&&k===tomb&&JSON.parse(v).state==='submitted')throw Error('quota');entries.set(k,v);writes.push(k)},
    removeItem:k=>entries.delete(k),getItem(k){if(this.block&&k===tomb)throw Error('denied');return entries.get(k)??null}};
}
function tab(d,rpc,name='A',playId=id){
 const noop=()=>{},c={localStorage:d,crypto:{randomUUID:()=>playId},GAME_SLUG:'anatano_1byou',SCORE_SCALE:100,
  TARGET_MIN:6,TARGET_MAX:30,MIN_TARGET_GAP:4,TARGET_COUNT:3,MAX_SECONDS:40,RESULT_KEY:key,
  BEST_KEY:'best',LAST_KEY:'last',callSupabaseRpc:rpc,loadRankings:noop,setRankingStatus:k=>c.display=k,renderResult:noop,
  resetRankingDisplay:noop,readBestRecord:()=>({known:false}),clearAllTimers:noop,showScreen:noop,
  resultToken:0,scoreQueue:null,resultStored:true,window:{gameAudio:{play:noop}},
  getElapsedSeconds:()=>14.11,setText:noop,setTimeout:(f,delay)=>{c.end={f,delay};return 1},endMessageTimerId:null,
  elements:{tapBtn:{},clockDisplay:{},retrySendBtn:{addEventListener:(e,fn)=>c.retry=fn}},
  game:{phase:'playing',resultType:'clear',targets:[6,10,14],taps:[6.11,10.11,14.11],endedAt:14.11,playerName:name}};
 return vm.runInNewContext(queue+'\n'+body+`
   game.play=scoreQueue.capture(game.playerName,'v1');
   ({clear:()=>finishGame('clear'),ending:()=>end,displayed:()=>display,finish:finalizeResult,show:showResult,retry,restore:restoreResultSnapshot,drain:()=>scoreQueue.drain(),read:()=>game,stored:()=>resultStored})
 `,c);
}
test('older 1-second ending cannot overwrite a newer guest result',()=>{
 const d=disk();const a=tab(d,()=>new Promise(()=>{})),b=tab(d,null,'');
 a.finish();b.finish();const guest=d.getItem(key);a.show();
 assert.equal(d.getItem(key)===guest,true);
});
test('delayed ACK leaves newer guest result intact',async()=>{
 const d=disk();let release;
 const a=tab(d,()=>new Promise(r=>release=r)),b=tab(d,null,'');
 a.finish();a.show();const pending=a.drain();b.finish();const guest=d.getItem(key);
 release(ack);await pending;assert.equal(a.read().submissionStatus,'submitted');
 assert.equal(d.getItem(key)===guest,true);assert.equal(JSON.parse(d.getItem(tomb)).state,'submitted');
});
test('display only restoration checks exact receipt and never trusts a stale snapshot status',async()=>{
 const d=disk(),a=tab(d,async()=>ack);a.finish();a.show();await a.drain();
 const raw={...a.read(),submissionStatus:'unsaved'};d.setItem(key,JSON.stringify(raw));
 function reload(){const b=tab(d,null);assert.ok(b.restore());return b.read().submissionStatus}
 assert.equal(reload(),'submitted');raw.submissionStatus='submitted';d.setItem(key,JSON.stringify(raw));
 const row=JSON.parse(d.getItem(tomb));
 for(const patch of [{p_display_name:'B'},{p_score:22},{p_game_slug:'other'},{p_client_version:'x'},{p_submission_id:'x'}]){
   d.setItem(tomb,JSON.stringify({...row,payload:{...row.payload,...patch}}));assert.notEqual(reload(),'submitted');
 }
 d.setItem(tomb,'{');assert.notEqual(reload(),'submitted');d.entries.delete(tomb);assert.notEqual(reload(),'submitted');
 d.setItem(tomb,JSON.stringify(row));d.block=true;assert.notEqual(reload(),'submitted');
});
test('retry after temporary quota failure restores own result only when not superseded',async()=>{
 for(const newer of [false,true]){
  const d=disk();d.quota=true;const a=tab(d,async()=>ack);a.finish();a.show();await a.drain();
  d.quota=false;if(newer)tab(d,null,'').finish();
  a.retry();await a.drain();
  assert.equal(a.read().submissionStatus,'submitted');
  const b=tab(d,null);assert.equal(b.restore(),true);
  assert.equal(b.read().playerName,newer?'':'A');if(!newer)assert.equal(b.read().submissionStatus,'submitted');
 }
});
test('changed storage while sending and failed tombstone writes stay visible',async()=>{
 for(const kind of ['conflict','quota','offline']){
  const d=disk(),a=tab(d,async()=>{d.entries.delete(key);if(kind==='offline')throw Error('lost');if(kind==='conflict')d.setItem(tomb,'{');d.full=kind==='quota';return ack});
  a.finish();a.show();await a.drain();assert.equal(d.getItem(key),null);
  assert.equal(a.read().submissionStatus,kind==='offline'?'failed':kind==='conflict'?'rejected':'submitted');
  assert.equal(a.stored(),kind!=='quota');
 }
});
test('GO while hidden stays uncounted and a cancelled callback cannot start a retry',()=>{
 const starts=[],events=new Map(),noop=()=>{};let next;
 const c={game:{phase:'countdown'},document:{hidden:true,addEventListener:(k,fn)=>events.set(k,fn)},
  window:{addEventListener:(k,fn)=>events.set(k,fn)},performance:{now:()=>20},elements:{tapBtn:{disabled:true},clockDisplay:{dataset:{}}},
  setText:noop,updateClock:noop,setTimeout:fn=>{next=fn;return 1},clearTimeout:noop,setInterval:noop,clearInterval:noop,
  countdownTimerId:null,endMessageTimerId:null,tickTimerId:null,TARGET_COUNT:3,playStarts:{record:id=>starts.push(id)}};
 vm.runInNewContext(cut('function clearAllTimers','function readBestRecord')+
  cut('function runCountdown','function updateClock'),c);
 c.document.hidden=false;c.runCountdown(0);const stale=next;
 c.document.hidden=true;events.get('visibilitychange')?.();stale();assert.deepEqual(starts,[]);
 c.clearAllTimers();c.game={phase:'countdown',play:{id}};c.document.hidden=false;events.get('visibilitychange')?.();
 c.runCountdown(0);stale();assert.deepEqual(starts,[]);next();next();assert.deepEqual(starts,[id]);
});

test('a result or clear racing between recovery read and write always wins',async()=>{
 for(const action of ['finish','clear','start']){
  const d=disk(),owner=key+':recovery',slot=owner+':'+id;
  d.quota=true;const a=tab(d,async()=>ack);a.finish();a.show();await a.drain();d.quota=false;
  let raced=false;const put=d.setItem.bind(d);
  d.setItem=(k,v)=>{
   if(!raced&&(k===slot||k===key)){
    raced=true;
    if(action==='finish')tab(d,null,'').finish();
    else{put(owner,'');put(key,'');}
   }
   put(k,v);
  };
  a.retry();await a.drain();assert.ok(raced);
  assert.equal(JSON.parse(d.getItem(tomb)).state,'submitted');
  assert.equal(d.getItem(owner),'');assert.equal(d.getItem(slot),null);
  const b=tab(d,null);assert.equal(b.restore(),action==='finish');
  if(action==='finish')assert.equal(b.read().playerName,'');else assert.equal(d.getItem(key),'');
 }
});
test('malformed or misowned rescue cannot restore and next finish expires only display copy',async()=>{
 const d=disk(),owner=key+':recovery',slot=owner+':'+id;
 d.quota=true;const a=tab(d,async()=>ack);a.finish();a.show();await a.drain();d.quota=false;
 a.retry();await a.drain();assert.equal(d.getItem(key),null);
 const raw=d.getItem(slot);assert.equal(JSON.parse(raw).play.id,id);
 d.setItem(slot,'{');assert.equal(tab(d,null).restore(),false);
 d.setItem(slot,raw.replace(id,'bbbbbbbb-2222-4222-8222-222222222222'));assert.equal(tab(d,null).restore(),false);
 d.setItem(slot,raw);tab(d,null,'').finish();
 assert.equal(d.getItem(slot),null);assert.equal(JSON.parse(d.getItem(tomb)).state,'submitted');
});

test('the actual one-second ending reconciles completed local and peer deliveries without resubmission',async()=>{
 for(const peer of [false,true])for(const accepted of [false,true]){
  const d=disk(),sent=[],rpc=async(_,p)=>{sent.push(p.p_submission_id);return accepted?ack:[{accepted:false}]};
  const a=tab(d,rpc);
  a.clear();assert.equal(a.read().phase,'ending');assert.equal(a.ending().delay,1000);
  const raw=d.getItem(key);
  await (peer?tab(d,rpc):a).drain();
  const status=accepted?'submitted':'rejected';
  assert.equal(JSON.parse(d.getItem(tomb)).state,status);
  assert.equal(a.read().phase,'ending');
  a.ending().f();await a.drain();
  assert.equal(a.read().submissionStatus,status);
  assert.equal(a.displayed(),accepted?'rankingSent':'rankingSendFailed');
  assert.deepEqual(sent,[id]);assert.equal(d.getItem(key),raw);
  const reload=tab(d,null);assert.ok(reload.restore());assert.equal(reload.read().submissionStatus,status);
 }
});
test('a delayed old delivery never owns a same-name same-score new result during its ending',async()=>{
 for(const accepted of [false,true]){
  const d=disk(),next='bbbbbbbb-2222-4222-8222-222222222222';
  let release;
  const a=tab(d,()=>new Promise(r=>release=r));a.clear();
  const pending=a.drain();
  const b=tab(d,async(_,p)=>(p.p_submission_id===id?accepted:!accepted)?ack:[{accepted:false}],'A',next);b.clear();
  const newer=d.getItem(key);
  await b.drain();b.ending().f();await b.drain();
  release(accepted?ack:[{accepted:false}]);await pending;
  a.ending().f();await a.drain();
  assert.equal(a.read().submissionStatus,accepted?'submitted':'rejected');
  assert.equal(b.read().submissionStatus,accepted?'rejected':'submitted');
  assert.equal(d.getItem(key),newer);
  const c=tab(d,null);assert.ok(c.restore());assert.equal(c.read().play.id,next);
  assert.equal(c.read().submissionStatus,b.read().submissionStatus);
 }
});
test('a receipt whose tombstone was not stored during the ending keeps the warning',async()=>{
 const d=disk(),a=tab(d,async()=>ack);a.clear();d.full=true;
 await a.drain();a.ending().f();await a.drain();
 assert.equal(a.read().submissionStatus,'submitted');assert.equal(a.stored(),false);
 assert.equal(a.displayed(),'resultUnsaved');
 const b=tab(d,null);assert.ok(b.restore());assert.equal(b.read().submissionStatus,'pending');
});

test('a peer ACK after transition wins over this tab losing its in-flight reply',async()=>{
 const d=disk();let fail;
 const a=tab(d,()=>new Promise((_,reject)=>fail=reject));a.clear();
 const pending=a.drain();a.ending().f();
 const snap=d.getItem(key);await tab(d,async()=>ack).drain();
 fail(new Error('reply lost'));await pending;
 assert.equal(a.read().submissionStatus,'submitted');assert.equal(a.displayed(),'rankingSent');
 assert.equal(d.getItem(key),snap);assert.equal(JSON.parse(d.getItem(tomb)).state,'submitted');
});

test('a delayed reply and drain completion are inert after another result takes ownership',async()=>{
 const d=disk(),next='bbbbbbbb-2222-4222-8222-222222222222';
 let release;
 const a=tab(d,()=>new Promise(r=>release=r));a.clear();a.ending().f();
 const pending=a.drain();
 const b=tab(d,async(_,p)=>p.p_submission_id===id?ack:[{accepted:false}],'A',next);
 b.clear();await b.drain();b.ending().f();await b.drain();
 assert.ok(a.restore());const raw=d.getItem(key);
 assert.equal(a.read().play.id,next);assert.equal(a.read().submissionStatus,'rejected');
 release(ack);await pending;
 assert.equal(a.read().play.id,next);assert.equal(a.read().submissionStatus,'rejected');
 assert.equal(a.displayed(),'rankingSendFailed');assert.equal(d.getItem(key),raw);
});
