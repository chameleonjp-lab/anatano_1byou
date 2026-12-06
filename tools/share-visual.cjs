// Sharing acceptance only. Every external HTTP request is denied or mocked before navigation.
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8'),catalogs=JSON.parse(html.match(/<script id="locale-catalogs" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const engine=process.env.BROWSER==='webkit'?webkit:chromium,engineName=process.env.BROWSER==='webkit'?'webkit':'chromium';
async function visible(page,selector){const el=page.locator(selector);assert.ok(await el.isVisible(),selector);await el.scrollIntoViewIfNeeded();const v=await el.evaluate(n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);let opacity=1;for(let p=n;p;p=p.parentElement)opacity*=Number(getComputedStyle(p).opacity);const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{width:r.width,height:r.height,opacity,pointer:s.pointerEvents,hit:n===hit||n.contains(hit),color:s.color,bg:s.backgroundColor};});assert.ok(v.width>=44&&v.height>=44,selector+JSON.stringify(v));assert.ok(v.opacity>0&&v.pointer!=='none'&&v.hit,selector+JSON.stringify(v));if(selector.includes('share')){assert.equal(v.bg,'rgb(0, 0, 0)');assert.equal(v.color,'rgb(255, 255, 255)');}}
async function capture(page,phase,lang){
 const prefix=phase==='home'?'#homeScreen':'#resultScreen',share=phase==='home'?'#shareGameBtn':'#shareResultBtn';
 for(const viewport of[{width:402,height:874},{width:874,height:402}]){
  await page.setViewportSize(viewport);await visible(page,share);await visible(page,prefix+' a[href*="ranking.html"]');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:path.join(root,'test-artifacts',`${engineName}-${phase}-${lang}-${viewport.width}x${viewport.height}.png`),fullPage:true});
  if(phase==='result')await page.waitForFunction(()=>document.querySelector('#resultImageSave').getAttribute('href')?.startsWith('blob:'));
  const beforeCount=await page.evaluate(()=>window.__shareIntents.length);
  await page.tap(share);
  const intents=await page.evaluate(()=>window.__shareIntents.slice());assert.equal(intents.length,beforeCount+1,'each viewport tap must create a fresh intent');
  const url=new URL(intents[beforeCount]);assert.equal(url.origin,'https://x.com');assert.equal(url.pathname,phase==='home'?'/intent/post':'/intent/tweet');const text=url.searchParams.get('text');
  assert.equal(text.split('#あなたの1秒って').length-1,1);assert.equal(text.split('#ゲーム制作').length-1,1);assert.ok(text.endsWith('https://chameleonjp-lab.github.io/anatano_1byou/'));
  if(phase==='home')assert.equal(text,[catalogs[lang].gameTitle,catalogs[lang].shareDescription,'#あなたの1秒って #ゲーム制作','https://chameleonjp-lab.github.io/anatano_1byou/'].join('\n'));
  else{assert.ok(text.includes(catalogs[lang].gameTitle));assert.ok(text.includes(catalogs[lang].finalScore.replace('{score}','0.33')));assert.ok(text.includes(catalogs[lang].result.replace('{result}',catalogs[lang].clear)));}
  assert.equal(await page.locator('#commonShareFallback').evaluate(n=>n.open),false);
 }
}

(async()=>{const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;let browser;
try{browser=await engine.launch({headless:true,...(engine===chromium&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}: {})});const context=await browser.newContext({viewport:{width:402,height:874},isMobile:true,hasTouch:true,locale:'ja-JP',serviceWorkers:'block'});await context.routeWebSocket('**/*',socket=>socket.close());await context.route('**/*',route=>{const req=route.request();if(req.url().startsWith('blob:'+origin+'/'))return route.continue();if(new URL(req.url()).origin!==origin||!['GET','HEAD'].includes(req.method()))return route.abort();return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:req.method()==='HEAD'?'':html});});const page=await context.newPage();let scoreAttempts=0;const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(()=>{window.__shareIntents=[];Object.defineProperty(navigator,'canShare',{value:()=>false,configurable:true});window.open=url=>{if(url)window.__shareIntents.push(url);return {opener:null,location:{replace:url=>window.__shareIntents.push(url)}};};});await page.route('**/*.supabase.co/**',route=>{const rpc=route.request().url().split('/').pop();if(rpc.startsWith('submit')){scoreAttempts++;return route.abort();}if(rpc==='get_game_play_stats')return route.fulfill({json:[{total_play_count:0,player_count:0}]});return route.fulfill({json:[]});});fs.mkdirSync(path.join(root,'test-artifacts'),{recursive:true});await page.goto(origin);await page.tap('#soundToggle');
 const share=page.locator('#shareGameBtn');await share.evaluate(n=>n.style.display='none');await assert.rejects(()=>visible(page,'#shareGameBtn'));await share.evaluate(n=>n.style.removeProperty('display'));await share.evaluate(n=>n.parentElement.style.opacity='0');await assert.rejects(()=>visible(page,'#shareGameBtn'));await share.evaluate(n=>n.parentElement.style.removeProperty('opacity'));
 for(const lang of Object.keys(catalogs)){await page.selectOption('#languageSelect',lang);assert.equal(await share.textContent(),catalogs[lang].shareX);await capture(page,'home',lang);}
 await page.selectOption('#languageSelect','ja');await page.tap('#startBtn');await page.evaluate(()=>{clearAllTimers();beginMeasurement();game.startedAt=performance.now()-1200;game.taps=game.targets.map(n=>n+0.11);finishGame('clear')});await page.waitForFunction(()=>document.body.dataset.screen==='result');await page.waitForFunction(()=>game.finalScore===0.33);const state=await page.evaluate(()=>({phase:game.phase,score:game.finalScore,targets:game.targets,taps:game.taps}));
 for(const lang of Object.keys(catalogs)){await page.evaluate(l=>window.gameI18n.setLanguage(l),lang);assert.equal(await page.locator('#shareResultBtn').textContent(),catalogs[lang].shareX);await capture(page,'result',lang);assert.deepEqual(await page.evaluate(()=>({phase:game.phase,score:game.finalScore,targets:game.targets,taps:game.taps})),state);}
 const oldFile=await page.locator('#resultImageSave').getAttribute('href');
 await page.evaluate(()=>{const i=gameI18n.language;gameI18n.setLanguage(i==='ja'?'en':'ja');});
 await page.waitForFunction(old=>{const href=document.querySelector('#resultImageSave').getAttribute('href');return href?.startsWith('blob:')&&href!==old;},oldFile);
 const ready=await page.locator('#resultImageSave').getAttribute('href');
 await page.evaluate(()=>{
   window.__nativePayload=null;window.__nativeReject=true;
   Object.defineProperty(navigator,'canShare',{value:({files})=>files[0] instanceof File,configurable:true});
   Object.defineProperty(navigator,'share',{value:arg=>{window.__nativePayload=arg;return window.__nativeReject?Promise.reject(new DOMException('cancelled','AbortError')):Promise.resolve();},configurable:true});
 });
 const before=await page.evaluate(()=>window.__shareIntents.length);
 await page.tap('#shareResultBtn');
 assert.equal(await page.evaluate(()=>window.__shareIntents.length),before);
 assert.equal(await page.locator('#resultImageActions').evaluate(n=>n.open),false);
 const proof=await page.evaluate(async href=>{const a=window.__nativePayload,file=a.files[0],known=new Uint8Array(await (await fetch(href)).arrayBuffer()),sent=new Uint8Array(await file.arrayBuffer());return {same:known.length===sent.length&&known.every((v,i)=>v===sent[i]),png:sent[0]===137&&sent[1]===80&&sent[2]===78&&sent[3]===71,knownHeader:Array.from(known.slice(0,8)),sentHeader:Array.from(sent.slice(0,8)),knownLength:known.length,sentLength:sent.length,url:a.url,text:a.text};},ready);
 assert.ok(proof.same&&proof.png,JSON.stringify(proof));assert.equal(proof.url,'https://chameleonjp-lab.github.io/anatano_1byou/');
 assert.ok(proof.text.includes('0.33'));
 await page.evaluate(()=>window.__nativeReject=false);
 await page.tap('#shareResultBtn');
 assert.equal(await page.locator('#resultScreen').isVisible(),true);
 assert.equal(scoreAttempts,0,'anonymous fixture must not attempt score submission');assert.deepEqual(errors,[]);console.log(`PASS ${engineName}: 15 locales x portrait/landscape x home/result, visible black/white X and 44px ranking, center hit, tap intent, negative controls, external deny, 0 score attempts`);
}finally{await browser?.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);process.exitCode=1;});
