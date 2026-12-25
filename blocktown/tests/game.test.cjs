const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
let browser, server, base;
before(async () => {
  server = createServer((req, res) => {
    if (req.url === '/favicon.ico') { res.writeHead(204).end(); return; }
    res.setHeader('Content-Type', 'text/html');
    res.end(readFileSync(join(__dirname, '..', 'index.html')));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, ...(process.env.BLOCKTOWN_BROWSER ? { executablePath: process.env.BLOCKTOWN_BROWSER } : {}) });
});
after(async () => { await browser?.close(); await new Promise(resolve => server?.close(resolve)); });
async function game(t, { width = 390, height = 844, start = true, solo = 'gemini-3.5-flash-lite' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => { await context.close(); assert.deepEqual(errors, [], 'No uncaught browser errors'); });
  await page.goto(base);
  await page.waitForSelector('#offlineBtn');
  // One named model means one request per attempt; the crew tests below use "auto".
  if (solo && !start) await page.fill('#modelName', solo);
  if (start) { await page.click('#offlineBtn'); await page.waitForSelector('#dialogueDone'); await page.click('#dialogueDone'); }
  return page;
}
async function sandbox(page) {
  await page.evaluate(() => {
    cancelDirector(); S = newState(); S.seed = 123; S.generated = true; S.directorMode = 'local'; playing = false; paused = false;
    traffic = []; pedestrians = []; police = []; bullets = []; particles = []; blocks.clear(); radioClear();
    S.player.invincible = 0; S.player.x = 0; S.player.y = 0; S.player.cash = 1800;
    directClock = -100000; cam = { x: 0, y: 0, z: .8 }; pendingDefeat = null; keys = {}; joy = { x: 0, y: 0 };
  });
}
const intersects = (a, b) => a && b && a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
for (const [width, height] of [[320,568], [360,640], [390,844], [768,1024], [844,390], [667,375], [1280,800]]) {
  test(`responsive controls and dialogue ${width}×${height}`, async t => {
    const page = await game(t, { width, height });
    const rect = async selector => (await page.locator(selector).isVisible()) ? page.locator(selector).boundingBox() : null;
    const controls = await rect('.touchActions'), stick = await rect('#stick'), mission = await rect('#mission');
    assert(!intersects(controls, stick), 'thumb controls are separated');
    assert(!intersects(mission, controls), 'mission does not cover actions');
    assert(!intersects(mission, stick), 'mission does not cover joystick');
    assert(controls.x >= 0 && controls.x + controls.width <= width && controls.y >= 0 && controls.y + controls.height <= height);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.equal(mission, null, 'mission starts tucked away');
    assert(await page.locator('#mission').evaluate(el => el.inert), 'closed drawer cannot capture taps or keyboard focus');
    assert.equal(await page.locator('#cityBtn').isVisible(), false);
    assert.equal(await page.locator('#mapBtn').isVisible(), false);
    const map=await rect('#minimapBox');
    assert(!intersects(map,stick), 'map clears the joystick');
    assert(stick.y-(map.y+map.height)>=4 && stick.y-(map.y+map.height)<=24, 'map sits just above the joystick');
    await page.click('#missionToggle');
    await page.waitForFunction(()=>$('mission').getBoundingClientRect().x>=43);
    const expanded=await rect('#mission');
    assert(expanded && expanded.x>=0 && expanded.x+expanded.width<=width, 'mission slides fully onto the screen');
    assert(!intersects(expanded,stick) && !intersects(expanded,controls), 'expanded story clears thumb controls');
    assert.equal(await page.evaluate(()=>paused),false, 'reading the mission leaves the city playable');
    await page.click('#missionToggle');
    await page.locator('#mission').waitFor({state:'hidden'});
    assert.equal(await page.locator('#mission').isVisible(),false);

    await page.evaluate(() => briefing());
    const radio = await rect('#radio');
    assert(!intersects(radio, controls), 'dialogue does not cover touch controls');
    assert(!intersects(radio, await rect('#mission')), 'dialogue does not cover mission');
    await page.locator('#dialogueDone').scrollIntoViewIfNeeded();
    await page.click('#dialogueDone');
    await page.click('#pauseBtn');
    const time = await page.evaluate(() => S.elapsed);
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => S.elapsed), time, 'menu pauses simulation');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#overlay').isVisible(), false);
  });
}
test('first local job completes through vehicle entry, collection and delivery; reward is paid once', async t => {
  const page = await game(t);
  const result = await page.evaluate(() => {
    playing = false; const reward = S.mission.reward, original = S.player.cash, car = vehicle(S.mission.state.vehicle);
    Object.assign(S.player, { x: car.x, y: car.y + 50 }); enterExit(); missionTick(1/60);
    const afterSteal = activeStep().type;
    Object.assign(car, activeStep().target); Object.assign(S.player, { x: car.x, y: car.y }); objectiveInteract();
    const collected = S.inventory.length;
    Object.assign(car, activeStep().target); Object.assign(S.player, { x: car.x, y: car.y }); objectiveInteract();
    missionTick(1); cancelDirector();
    return { afterSteal, collected, inventory: S.inventory.length, mission: S.mission, paid: S.player.cash-original, reward, history: S.history.length };
  });
  assert.equal(result.afterSteal, 'collect'); assert.equal(result.collected, 1); assert.equal(result.inventory, 0);
  assert.equal(result.mission, null); assert.equal(result.paid, result.reward); assert.equal(result.history, 1);
});
test('all local story arcs and choice branches validate', async t => {
  const page = await game(t); await sandbox(page);
  assert.equal(await page.evaluate(() => { for (let i=0; i<16; i++) { S.chapter=i; validateChapter(localPlan('chapter')); } return true; }), true);
});
test('helicopter diagonals have the same top speed and cannot land inside buildings', async t => {
  const page = await game(t); await sandbox(page);
  const result = await page.evaluate(() => {
    const fly = (x,y) => { S.vehicles=[]; const v=makeVehicle(0,0,'helicopter'); S.player.vehicle=v.id; v.air=true; const start={x:v.x,y:v.y}; joy={x,y}; for(let i=0;i<60;i++) update(1/60); return dist(v,start); };
    const straight=fly(1,0), diagonal=fly(1,1), v=vehicle(S.player.vehicle), b=getBlock(0,0).buildings[0];
    v.x=b.x+10; v.y=b.y+10; toggleFlight(); const blockedLanding=v.air;
    v.x=0;v.y=0;toggleFlight(); return {straight,diagonal,blockedLanding,landed:!v.air};
  });
  assert(Math.abs(result.straight-result.diagonal)<.01); assert(result.blockedLanding); assert(result.landed);
});
test('projectiles damage and destroy unoccupied vehicles; mission destruction has one outcome', async t => {
  const page = await game(t); await sandbox(page);
  const result = await page.evaluate(() => {
    compileMission({steps:[{type:'destroy',dx:150,dy:0,targetName:'Target van'}]}, {x:0,y:0});
    const v=vehicle(S.mission.state.vehicle), id=v.id;
    for(let i=0;i<4;i++) { bullets.push({x:v.x-40,y:v.y,vx:780,vy:0,life:1,owner:'player',air:false});tickProjectiles(.1); }
    missionTick(.1); destroyVehicle(v); cancelDirector();
    return {gone:!vehicle(id),mission:S.mission,history:S.history.length};
  });
  assert(result.gone);assert.equal(result.mission,null);assert.equal(result.history,1);
});
test('destroyed stolen mission vehicle fails later steps and safe respawn clears motion/reload', async t => {
  const page = await game(t); await sandbox(page);
  const result = await page.evaluate(() => {
    compileMission({steps:[{type:'steal',dx:100,dy:0},{type:'go',dx:900,dy:0}]},{x:0,y:0});
    const v=vehicle(S.mission.state.vehicle); S.player.vehicle=v.id;missionTick(.01);v.hp=0;destroyVehicle(v);
    const failed=S.lastOutcome.startsWith('FAILED'); S.player.reload=1;S.player.hp=1;S.player.invincible=0;S.home={x:180,y:180};keys.KeyW=true;
    damage(100);if(pendingDefeat)defeat(pendingDefeat);
    return {failed,reload:S.player.reload,vehicle:S.player.vehicle,hp:S.player.hp,solid:blocked(S.player.x,S.player.y,12),keys:Object.keys(keys).length};
  });
  assert(result.failed);assert.equal(result.reload,0);assert.equal(result.vehicle,null);assert.equal(result.hp,100);assert(!result.solid);assert.equal(result.keys,0);
});
test('hidden passengers are not run over by their own ride; dead pickups fail the objective', async t => {
  const page = await game(t); await sandbox(page);
  const result = await page.evaluate(() => {
    compileMission({steps:[{type:'escort',dx:600,dy:0}]},{x:0,y:0});
    const e=S.entities.find(e=>e.id===S.mission.state.passengerId),v=makeVehicle(0,0);e.hidden=true;e.x=v.x;e.y=v.y;v.speed=300;runOver(v,true);
    const health=e.hp;S.mission=null;compileMission({steps:[{type:'collect',dx:200,dy:0}]},{x:0,y:0});
    S.entities.find(e=>e.id===S.mission.state.ids[0]).hp=0;missionTick(.01);cancelDirector();
    return {health,failed:S.lastOutcome.startsWith('FAILED')};
  });
  assert.equal(result.health,100);assert(result.failed);
});
test('dead civilians expire and replacement spawns stay off camera and outside walls', async t => {
  const page = await game(t); await sandbox(page);
  const result = await page.evaluate(() => {
    pedestrians=[{id:'old',x:0,y:0,hp:0,deadAt:0}];S.elapsed=20;fillTraffic();
    return {old:pedestrians.some(e=>e.id==='old'),count:pedestrians.length,visible:pedestrians.some(e=>onScreen(e,40)),solid:pedestrians.some(e=>blocked(e.x,e.y,9))};
  });
  assert(!result.old);assert(result.count>0);assert(!result.visible);assert(!result.solid);
});
test('choice remains pending through pause and save/resume, even away from its marker', async t => {
  const page = await game(t);
  const result = await page.evaluate(async () => {
    playing=false;compileMission({steps:[{type:'choice',dx:0,dy:0,choices:[{label:'Public',cash:0,next:-1},{label:'Private',cash:0,next:-1}]}]},S.player);
    Object.assign(S.player,activeStep().target);objectiveInteract();const elapsed=S.mission.state.elapsed;
    showPanel(closeHead('Pause'));const held=radioHold===S.mission.id;playing=true;closePanel();missionTick(10);
    const frozen=S.mission.state.elapsed===elapsed;await saveGame();const data=JSON.parse(JSON.stringify(S));
    radioClear();S=data;S.player.x+=1000;closePanel();playing=false;
    return {held,frozen,valid:validSave(data),restored:radioHold===S.mission.id,buttons:document.querySelectorAll('#radioButtons button').length};
  });
  assert(result.held);assert(result.frozen);assert(result.valid);assert(result.restored);assert.equal(result.buttons,2);
  await page.click('#dialogueDone');assert.equal(await page.evaluate(()=>S.mission),null);
});
test('invalid branch inventory, paid-only choices, and malformed saves are rejected', async t => {
  const page = await game(t);
  const result = await page.evaluate(() => {
    const rejected=[];
    for(const mission of [{steps:[{type:'deliver',item:'missing'}]},{steps:[{type:'choice',choices:[{cash:-100},{cash:-20}]}]},{steps:[{type:'go',next:0}]}]) {try{validateChapter({mission});rejected.push(false)}catch{rejected.push(true)}}
    const good=validSave(S),bad=JSON.parse(JSON.stringify(S));bad.player.heat=200;
    const badHeat=validSave(bad);bad.player.heat=0;bad.mission.steps[0].target.x='invalid';
    return {rejected,good,badHeat,badTarget:validSave(bad)};
  });
  assert(result.rejected.every(Boolean));assert(result.good);assert(!result.badHeat);assert(!result.badTarget);
});
test('world operations protect occupied vehicles and mission actors; fires warn and expire', async t => {
  const page = await game(t);await sandbox(page);
  const result = await page.evaluate(() => {
    const v=makeVehicle(0,0),e=makeEntity(0,200,'npc','Courier');S.player.vehicle=v.id;
    applyWorld({worldOps:[{op:'remove',id:v.id},{op:'update',id:e.id,behavior:'follow'}],incidents:[{kind:'fire',dx:700,dy:0,duration:20}]},S.player);
    const kept=!!vehicle(v.id),behavior=e.behavior,fire=S.incidents[0];S.player.vehicle=null;Object.assign(S.player,{x:fire.x,y:fire.y});tickIncidents(1);const warned=S.player.hp===100;
    tickIncidents(5);const hurt=S.player.hp<100;tickIncidents(20);
    return {kept,behavior,warned,hurt,expired:!S.incidents.length};
  });
  assert(result.kept);assert.equal(result.behavior,'follow');assert(result.warned);assert(result.hurt);assert(result.expired);
});
test('Gemini rate limit leaves a playable city and queues retry without imposing an offline story', async t => {
  const page = await game(t,{start:false});let requests=0;
  await page.route('https://generativelanguage.googleapis.com/**',route=>{requests++;assert(!route.request().url().includes('test-key'));return route.fulfill({status:429,contentType:'application/json',body:JSON.stringify({error:{message:'quota'}})});});
  await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.waitForFunction(()=>S.directorRetry.pending&&!busy);
  const result=await page.evaluate(()=>({generated:S.generated,mission:!!S.mission,last:S.lastDirector,error:apiError,story:S.bible,chapter:S.chapter,paused,retry:S.directorRetry,people:S.entities.map(e=>e.name)}));
  assert(result.generated);assert(!result.mission);assert.equal(result.last,'pending');assert.match(result.error,/quota/i);assert.equal(requests,1);assert.equal(result.story,'');assert.equal(result.chapter,0);assert(!result.paused);assert(result.retry.nextAt>Date.now());assert(!result.people.includes('Mara Vale'));
});
test('invalid AI output is repaired before any world changes are applied',async t=>{
  const page=await game(t,{start:false});let count=0;
  await page.route('https://generativelanguage.googleapis.com/**',async route=>{
    count++;const j=count===1?{city:'Must not leak',spawns:[{kind:'vehicle',name:'Invalid plan car'}],mission:{steps:[{type:'deliver',item:'unobtainable'}]}}:{city:'Verified City',mission:{title:'Valid plan',steps:[{type:'go',text:'Go to the pier',dx:400,dy:0}]}};
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(j)}]},finishReason:'STOP'}]})});
  });
  await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.waitForSelector('#dialogueDone');
  assert.equal(count,2);assert.equal(await page.evaluate(()=>S.city),'Verified City');assert.equal(await page.evaluate(()=>S.vehicles.some(v=>v.name==='Invalid plan car')),false);
});

test('power connections, medicine stock and treatment have persistent real effects', async t => {
  const page=await game(t);
  const result=await page.evaluate(()=>{
    playing=false;cancelDirector();S.mission=null;radioClear();paused=false;
    const grid=creation('harbor_grid'),clinic=creation('harbor_clinic'),bench=creation('harbor_workshop');
    const before=creationPowered(clinic),power=S.citySim.power;
    performCreationAction(bench,bench.actions[0],true);
    const restored=performCreationAction(grid,grid.actions[0],true),after=creationPowered(clinic);
    const stock=clinic.actions.find(a=>a.id==='stock');S.inventory.push('Medicine crate');performCreationAction(clinic,stock,true);
    const stocked=creationPowered(clinic),supplies=S.citySim.supplies;
    S.player.hp=20;const cash=S.player.cash;performCreationAction(clinic,clinic.actions.find(a=>a.id==='treat'),true);
    const repeat=performCreationAction(grid,grid.actions[0],true);
    return {before,after,restored,stocked,state:clinic.state,power:S.citySim.power-power,supplies,hp:S.player.hp,paid:cash-S.player.cash,consumed:!S.inventory.includes('Medicine crate'),repeat,facts:S.facts.length,save:validSave(S)};
  });
  assert(!result.before);assert(result.restored);assert(!result.after,'empty cold room is not operational');assert(result.stocked);assert.equal(result.state,'stocked');assert.equal(result.power,18);assert(result.supplies>64);assert.equal(result.hp,100);assert.equal(result.paid,50);assert(result.consumed);assert(!result.repeat);assert(result.facts>=10);assert(result.save);
});

test('work consumes supplies only on completion and cancels without charging if interrupted',async t=>{
  const page=await game(t);const result=await page.evaluate(()=>{
    playing=false;cancelDirector();S.mission=null;radioClear();paused=false;
    const bench=creation('harbor_workshop'),grid=creation('harbor_grid'),a=grid.actions[0];
    performCreationAction(bench,bench.actions[0],true);Object.assign(S.player,grid.access);
    performCreationAction(grid,a);tickWork(2);const progress=S.work.progress;livingSnapshot();const retained=!!S.work;
    S.player.x+=200;tickWork(1);const cancelled=!S.work&&grid.state==='broken'&&!a.used;
    Object.assign(S.player,grid.access);performCreationAction(grid,a);for(let i=0;i<301;i++)tickWork(1/60);
    return {progress,retained,cancelled,done:grid.state==='working',uses:a.uses,work:S.work};
  });assert.equal(result.progress,2);assert(result.retained);assert(result.cancelled);assert(result.done);assert.equal(result.uses,1);assert.equal(result.work,null);
});

test('construction rejects cycles, missing items/actions and invalid geometry before mutation',async t=>{
  const page=await game(t);await sandbox(page);
  const result=await page.evaluate(()=>{
    const failures=[];
    for(const j of [
      {creations:[{id:'one',links:['two']},{id:'two',links:['one']}],mission:{steps:[{type:'go'}]}},
      {creations:[{id:'lab',actions:[{id:'test',consume:['Unobtainable sample']}]}],mission:{steps:[{type:'use',creation:'lab',action:'test'}]}},
      {creations:[{id:'lab',actions:[]}],mission:{steps:[{type:'use',creation:'lab',action:'missing'}]}},
      {creations:[{id:'lab',parts:[{shape:'polygon',points:[['bad',2]]}]}],mission:{steps:[{type:'go'}]}},
      {creations:[{id:'lab',links:['does_not_exist']}],mission:{steps:[{type:'go'}]}},
    ]){try{validateChapter(j);failures.push(false)}catch{failures.push(true)}}
    return {failures,count:S.creations.length};
  });assert(result.failures.every(Boolean));assert.equal(result.count,0);
});

test('new constructions fit their physical bounds, keep roads and access clear across seeds',async t=>{
  const page=await game(t);await sandbox(page);
  const result=await page.evaluate(()=>{
    const errors=[];
    for(let seed=1;seed<=24;seed++){
      S=newState();S.seed=seed;blocks.clear();sprites.clear();applyWorld(groundedLocalPlan('chapter'),{x:0,y:0});
      for(const c of S.creations){
        if(blockedBuilding(c.x,c.y,Math.hypot(c.w,c.h)/2)||blocked(c.access.x,c.access.y,11))errors.push({seed,id:c.id});
        if(!blocked(c.x,c.y,5))errors.push({seed,id:c.id,solid:false});
        const rx=Math.abs(mod(c.x+CELL/2,CELL)-CELL/2),ry=Math.abs(mod(c.y+CELL/2,CELL)-CELL/2);
        if(rx-c.w/2<=58||ry-c.h/2<=58)errors.push({seed,id:c.id,road:true});
      }
    }return errors;
  });assert.deepEqual(result,[]);
});

test('180 connected local chapters remain playable and preserve essential infrastructure during cleanup',async t=>{
  const page=await game(t);await sandbox(page);
  const result=await page.evaluate(()=>{
    const jobs=[];S=newState();S.seed=123;playing=false;blocks.clear();paused=false;
    for(let chapter=0;chapter<180;chapter++){
      const plan=localPlan('chapter');validateChapter(plan);applyWorld(plan,{x:S.player.x,y:S.player.y});S.chapter++;S.generated=true;compileMission(plan.mission,{x:S.player.x,y:S.player.y});
      const title=S.mission.title;let guard=0;
      while(S.mission&&guard++<20){
        const s=activeStep();S.mission.state.briefing=false;radioClear();paused=false;
        if(s.type==='steal'){const v=vehicle(S.mission.state.vehicle);S.player.vehicle=v.id;Object.assign(S.player,{x:v.x,y:v.y});missionTick(.1)}
        else if(s.type==='race'){const v=vehicle(S.player.vehicle)||S.vehicles.find(v=>v.hp>0);if(!v)throw Error('Missing race vehicle');S.player.vehicle=v.id;Object.assign(v,s.target);Object.assign(S.player,s.target);missionTick(.1);}
        else if(s.type==='destroy'){const v=vehicle(S.mission.state.vehicle);for(let i=0;i<5;i++){bullets.push({x:v.x-40,y:v.y,vx:780,vy:0,life:1,owner:'player',air:false});tickProjectiles(.1)}missionTick(.1);}
        else if(s.type==='escape'){S.player.heat=0;police=[];missionTick(.1);}
        else if(s.type==='use'){const c=creation(s.creation),a=c.actions.find(a=>a.id===s.action);Object.assign(S.player,c.access);if(!performCreationAction(c,a,true))throw Error(title+': '+actionBlocked(c,a));}
        else if(s.type==='inspect'){const c=creation(s.creation);Object.assign(S.player,c.access);inspectCreation(c);}
        else if(s.type==='choice'){Object.assign(S.player,s.target);objectiveInteract();document.getElementById('dialogueDone').click();}
        else if(s.type==='escort'){Object.assign(S.player,S.mission.state.pickup);objectiveInteract();Object.assign(S.player,s.target);missionTick(.1);}
        else if(s.type==='interact'){Object.assign(S.player,s.target);objectiveInteract();document.getElementById('dialogueDone').click();}
        else{Object.assign(S.player,s.target);objectiveInteract();missionTick(.1);}
      }
      if(S.mission)throw Error('Stalled: '+title);cancelDirector();jobs.push(title);S.elapsed+=70;S.player.vehicle=null;S.player.cash=1000;
    }
    return {jobs,history:S.history.length,grid:creation('harbor_grid').state,clinic:creation('harbor_clinic').state,broadcast:creation('harbor_radio').actions[0].used,creations:S.creations.length,valid:validSave(S)};
  });assert.equal(result.jobs.length,180);assert.equal(result.history,40);assert.equal(result.grid,'working');assert.equal(result.clinic,'stocked');assert(result.broadcast);assert(result.creations>12);assert(result.creations<=160);assert(result.valid);
});

test('economy free roam keeps simulation alive without requesting new chapters or updates',async t=>{
  const page=await game(t);await sandbox(page);
  const result=await page.evaluate(()=>{
    S.freeRoam=true;S.directorMode='ai';key='never-call';S.mission=null;directClock=400;const before=S.elapsed;
    for(let i=0;i<120;i++)update(1/60);
    return {requests:S.requests,elapsed:S.elapsed-before,mission:S.mission};
  });assert.equal(result.requests,0);assert(result.elapsed>1.9);assert.equal(result.mission,null);
});

test('traffic waits for actual red lights and proceeds on green',async t=>{
  const page=await game(t);await sandbox(page);
  const result=await page.evaluate(()=>{
    S.player.x=-2000;S.player.y=-2000;S.citySim.power=80;
    const node={x:480,y:0};S.elapsed=16-(hash(1,0,S.seed)%8);
    const v={id:'signal-test',x:300,y:24,a:0,dir:0,nextNode:node,speed:75,cruise:90,hp:100,length:64,width:32,mass:1,traffic:true,route:[],wait:0,hold:0,stuck:0,mix:0,overtaking:0};traffic=[v];trafficRoute(v);
    for(let i=0;i<240;i++)trafficTick(1/60);const red=v.x;
    S.elapsed=1-(hash(1,0,S.seed)%8)+28;for(let i=0;i<120;i++)trafficTick(1/60);
    return {red,green:v.x};
  });assert(result.red<410);assert(result.green>result.red+40);
});

test('new city state survives save/resume and version one sessions migrate',async t=>{
  const page=await game(t);const result=await page.evaluate(async()=>{
    playing=false;cancelDirector();S.mission=null;radioClear();S.freeRoam=true;creation('harbor_grid').state='working';S.citySim.trust=73;
    await saveGame();const saved=JSON.parse(JSON.stringify(savedGame));const v2=validSave(saved);saved.version=1;delete saved.creations;delete saved.citySim;delete saved.facts;
    const old=validSave(saved);ensureLivingState(saved);return{v2,old,version:saved.version,release:saved.release,trust:savedGame.citySim.trust,grid:savedGame.creations.find(c=>c.id==='harbor_grid').state};
  });assert(result.v2);assert(result.old);assert.equal(result.version,2);assert.equal(result.release,'2.3.0');assert.equal(result.trust,73);assert.equal(result.grid,'working');
});

test('failed infrastructure work opens a different backup solution without blocking later chapters',async t=>{
  const page=await game(t);const result=await page.evaluate(()=>{
    playing=false;cancelDirector();S.mission=null;S.chapter=2;S.history=[{title:'The Lights We Need',verbs:['use','inspect','use'],outcome:'FAILED'}];S.lastOutcome='FAILED: The Lights We Need';
    const plan=localPlan('chapter');validateChapter(plan);applyWorld(plan,S.player);compileMission(plan.mission,S.player);
    const title=S.mission.title;S.mission.state.briefing=false;radioClear();paused=false;const c=creation(activeStep().creation);advance(true,'Inspected the backup supply');
    performCreationAction(c,c.actions[0],true);const restored=creation('harbor_grid').state;finishMission(true,'Connected the backup supply');cancelDirector();
    const next=localPlan('chapter');validateChapter(next);return{title,restored,next:next.mission.title,valid:validSave(S)};
  });assert.equal(result.title,'The Backup Plan');assert.equal(result.restored,'working');assert.notEqual(result.next,'The Lights We Need');assert(result.valid);
});

test('the validator follows power states and costs through each story branch',async t=>{
  const page=await game(t);await sandbox(page);const result=await page.evaluate(()=>{
    const objects=[{id:'supply',state:'broken',actions:[{id:'repair',verb:'repair',state:'working'}]},{id:'radio',links:['supply'],actions:[{id:'broadcast',powered:true}]}];
    let rejected=false;try{validateChapter({creations:objects,mission:{steps:[{type:'use',creation:'radio',action:'broadcast'}]}})}catch{rejected=true}
    let valid=false;try{validateChapter({creations:objects,mission:{steps:[{type:'use',creation:'supply',action:'repair'},{type:'use',creation:'radio',action:'broadcast'}]}});valid=true}catch{}
    let costly=false;try{validateChapter({creations:[{id:'cost',actions:[{id:'a',cost:1200},{id:'b',cost:1200}]}],mission:{steps:[{type:'use',creation:'cost',action:'a'},{type:'use',creation:'cost',action:'b'}]}})}catch{costly=true}
    return{rejected,valid,costly};
  });assert(result.rejected);assert(result.valid);assert(result.costly);
});

test('recurring residents keep identity and schedules after mission completion; the dead stay dead',async t=>{
  const page=await game(t);const result=await page.evaluate(()=>{
    playing=false;cancelDirector();releaseMissionActors();S.mission=null;radioClear();paused=false;
    const mara=S.entities.find(e=>e.name==='Mara Vale'),id=mara.id;
    compileMission({steps:[{type:'interact',targetName:'Mara Vale',dx:800,dy:0}]},S.player);
    const reused=S.mission.state.ids[0]===id;finishMission(true,'Talked to Mara');cancelDirector();
    const remains=S.entities.some(e=>e.id===id&&e.schedule&&!e.mission);mara.hp=0;maintainActors();ensureTownResidents();
    let blocked=false;try{validateChapter({spawns:[{kind:'npc',name:'Mara Vale'}],mission:{steps:[{type:'go'}]}})}catch{blocked=true}
    const plan=localPlan('chapter');return{reused,remains,blocked,status:S.people['Mara Vale'].status,alive:S.entities.filter(e=>e.name==='Mara Vale'&&e.hp>0).length,contact:plan.mission.contact};
  });assert(result.reused);assert(result.remains);assert(result.blocked);assert.equal(result.status,'dead');assert.equal(result.alive,0);assert.notEqual(result.contact,'Mara Vale');
});

test('an invented lab arrives through the real Gemini contract and its work completes through the UI',async t=>{
  const page=await game(t,{start:false});let request;
  await page.route('https://generativelanguage.googleapis.com/**',async route=>{
    request=route.request().postDataJSON();
    const plan={city:'Canal City',creations:[{id:'water_lab',name:'Canal sample analyzer',role:'utility',purpose:'Tests water and produces a signed report.',dx:350,dy:200,w:60,h:40,parts:[{shape:'rect',w:90,h:80,fill:'#74a8a0'},{shape:'circle',r:22,fill:'#cbd6ab',motion:'spin'}],actions:[{id:'analyze',label:'Analyze the water sample',verb:'operate',duration:1,once:true,gives:['Signed water report'],city:{safety:3}}]}],mission:{title:'What We Drink',contact:'Water engineer',brief:'Run the sample analyzer.',steps:[{type:'use',creation:'water_lab',action:'analyze',text:'Use the analyzer and complete its test.'}]}};
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(plan)}]},finishReason:'STOP'}]})});
  });await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.click('#dialogueDone');
  await page.evaluate(()=>{Object.assign(S.player,creation('water_lab').access);S.player.invincible=20;});
  await page.keyboard.press('KeyF');await page.getByRole('button',{name:'Analyze the water sample'}).click();
  await page.waitForFunction(()=>S.inventory.includes('Signed water report'));
  assert.equal(await page.evaluate(()=>creation('water_lab').actions[0].uses),1);assert.equal(await page.evaluate(()=>S.history.length),1);
  assert(request.generationConfig.responseJsonSchema.required.includes('mission'));assert.equal(request.generationConfig.responseMimeType,'application/json');assert.match(request.systemInstruction.parts[0].text,/You are the STORY AI/);assert(!JSON.stringify(request).includes('test-key'));
});

test('Gemini cooldown prevents early retries without creating a replacement chapter',async t=>{
  const page=await game(t,{start:false});let requests=0;
  await page.route('https://generativelanguage.googleapis.com/**',route=>{requests++;return route.fulfill({status:429,headers:{'Retry-After':'120','Access-Control-Expose-Headers':'Retry-After'},contentType:'application/json',body:JSON.stringify({error:{message:'quota',details:[{retryDelay:'120s'}]}})})});
  await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.waitForFunction(()=>S.directorRetry.pending&&!busy);
  await page.evaluate(async()=>{await direct('chapter');directorHeartbeat()});
  assert.equal(requests,1);assert.equal(await page.evaluate(()=>S.lastDirector),'pending');assert.equal(await page.evaluate(()=>!!S.mission),false);assert(await page.evaluate(()=>S.aiCooldown>Date.now()+110000));
});

test('rooftop H markers are usable: land, take stairs down, return and take off',async t=>{
  const page=await game(t);await sandbox(page);const result=await page.evaluate(()=>{
    const b=getBlock(0,0).buildings[0];b.roof='helipad';b.parts=[{x:b.x,y:b.y,w:b.w,h:b.h}];
    const v=makeVehicle(0,0,'helicopter');S.player.vehicle=v.id;v.air=true;v.x=b.x+b.w/2;v.y=b.y+b.h/2;Object.assign(S.player,{x:v.x,y:v.y});toggleFlight();
    const landed=!v.air&&v.rooftop===b.id,groundCars=allGroundCars().includes(v);enterExit();const exited=!S.player.vehicle&&!blocked(S.player.x,S.player.y,11);
    enterExit();const returned=S.player.vehicle===v.id;toggleFlight();return{landed,groundCars,exited,returned,flying:v.air&&!v.rooftop};
  });assert(result.landed);assert(!result.groundCars);assert(result.exited);assert(result.returned);assert(result.flying);
});

test('fire crews travel to incidents and contain them without an AI request',async t=>{
  const page=await game(t);await sandbox(page);const result=await page.evaluate(()=>{
    S.incidents=[{id:'test-fire',x:504,y:24,kind:'fire',name:'Test engine fire',radius:55,remaining:110,warning:0}];
    tickResponders(.1);const response=S.dispatch.length===1;
    for(let i=0;i<6000&&S.incidents[0].remaining>0;i++)tickResponders(1/60);
    return{response,contained:S.incidents[0].remaining===0,reported:S.facts.some(f=>f.kind==='response'),requests:S.requests,dispatch:S.dispatch};
  });assert(result.response);assert(result.contained,JSON.stringify(result));assert(result.reported);assert.equal(result.requests,0);
});

test('free roam permits real medicine purchases and clinic deliveries without accepting a mission',async t=>{
  const page=await game(t);const result=await page.evaluate(()=>{
    playing=false;cancelDirector();releaseMissionActors();S.mission=null;S.freeRoam=true;radioClear();paused=false;
    const freight=creation('harbor_freight'),clinic=creation('harbor_clinic');const cash=S.player.cash;
    const bought=performCreationAction(freight,freight.actions[0],true);const duplicate=performCreationAction(freight,freight.actions[0],true);
    const stocked=performCreationAction(clinic,clinic.actions[0],true);return{bought,duplicate,stocked,paid:cash-S.player.cash,medicine:S.inventory.includes('Medicine crate'),receipt:S.inventory.includes('Clinic delivery receipt'),mission:S.mission};
  });assert(result.bought);assert(!result.duplicate);assert(result.stocked);assert.equal(result.paid,60);assert(!result.medicine);assert(result.receipt);assert.equal(result.mission,null);
});

test('ten minutes of autonomous town simulation stays finite, saveable and within population limits',async t=>{
  const page=await game(t);const result=await page.evaluate(()=>{
    playing=false;cancelDirector();S.mission=null;releaseMissionActors();radioClear();S.freeRoam=true;S.aiPolicy='economy';paused=false;
    for(let i=0;i<36000;i++){update(1/60);if(pendingDefeat)defeat(pendingDefeat)}
    const actors=[S.player,...S.entities,...S.vehicles,...traffic,...pedestrians,...police];
    return{finite:actors.every(a=>Number.isFinite(a.x)&&Number.isFinite(a.y)),valid:validSave(S),population:pedestrians.length,traffic:traffic.length,entities:S.entities.length,elapsed:S.elapsed,requests:S.requests};
  });assert(result.finite);assert(result.valid);assert(result.population<=38);assert(result.traffic<=22);assert(result.entities<=150);assert(result.elapsed>=599);assert.equal(result.requests,0);
});

test('a full construction budget still permits a playable next chapter without changing essential services',async t=>{
  const page=await game(t);const result=await page.evaluate(()=>{
    playing=false;cancelDirector();releaseMissionActors();S.mission=null;radioClear();
    const template=creation('harbor_noticeboard');
    for(const b of nearbyBlocks(0,0,5).filter(b=>b.park))for(let row=0;row<8;row++)for(let col=0;col<8;col++){
      if(S.creations.length>=160)break;const q={x:b.x+100+col*38,y:b.y+100+row*38};if(blocked(q.x,q.y,18))continue;
      S.creations.push({...JSON.parse(JSON.stringify(template)),id:'capacity_'+S.creations.length,...q,w:16,h:16,access:{x:q.x,y:q.y+23},pinned:false,local:false});
    }
    const plan=localPlan('chapter');validateChapter(plan);applyWorld(plan,S.player);compileMission(plan.mission,S.player);
    return{count:S.creations.length,newSites:plan.creations.length,steps:S.mission.steps.length,valid:validSave(S),grid:!!creation('harbor_grid'),requests:S.requests};
  });assert.equal(result.count,160);assert.equal(result.newSites,0);assert.equal(result.steps,3);assert(result.valid);assert(result.grid);assert.equal(result.requests,0);
});

function originalStory(name, steps=[{type:'go',text:'Meet the contact at the marked street.',dx:700,dy:480}]){
  return{city:name+' City',summary:'A newcomer has been asked to help resolve a dispute involving '+name+'. No outcome has happened yet.',saga:{title:name+' Saga',premise:'An independent driver must choose which of two competing residents to trust in '+name+'.',playerRole:'Independent driver',tone:'Curious and grounded',themes:['trust','ambition'],conflict:'Two residents need incompatible things.'},cast:[{name:name+' Contact',role:'Neighborhood organizer',motive:'Keep a promise to a friend.'}],threads:['Who benefits from the disputed agreement?'],mission:{title:name+' Opening',contact:name+' Contact',brief:'Meet me at the marked street. Two people are asking for the same keys, and we need to learn who has a legitimate claim.',reward:800,steps}};
}
const jsonAI=(route,plan)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(plan)}]},finishReason:'STOP'}]})});
async function dueRetry(page){await page.evaluate(()=>{S.aiCooldown=0;S.directorRetry.nextAt=0;playing=true;paused=false;directorHeartbeat()})}

test('two new AI games have independent saga identities and an explicit invent-new-story contract',async t=>{
  const results=[];
  for(let i=0;i<2;i++){
    const page=await game(t,{start:false});let payload;
    await page.route('https://generativelanguage.googleapis.com/**',route=>{payload=JSON.parse(route.request().postDataJSON().contents[0].parts[0].text);return jsonAI(route,originalStory(i?'Glassworks':'Juniper'))});
    await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.waitForSelector('#dialogueDone');
    const result=await page.evaluate(()=>({id:S.saga.id,premise:S.saga.premise,origin:S.saga.origin,mission:S.mission.title,city:S.city,cast:S.cast.map(c=>c.name)}));
    assert.equal(payload.saga.phase,'invent_new_saga');assert.equal(payload.city,null);assert.equal(payload.chapter,0);assert.equal(payload.story,'');assert.equal(payload.cast.length,0);assert(payload.saga.inspiration.lens);assert(!JSON.stringify(payload).includes('Mara Vale'));assert(payload.creationBudget>0);assert(!payload.cityOperatingRules);assert.equal(result.origin,'ai');assert(!result.cast.includes('Mara Vale'));results.push(result);
  }
  assert.notEqual(results[0].id,results[1].id);assert.notEqual(results[0].premise,results[1].premise);assert.notEqual(results[0].mission,results[1].mission);
});

test('automatic retry uses current city facts and starts the original AI saga after a playable outage',async t=>{
  const page=await game(t,{start:false}),payloads=[];let requests=0;
  await page.route('https://generativelanguage.googleapis.com/**',route=>{
    requests++;payloads.push(JSON.parse(route.request().postDataJSON().contents[0].parts[0].text));
    return requests===1?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{message:'Temporary outage'}})}):jsonAI(route,originalStory('Clockmakers'));
  });
  await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.waitForFunction(()=>S.directorRetry.pending&&!busy);
  const before=await page.evaluate(()=>{const c=creation('civic_workshop');performCreationAction(c,c.actions[0],true);S.player.x=24;S.player.y=300;return{id:S.saga.id,chapter:S.chapter,story:S.bible,position:{x:S.player.x,y:S.player.y}}});
  assert.equal(before.chapter,0);assert.equal(before.story,'');assert.equal(requests,1);
  await dueRetry(page);await page.waitForSelector('#dialogueDone');
  const result=await page.evaluate(()=>({id:S.saga.id,chapter:S.chapter,mission:S.mission.title,retry:S.directorRetry.pending,inventory:S.inventory,last:S.lastDirector,exported:JSON.stringify(S),remembered:localStorage.getItem('afterlight-key')}));
  assert.equal(result.id,before.id);assert.equal(result.chapter,1);assert.equal(result.mission,'Clockmakers Opening');assert(!result.retry);assert.equal(result.last,'ai');assert(result.inventory.includes('Tool kit'));assert.equal(payloads[1].saga.id,before.id);assert(payloads[1].player.inventory.includes('Tool kit'));assert(payloads[1].establishedFacts.some(f=>f.kind==='interaction'));assert.deepEqual(payloads[1].position,before.position);assert(!result.exported.includes('test-key'));assert.equal(result.remembered,null);
});

test('repeated outages back off and keep retrying without creating local chapters',async t=>{
  const page=await game(t,{start:false});let requests=0;
  await page.route('https://generativelanguage.googleapis.com/**',route=>{requests++;return requests<3?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{message:'Still unavailable'}})}):jsonAI(route,originalStory('Festival'))});
  await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.waitForFunction(()=>S.directorRetry.attempts===1&&!busy);
  const first=await page.evaluate(()=>({id:S.saga.id,delay:S.directorRetry.nextAt-Date.now()}));
  await dueRetry(page);await page.waitForFunction(()=>S.directorRetry.attempts===2&&!busy);
  const second=await page.evaluate(()=>({id:S.saga.id,delay:S.directorRetry.nextAt-Date.now(),chapter:S.chapter,mission:S.mission}));
  assert.equal(second.id,first.id);assert(second.delay>first.delay);assert.equal(second.chapter,0);assert.equal(second.mission,null);
  await dueRetry(page);await page.waitForSelector('#dialogueDone');assert.equal(requests,3);assert.equal(await page.evaluate(()=>S.saga.id),first.id);
});

test('pending AI saga and retry deadline survive a real reload without storing the key',async t=>{
  const page=await game(t,{start:false});let requests=0;
  await page.route('https://generativelanguage.googleapis.com/**',route=>{requests++;return route.fulfill({status:429,headers:{'Retry-After':'120'},contentType:'application/json',body:JSON.stringify({error:{message:'quota'}})})});
  await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.waitForFunction(()=>S.directorRetry.pending&&!busy);
  const before=await page.evaluate(async()=>{S.player.cash=1777;await saveGame();return{id:S.saga.id,next:S.directorRetry.nextAt,seed:S.seed}});
  await page.reload();await page.waitForSelector('#continueBtn');await page.click('#continueBtn');
  const result=await page.evaluate(()=>({id:S.saga.id,next:S.directorRetry.nextAt,pending:S.directorRetry.pending,seed:S.seed,mode:S.directorMode,chapter:S.chapter,story:S.bible,cash:S.player.cash,paused,keySaved:localStorage.getItem('afterlight-key')}));
  assert.equal(result.id,before.id);assert.equal(result.seed,before.seed);assert.equal(result.next,before.next);assert(result.pending);assert.equal(result.mode,'ai');assert.equal(result.chapter,0);assert.equal(result.story,'');assert.equal(result.cash,1777);assert(!result.paused);assert.equal(result.keySaved,null);assert.equal(requests,1);
});

test('resume keeps the AI premise, mission index, inventory and city, then requests a continuation',async t=>{
  const page=await game(t,{start:false});const payloads=[];
  const opening=originalStory('Juniper',[{type:'collect',text:'Collect the signed lease.',dx:300,dy:0,item:'Signed lease',targetName:'Lease locker'},{type:'go',text:'Meet the organizer.',dx:900,dy:480},{type:'deliver',text:'Hand over the signed lease.',dx:1000,dy:480,item:'Signed lease',targetName:'Juniper Contact'}]);
  await page.route('https://generativelanguage.googleapis.com/**',route=>{const payload=JSON.parse(route.request().postDataJSON().contents[0].parts[0].text);payloads.push(payload);return jsonAI(route,payload.chapter?{...originalStory('Contradictory New City'),summary:'The signed lease was delivered. The next chapter follows the same local dispute.'}:opening)});
  await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.click('#dialogueDone');
  const before=await page.evaluate(async()=>{playing=false;Object.assign(S.player,activeStep().target);objectiveInteract();S.flags.kept_promise=true;await saveGame();return{id:S.saga.id,premise:S.saga.premise,mission:S.mission.id,index:S.mission.index,summary:S.bible}});
  await page.reload();await page.waitForSelector('#continueBtn');await page.click('#continueBtn');
  const restored=await page.evaluate(()=>({id:S.saga.id,premise:S.saga.premise,mission:S.mission.id,index:S.mission.index,summary:S.bible,inventory:S.inventory,city:S.city,flag:S.flags.kept_promise}));
  assert.equal(restored.id,before.id);assert.equal(restored.premise,before.premise);assert.equal(restored.mission,before.mission);assert.equal(restored.index,1);assert.equal(restored.summary,before.summary);assert(restored.inventory.includes('Signed lease'));assert(restored.flag);assert.equal(restored.city,'Juniper City');assert.equal(payloads.length,1);
  await page.evaluate(async()=>{playing=false;key='test-key';Object.assign(S.player,activeStep().target);missionTick(.1);Object.assign(S.player,activeStep().target);objectiveInteract();cancelDirector();await direct('chapter')});
  const continued=await page.evaluate(()=>({id:S.saga.id,premise:S.saga.premise,city:S.city,chapter:S.chapter,cast:S.cast.map(c=>c.name)}));
  assert.equal(payloads[1].saga.phase,'continue_existing_saga');assert.equal(payloads[1].saga.id,before.id);assert.equal(payloads[1].saga.premise,before.premise);assert.match(payloads[1].lastOutcome,/COMPLETED/);assert.equal(continued.id,before.id);assert.equal(continued.premise,before.premise);assert.equal(continued.city,'Juniper City');assert.equal(continued.chapter,2);assert(continued.cast.includes('Juniper Contact'));
});

test('recovery while a mission is active updates the world without replacing the current story or objective',async t=>{
  const page=await game(t,{start:false});let count=0;const modes=[];
  await page.route('https://generativelanguage.googleapis.com/**',route=>{count++;modes.push(JSON.parse(route.request().postDataJSON().contents[0].parts[0].text).mode);if(count===1)return jsonAI(route,originalStory('Night Market'));if(count===2)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{message:'Outage'}})});return jsonAI(route,{...originalStory('Wrong Replacement'),news:'The night market is still open.'})});
  await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.click('#dialogueDone');
  const before=await page.evaluate(async()=>{playing=false;const result={saga:S.saga.id,mission:S.mission.id,index:S.mission.index,premise:S.saga.premise,summary:S.bible};await direct('world');return result});
  assert.equal(await page.evaluate(()=>S.directorRetry.pending),true);await dueRetry(page);await page.waitForFunction(()=>!busy&&!S.directorRetry.pending);
  const after=await page.evaluate(()=>({saga:S.saga.id,mission:S.mission.id,index:S.mission.index,premise:S.saga.premise,summary:S.bible,city:S.city}));
  assert.deepEqual(modes,['chapter','world','world']);assert.equal(after.saga,before.saga);assert.equal(after.mission,before.mission);assert.equal(after.index,before.index);assert.equal(after.premise,before.premise);assert.equal(after.summary,before.summary);assert.equal(after.city,'Night Market City');
});

test('a schema rejection negotiates JSON mode once and retains semantic validation',async t=>{
  const page=await game(t,{start:false});const requests=[];
  await page.route('https://generativelanguage.googleapis.com/**',route=>{
    const body=route.request().postDataJSON();requests.push(body);
    if(requests.length===1)return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:{status:'INVALID_ARGUMENT',message:'Request contains an invalid argument.'}})});
    if(requests.length===2)return jsonAI(route,{city:'Must not apply',mission:{title:'Impossible delivery',steps:[{type:'deliver',item:'Missing parcel'}]}});
    return jsonAI(route,originalStory('Clock Tower'));
  });await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.waitForSelector('#dialogueDone');
  assert.equal(requests.length,3);assert(requests[0].generationConfig.responseJsonSchema);assert(!requests[1].generationConfig.responseJsonSchema);assert(!requests[2].generationConfig.responseJsonSchema);assert(JSON.parse(requests[2].contents[0].parts[0].text).repairInstruction);assert.equal(await page.evaluate(()=>S.city),'Clock Tower City');assert.equal(await page.evaluate(()=>S.aiTransport),'json');
});

test('the director sees actual ammunition, equipment costs, power effects and the current objective',async t=>{
  const page=await game(t);const result=await page.evaluate(()=>{
    playing=false;S.player.ammo=7;S.player.clip=2;S.player.cash=333;
    const snapshot=contextSnapshot('chapter'),clinic=snapshot.creations.find(c=>c.id==='harbor_clinic'),stock=clinic.actions.find(a=>a.id==='stock');
    return{ammo:snapshot.player.ammo,clip:snapshot.player.clip,cash:snapshot.player.cash,phase:snapshot.saga.phase,mission:snapshot.currentMission,stock,states:snapshot.capabilities.equipmentStates,parts:snapshot.capabilities.constructionParts};
  });assert.equal(result.ammo,7);assert.equal(result.clip,2);assert.equal(result.cash,333);assert.equal(result.phase,'continue_existing_saga');assert(result.mission.id);assert.equal(result.stock.verb,'deliver');assert.equal(result.stock.duration,3);assert(result.stock.consume.includes('Medicine crate'));assert.equal(result.stock.state,'stocked');assert.equal(result.stock.city.supplies,16);assert(result.states.includes('broken'));assert(result.parts.includes('polygon'));
});

test('a delayed response from an abandoned game cannot replace a new saga or queue its retries',async t=>{
  const page=await game(t,{start:false});let requests=0,release;
  const held=new Promise(resolve=>release=resolve);t.after(()=>release());
  await page.route('https://generativelanguage.googleapis.com/**',async route=>{requests++;if(requests===1){await held;await jsonAI(route,originalStory('Old Unwanted Plot')).catch(()=>{});return}return jsonAI(route,originalStory('New Season'))});
  await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.waitForFunction(()=>busy&&S.generated);
  const oldID=await page.evaluate(()=>S.saga.id);await page.click('#pauseBtn');await page.click('#retireBtn');await page.waitForSelector('#newBtn');await page.click('#newBtn');await page.click('#replaceConfirm');await page.waitForSelector('#dialogueDone');
  release();await page.waitForTimeout(100);
  const result=await page.evaluate(()=>({id:S.saga.id,city:S.city,title:S.mission.title,retry:S.directorRetry.pending,source:S.lastDirector}));
  assert.notEqual(result.id,oldID);assert.equal(result.city,'New Season City');assert.equal(result.title,'New Season Opening');assert(!result.retry);assert.equal(result.source,'ai');assert.equal(requests,2);
});

test('desktop keeps the full HUD and the mobile menu exposes every secondary screen',async t=>{
  const context=await browser.newContext({viewport:{width:1280,height:800},hasTouch:false});t.after(()=>context.close());
  const desktop=await context.newPage();await desktop.goto(base);await desktop.click('#offlineBtn');await desktop.click('#dialogueDone');
  assert(await desktop.locator('#mission').isVisible());assert(!(await desktop.locator('#missionToggle').isVisible()));
  assert(await desktop.locator('#cityBtn').isVisible());assert(await desktop.locator('#mapBtn').isVisible());
  assert.equal(await desktop.locator('#mission').evaluate(el=>el.inert),false);
  assert.equal(await desktop.locator('#touch').isVisible(),false);
  const page=await game(t);
  for(const [id,title] of [['menuCity','A city with a life.'],['menuMap','City map'],['menuThread','The thread'],['menuJournal','The story so far']]){
    await page.click('#pauseBtn');assert.equal(await page.evaluate(()=>paused),true);
    await page.click('#'+id);assert(await page.locator('#panel').isVisible());
    if(id!=='menuThread')assert((await page.locator('#panel').textContent()).includes(title));
    await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>paused),false);
  }
});

test('mobile car driving follows screen direction at all four headings and supports reverse and analog speed',async t=>{
  const page=await game(t);await sandbox(page);
  const result=await page.evaluate(()=>{
    spawnClock=-10000;const drives=[];
    const drive=(angle,strength=1,backwards=false)=>{
      S.vehicles=[];traffic=[];pedestrians=[];police=[];S.player.hp=100;S.player.invincible=100;
      const v=makeVehicle(0,0);S.player.vehicle=v.id;v.a=angle;v.speed=0;const start={x:v.x,y:v.y};Object.assign(S.player,start);
      joy={x:Math.cos(angle)*strength*(backwards?-1:1),y:Math.sin(angle)*strength*(backwards?-1:1)};
      for(let i=0;i<60;i++)update(1/60);
      return{distance:(v.x-start.x)*joy.x/strength+(v.y-start.y)*joy.y/strength,lateral:-(v.x-start.x)*Math.sin(angle)+(v.y-start.y)*Math.cos(angle),speed:v.speed,angle:v.a};
    };
    for(const a of [0,Math.PI/2,Math.PI,-Math.PI/2])drives.push(drive(a));
    const reverse=drive(Math.PI/2,1,true),slow=drive(0,.35),full=drive(0);
    keys={KeyW:true};joy={x:0,y:0};const keyboard=touchDriveInput(vehicle(S.player.vehicle));
    return{drives,reverse,slow,full,keyboard};
  });
  for(const d of result.drives){assert(d.distance>75);assert(Math.abs(d.lateral)<.01);assert(d.speed>150);}
  assert(result.reverse.distance>40);assert(result.reverse.speed<0);assert(Math.abs(result.reverse.angle-Math.PI/2)<.01);
  assert(Math.abs(result.slow.distance/result.full.distance-.35)<.01);
});

test('a real touch drag steers a south-facing car south, cancellation releases it, and BRAKE stops acceleration',async t=>{
  const page=await game(t);await sandbox(page);
  await page.evaluate(()=>{const v=makeVehicle(0,0);v.a=Math.PI/2;S.player.vehicle=v.id;S.player.invincible=100;spawnClock=-10000;playing=true;directClock=-10000;updateUI();});
  const r=await page.locator('#stick').boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
  const cdp=await page.context().newCDPSession(page);t.after(()=>cdp.detach().catch(()=>{}));
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+42,id:1}]});
  await page.waitForFunction(()=>vehicle(S.player.vehicle).speed>50);
  assert((await page.evaluate(()=>S.player.y))>0);assert(await page.locator('#stickHeading').isVisible());
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  assert.deepEqual(await page.evaluate(()=>joy),{x:0,y:0});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:y+42,id:1}]});
  const brake=await page.locator('#touchFire').boundingBox(),bx=brake.x+brake.width/2,by=brake.y+brake.height/2;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:y+42,id:1},{x:bx,y:by,id:2}]});
  await page.waitForFunction(()=>keys.Space);
  const speed=await page.evaluate(()=>Math.abs(vehicle(S.player.vehicle).speed));
  await page.waitForTimeout(350);
  assert((await page.evaluate(()=>Math.abs(vehicle(S.player.vehicle).speed)))<speed*.35);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert.deepEqual(await page.evaluate(()=>joy),{x:0,y:0});assert.equal(await page.evaluate(()=>!!keys.Space),false);
});

test('screen-relative steering turns toward the intended direction while keyboard steering stays relative to the car',async t=>{
  const page=await game(t);await sandbox(page);
  const result=await page.evaluate(()=>{
    const run=(a,stick,keyboard)=>{S.vehicles=[];traffic=[];const v=makeVehicle(0,0);v.a=a;v.speed=60;S.player.vehicle=v.id;Object.assign(S.player,{x:0,y:0});joy=stick;keys=keyboard;spawnClock=-10000;for(let i=0;i<25;i++)update(1/60);return{angle:v.a,x:v.x,y:v.y};};
    return{rightToDown:run(0,{x:0,y:1},{}),downToRight:run(Math.PI/2,{x:1,y:0},{}),keyboard:run(Math.PI/2,{x:0,y:0},{KeyW:true})};
  });assert(result.rightToDown.angle>0);assert(result.downToRight.angle<Math.PI/2);assert(result.rightToDown.y>0);assert(result.downToRight.x>0);assert(Math.abs(result.keyboard.angle-Math.PI/2)<.01);assert(result.keyboard.y>0);
});

test('new linked object conditions are enforced on every branch and at runtime, and survive save validation',async t=>{
  const page=await game(t);await sandbox(page);
  const result=await page.evaluate(()=>{
    const creations=[{id:'aligner',name:'Lens aligner',state:'offline',parts:[],actions:[{id:'calibrate',label:'Align the lens',verb:'operate',state:'working'}]},{id:'comparator',name:'Film comparator',state:'locked',parts:[{shape:'rect',w:90,h:80,fill:'#aa3322',whenState:'locked'},{shape:'circle',r:30,fill:'#33aa55',whenState:'open'}],actions:[{id:'expose',label:'Compare the two negatives',verb:'operate',requiresObjects:[{id:'aligner',state:'working'}],consume:['Twin negatives'],gives:['Verified discrepancy'],requiresState:'locked',state:'open'}]}];
    const steps=[{type:'collect',item:'Twin negatives'},{type:'use',creation:'aligner',action:'calibrate'},{type:'use',creation:'comparator',action:'expose'}];
    validateChapter({creations,mission:{steps}});
    let wrongOrder=false,badBranch=false,unknown=false;
    try{validateChapter({creations,mission:{steps:[steps[0],steps[2]]}})}catch{wrongOrder=true}
    try{validateChapter({creations,mission:{steps:[steps[0],{type:'choice',choices:[{label:'Align first',next:2},{label:'Skip alignment',next:3}]},steps[1],steps[2]]}})}catch{badBranch=true}
    try{validateWorld({creations:[{id:'bad',actions:[{id:'go',requiresObjects:[{id:'missing',state:'open'}]}]}]})}catch{unknown=true}
    applyWorld({creations},S.player);S.inventory=['Twin negatives'];const aligner=creation('aligner'),comparator=creation('comparator');
    const blocked=performCreationAction(comparator,comparator.actions[0],true)===false;
    performCreationAction(aligner,aligner.actions[0],true);const performed=performCreationAction(comparator,comparator.actions[0],true);
    const data=JSON.parse(JSON.stringify(S)),valid=validSave(data);data.creations[1].actions[0].requiresObjects[0].id='missing';const invalid=validSave(data);
    return{wrongOrder,badBranch,unknown,blocked,performed,valid,invalid,state:comparator.state,items:S.inventory,condition:contextSnapshot('chapter').creations.find(c=>c.id==='comparator').actions[0].requiresObjects};
  });assert(result.wrongOrder&&result.badBranch&&result.unknown&&result.blocked&&result.performed&&result.valid);assert(!result.invalid);assert.equal(result.state,'open');assert.deepEqual(result.items,['Verified discrepancy']);assert.equal(result.condition[0].id,'aligner');
});

test('AI-drawn object parts visibly change with their actual state and persist in saves',async t=>{
  const page=await game(t);await sandbox(page);
  const result=await page.evaluate(()=>{
    const parts=[normalizePart({shape:'rect',w:100,h:100,fill:'#ee4422',whenState:'locked'}),normalizePart({shape:'rect',w:100,h:100,fill:'#22cc88',whenState:'open'})];
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,200,200);
    paintParts(parts,80,80,60,60,true,0,'locked');const locked=[...ctx.getImageData(80,80,1,1).data];
    paintParts(parts,80,80,60,60,true,0,'open');const open=[...ctx.getImageData(80,80,1,1).data];ctx.restore();
    applyWorld({creations:[{id:'case',name:'Glass display',parts,state:'open',actions:[]}]},S.player);
    const exported=JSON.parse(JSON.stringify(S));const preserved=exported.creations[0].parts[1].whenState,valid=validSave(exported);exported.creations[0].parts[1].whenState='imaginary';const bad=validSave(exported);
    return{locked,open,preserved,valid,bad};
  });assert.deepEqual(result.locked,[238,68,34,255]);assert.deepEqual(result.open,[34,204,136,255]);assert.equal(result.preserved,'open');assert(result.valid);assert(!result.bad);
});

test('creative direction remembers invented devices and repeated verbs without extra requests or resetting the saga',async t=>{
  const page=await game(t);const result=await page.evaluate(()=>{
    playing=false;S.history=Array.from({length:4},(_,i)=>({title:'Delivery '+i,verbs:['collect','deliver','interact'],inventions:[{id:'retired_'+i,name:'Custom casting mold '+i,purpose:'A craft object for a resident.',controls:['Cast the keepsake']}]}));
    const requests=S.requests,id=S.saga.id,a=contextSnapshot('chapter'),b=contextSnapshot('chapter');
    S.chapter++;const next=contextSnapshot('chapter');
    return{brief:a.creativeBrief,stable:JSON.stringify(a.creativeBrief)===JSON.stringify(b.creativeBrief),next:next.creativeBrief.chapter,chapter:a.creativeBrief.chapter,requests:S.requests-requests,same:S.saga.id===id,guide:directorInstruction('chapter'),maker:MAKER_GUIDE,drawing:makerSchema().properties.drawings.items.properties.parts.items.properties,schema:directorSchema('chapter').properties.creations.items.properties};
  });assert(result.stable&&result.same);assert.equal(result.requests,0);assert.equal(result.next,result.chapter+1);assert(result.brief.repeatedPatterns.some(p=>p.verb==='deliver'&&p.count===4));assert(result.brief.underusedPlayPatterns.every(v=>!['collect','deliver','interact'].includes(v))); assert(result.brief.recentInventions.some(c=>c.id==='retired_0'));assert.match(result.guide,/requiresObjects/);assert.match(result.maker,/whenState/);assert(result.drawing.whenState);assert(!result.schema.parts,'the Story AI never draws');assert(result.schema.actions.items.properties.requiresObjects);
});

test('an AI-authored optical device uses a second machine and changes its real state through the player UI',async t=>{
  const page=await game(t,{start:false});let requests=0,brief;
  await page.route('https://generativelanguage.googleapis.com/**',async route=>{
    requests++;brief=JSON.parse(route.request().postDataJSON().contents[0].parts[0].text).creativeBrief;
    return jsonAI(route,{...originalStory('False Exposure'),creations:[{id:'lens_jig',name:'Optical alignment jig',role:'machine',purpose:'Aligns the film comparator optics.',dx:400,dy:300,state:'offline',parts:[{shape:'rect',w:90,h:70},{shape:'circle',r:20}],actions:[{id:'align',label:'Align the optics',verb:'operate',state:'working'}]},{id:'film_desk',name:'Twin-negative comparator',role:'evidence',purpose:'Makes an altered photograph visible against its original.',dx:650,dy:300,state:'locked',parts:[{shape:'rect',w:95,h:80},{shape:'circle',r:25,fill:'#5ac9ab',whenState:'open'}],actions:[{id:'compare',label:'Expose the alteration',verb:'operate',requiresObjects:[{id:'lens_jig',state:'working'}],requiresState:'locked',state:'open',gives:['Verified photograph']}]}],mission:{title:'False Exposure',contact:'The photographer',brief:'Align the lens, then compare the negatives.',steps:[{type:'use',text:'Use the alignment jig to align the optics.',creation:'lens_jig',action:'align'},{type:'use',text:'Use the comparator to reveal the alteration.',creation:'film_desk',action:'compare'}]}});
  });
  await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.click('#dialogueDone');
  for(const [id,label] of [['lens_jig','Align the optics'],['film_desk','Expose the alteration']]){
    await page.evaluate(id=>{Object.assign(S.player,creation(id).access);S.player.invincible=100;},id);
    await page.click('#touchAct');await page.getByRole('button',{name:label}).click();
  }
  const result=await page.evaluate(()=>({state:creation('film_desk').state,inventory:S.inventory,history:S.history.slice(-1)[0],valid:validSave(S)}));
  assert.equal(requests,1);assert(brief.buildTools.linkedConditions);assert.equal(result.state,'open');assert(result.inventory.includes('Verified photograph'));assert.equal(result.history.inventions.length,2);assert(result.valid);
});

test('mission snapshots include distant interlocked machinery ahead of nearby objects and protect it during cleanup',async t=>{
  const page=await game(t);await sandbox(page);
  const result=await page.evaluate(()=>{
    buildCreations([{id:'remote_rig',name:'Remote calibration rig',dx:600,dy:200,state:'working',actions:[{id:'setup',label:'Setup',verb:'operate'}]},{id:'comparison',name:'Comparator',dx:900,dy:200,actions:[{id:'compare',label:'Compare',verb:'operate',requiresObjects:[{id:'remote_rig',state:'working'}]}]}],S.player);
    const rig=creation('remote_rig');rig.x=9000;rig.y=9000;rig.access={x:9000,y:9040};rig.actions[0].used=true;
    compileMission({steps:[{type:'use',text:'Compare',creation:'comparison',action:'compare'}]},S.player);
    const base=JSON.parse(JSON.stringify(creation('comparison')));
    for(let i=0;i<120;i++)S.creations.push({...base,id:'scenery_'+i,actions:[],x:2000+i*4,y:2000,created:i});
    const snapshot=livingSnapshot();retireCompletedSites();
    return{size:snapshot.creations.length,ids:snapshot.creations.map(c=>c.id),retained:!!creation('remote_rig')};
  });assert(result.size<=40);assert(result.ids.includes('remote_rig'));assert(result.ids.includes('comparison'));assert(result.retained);
});

test('repair preserves a new invention’s item identity and rejects choice buttons on an ordinary use step',async t=>{
  const page=await game(t,{start:false});let repair,requests=0;
  await page.route('https://generativelanguage.googleapis.com/**',async route=>{
    requests++;const payload=JSON.parse(route.request().postDataJSON().contents[0].parts[0].text);if(payload.repairInstruction)repair=payload.repairInstruction;
    const target={id:'seed_bed',name:'Seed propagation bed',role:'business',purpose:'Holds newly planted heirloom seeds.',dx:300,dy:300,state:'empty',parts:[{shape:'rect',w:90,h:70}],actions:[{id:'plant',label:'Plant the heirloom seeds',verb:'deliver',consume:['Heirloom seeds'],state:'stocked'}]};
    const steps=requests===1?[{type:'use',text:'Plant the seeds',creation:'seed_bed',action:'plant'}]:[{type:'collect',text:'Collect heirloom seeds from the grower.',item:'Heirloom seeds',dx:250,dy:0,targetName:'Grower’s seed packet'},{type:'use',text:'Plant the actual seeds in the propagation bed.',creation:'seed_bed',action:'plant'}];
    return jsonAI(route,{...originalStory('Heirloom'),creations:[target],mission:{title:'Heirloom',contact:'The grower',brief:'Plant the seeds.',steps}});
  });await page.fill('#apiKey','test-key');await page.click('#newBtn');await page.click('#dialogueDone');
  assert.equal(requests,2);assert.match(repair,/exact item/);assert.match(repair,/Never relabel a medicine crate/);
  const result=await page.evaluate(()=>{let rejected=false;try{validateChapter({mission:{steps:[{type:'use',creation:'seed_bed',action:'plant',choices:[{label:'Pretend to plant',next:-1}]}]}})}catch(e){rejected=/Only a choice/.test(e.message)}return{rejected,item:creation('seed_bed').actions[0].consume,source:S.mission.steps[0].item};});
  assert(result.rejected);assert.deepEqual(result.item,['Heirloom seeds']);assert.equal(result.source,'Heirloom seeds');
});

test('a new game or import never replaces the saved city without an explicit yes',async t=>{
  const page=await game(t);await page.evaluate(async()=>{S.player.cash=77777;await saveGame()});await page.reload();await page.waitForSelector('#continueBtn');
  for(const button of ['#offlineBtn','#newBtn']){
    await page.fill('#apiKey','test-key');await page.click(button);await page.waitForSelector('#replaceSave:not([hidden])');
    assert.match(await page.textContent('#replaceSave'),/77,777/);assert.equal(await page.evaluate(()=>playing),false);
    await page.click('#replaceCancel');assert.equal(await page.locator('#replaceSave').isVisible(),false);
  }
  const [download]=await Promise.all([page.waitForEvent('download'),(async()=>{await page.click('#offlineBtn');await page.click('#replaceExport')})()]);
  const exported=JSON.parse(readFileSync(await download.path(),'utf8'));assert.equal(exported.player.cash,77777);
  exported.player.cash=5;const file={name:'other.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(exported))};
  await page.setInputFiles('#importFile',file);await page.waitForSelector('#replaceSave:not([hidden])');await page.click('#replaceCancel');
  assert.equal(await page.evaluate(()=>savedGame.player.cash),77777);
  await page.setInputFiles('#importFile',file);await page.click('#replaceConfirm');assert.equal(await page.evaluate(()=>savedGame.player.cash),5);
  await page.click('#offlineBtn');await page.click('#replaceConfirm');await page.waitForSelector('#dialogueDone');assert.equal(await page.evaluate(()=>S.player.cash),1800);
});

test('settings keep the stored key and story mode, and sound can be muted without a key',async t=>{
  const page=await game(t,{start:false});await page.route('https://generativelanguage.googleapis.com/**',route=>route.fulfill({status:503,contentType:'application/json',body:'{}'}));
  await page.fill('#apiKey','test-key');await page.check('#remember');await page.click('#offlineBtn');await page.waitForSelector('#dialogueDone');
  await page.evaluate(()=>settings());assert(await page.isChecked('#setRemember'));await page.check('#setMute');await page.click('#applySettings');
  let r=await page.evaluate(()=>({stored:localStorage.getItem('afterlight-key'),mode:S.directorMode,muted,briefing:S.mission.state.briefing}));
  assert.deepEqual(r,{stored:'test-key',mode:'local',muted:true,briefing:true});
  await page.click('#dialogueDone');assert.equal(await page.evaluate(()=>S.mission.state.briefing),false,'the open briefing still works');
  await page.evaluate(()=>{key='';S.directorMode='ai';settings()});await page.uncheck('#setMute');await page.click('#applySettings');
  assert.deepEqual(await page.evaluate(()=>({muted,mode:S.directorMode})),{muted:false,mode:'ai'});
  await page.evaluate(()=>{S.directorMode='local';S.mission.state.briefing=true;settings()});await page.fill('#setKey','other-key');assert.equal(await page.inputValue('#storyMode'),'ai');await page.click('#applySettings');
  assert.deepEqual(await page.evaluate(()=>({key,mode:S.directorMode})),{key:'other-key',mode:'ai'});
  await page.click('#dialogueDone');assert.equal(await page.evaluate(()=>S.mission.state.briefing),false,'changing the key does not strand a briefing');
  await page.evaluate(()=>settings());await page.uncheck('#setRemember');await page.click('#applySettings');assert.equal(await page.evaluate(()=>localStorage.getItem('afterlight-key')),null);
});

test('no field of an imported save can inject HTML into a menu',async t=>{
  const page=await game(t);const result=await page.evaluate(()=>{
    playing=false;cancelDirector();S.properties.owned={name:'Owned',x:0,y:0,income:100,price:900};S.reputation.Mara=1;S.inventory.push('Tool kit');S.teaser='Soon';
    const base=JSON.stringify(S),paths=[];(function walk(o,path){for(const [k,v] of Object.entries(o))if(v&&typeof v==='object')walk(v,[...path,k]);else paths.push([...path,k])})(S,[]);
    const bad=[],payload='<i data-pwn=1></i>';let accepted=0;
    for(const path of paths){
      const v=JSON.parse(base);let o=v;for(const k of path.slice(0,-1))o=o[k];o[path.at(-1)]=payload;if(!validSave(v))continue;accepted++;S=v;
      for(const [name,open] of Object.entries({journal,threadPanel,cityBoard,pauseMenu,settings,updateUI,inspect:()=>S.creations.forEach(c=>{inspectCreation(c);if(document.querySelector('[data-pwn]'))bad.push('inspect:'+path.join('.'))})})){
        try{open()}catch{continue}if(document.querySelector('[data-pwn]')){bad.push(name+':'+path.join('.'));$('panel').innerHTML='';}
      }
    }S=JSON.parse(base);return{accepted,bad:[...new Set(bad)]};
  });assert(result.accepted>50);assert.deepEqual(result.bad,[]);
});

test('the first AI chapter names and styles the starter district without moving its streets',async t=>{
  const page=await game(t,{start:false});
  await page.route('https://generativelanguage.googleapis.com/**',route=>jsonAI(route,{...originalStory('Kiln'),districts:[{dx:0,dy:0,name:'Kiln Row',palette:'#445566',glyphmap:['PPPP','PPPP','PPPP','PPPP'],names:['Kiln House'],mood:'Warm brick.',buildingTemplates:[{name:'Kiln Hall',color:'#aa5533',roof:'garden',footprint:['X.....']}]},{dx:1,dy:0,name:'Kiln East',glyphmap:['BPSH','GSBP','PBWB','BSPB'],names:['East House']}]}));
  await page.fill('#apiKey','test-key');await page.evaluate(()=>{window.layout=()=>nearbyBlocks(960,960,1).flatMap(b=>b.buildings).map(b=>[b.id,b.kind,b.parts]);const start=startPlayableAIWorld;startPlayableAIWorld=()=>{start();window.before=JSON.stringify(layout())}});
  await page.click('#newBtn');await page.waitForSelector('#dialogueDone');
  const result=await page.evaluate(()=>({home:S.districts['0,0'],east:S.districts['1,0'].name,same:JSON.stringify(layout())===before,hall:nearbyBlocks(960,960,1).flatMap(b=>b.buildings).some(b=>b.color==='#aa5533'&&b.roof==='garden'),valid:validSave(S)}));
  assert.equal(result.home.name,'Kiln Row');assert.equal(result.home.mood,'Warm brick.');assert.notDeepEqual(result.home.glyphmap,['PPPP','PPPP','PPPP','PPPP']);
  assert.equal(result.east,'Kiln East');assert(result.same,'buildings did not move');assert(result.hall);assert(result.valid);
});

test('a nemesis crew left behind is an escape, while a defeated crew is a win',async t=>{
  const page=await game(t);await sandbox(page);const result=await page.evaluate(()=>{
    const hunt=()=>{S.entities=[];S.elapsed=300;S.player.heat=0;S.nemesis={name:'Rook',why:'',taunt:'hi',grudge:4,cool:0,hunting:false};nemesisTick(.01);return S.entities.filter(e=>e.nemesis).length};
    const crew=hunt();S.player.x+=9000;maintainActors();nemesisTick(.01);const left={grudge:S.nemesis.grudge,hunting:S.nemesis.hunting,line:S.thread.at(-1).line};
    hunt();for(const e of S.entities)e.hp=0;maintainActors();nemesisTick(.01);return{crew,left,won:{grudge:S.nemesis.grudge,line:S.thread.at(-1).line}};
  });assert(result.crew>0);assert.equal(result.left.grudge,4);assert.equal(result.left.hunting,false);assert.match(result.left.line,/lost track/);assert.equal(result.won.grudge,5);assert.match(result.won.line,/put down/);
});

test('dead individuals stay dead in every role, while generic enemies can appear again',async t=>{
  const page=await game(t);await sandbox(page);const result=await page.evaluate(()=>{
    const accepts=j=>{try{validateChapter(j);return true}catch{return false}},go={type:'go'};S.people['Vera Moss']={status:'dead'};
    const deliver=accepts({mission:{steps:[{type:'collect',item:'Box'},{type:'deliver',item:'Box',targetName:'Vera Moss'}]}}),contact=accepts({mission:{contact:'Vera Moss',steps:[go]}});
    S.cast=[{name:'Boss Kade'}];for(const name of ['Dock guard','Boss Kade'])makeEntity(200,0,'hostile',name,{persistent:true}).hp=0;
    makeEntity(300,0,'npc','Night clerk',{mission:'m'}).hp=0;cityTick(1/60);maintainActors();
    const spawn=name=>accepts({spawns:[{kind:'hostile',name}],mission:{steps:[go]}});
    return{deliver,contact,guard:spawn('Dock guard'),boss:spawn('Boss Kade'),clerk:spawn('Night clerk')};
  });assert.deepEqual(result,{deliver:false,contact:false,guard:true,boss:false,clerk:false});
});

test('a defeat is recorded where it happened and a taken police cruiser stays',async t=>{
  const page=await game(t);await sandbox(page);const result=await page.evaluate(()=>{
    S.freeRoam=true;S.player.x=9000;const place=districtAt(S.player.x,S.player.y).name,home=districtAt(0,0).name;defeat('knockdown');const down=S.thread.at(-1).line;S.player.x=9000;S.player.y=0;defeat('arrest');const arrest=S.thread.at(-1).line;
    S.vehicles=[];S.player.x=24;S.player.y=24;S.player.heat=4;spawnRoadblock();const [mine,other]=S.vehicles;Object.assign(S.player,{x:mine.x,y:mine.y,invincible:99});
    enterExit();const taken=S.player.vehicle,car=vehicle(taken);S.player.heat=0;update(1/60);const riding=!!vehicle(taken);car.speed=0;S.player.vehicle=null;Object.assign(S.player,safeFootPoint(car.x+60,car.y));update(1/60);
    return{place,home,down,arrest,taken:!!taken,riding,stays:!!vehicle(taken),stolen:car.stolen,blockCleared:!S.vehicles.some(v=>v.roadblock)};
  });assert.notEqual(result.place,result.home);assert(result.down.includes(result.place));assert(result.arrest.includes(result.place));
  assert(result.taken&&result.riding&&result.stays&&result.stolen&&result.blockCleared);
});

// ---- v2.3: the crew of small AIs, the effects engine and the street layer ----
const roleOf = route => { const text = route.request().postDataJSON().systemInstruction.parts[0].text; return ['STORY', 'MAKER', 'CITY'].find(r => text.includes('You are the ' + r + ' AI')) || 'VOICE'; };
const modelOf = route => decodeURIComponent(route.request().url().match(/models\/([^:]+):/)[1]);
const quota = (route, daily) => route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: { message: 'quota', details: [{ violations: [{ quotaId: daily ? 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' : 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] }, { retryDelay: '40s' }] } }) });

test('auto mode moves to the next free model on quota errors and remembers which one is resting', async t => {
  const page = await game(t, { start: false, solo: '' }); const story = [];
  await page.route('https://generativelanguage.googleapis.com/**', route => {
    if (roleOf(route) !== 'STORY') return quota(route, false);
    story.push(modelOf(route)); return story.length === 1 ? quota(route, true) : story.length === 2 ? quota(route, false) : jsonAI(route, originalStory('Relay'));
  });
  await page.fill('#apiKey', 'secret-key'); await page.click('#newBtn'); await page.click('#dialogueDone');
  const r = await page.evaluate(() => ({ city: S.city, retry: S.directorRetry.pending, bench: benchList(), now: Date.now(), raw: localStorage.getItem('afterlight-bench'), chain: CREW.story.models, model }));
  assert.equal(r.model, 'auto'); assert.deepEqual(story, r.chain.slice(0, 3)); assert.equal(r.city, 'Relay City'); assert(!r.retry);
  assert(r.bench[r.chain[0]] - r.now > r.bench[r.chain[1]] - r.now || r.bench[r.chain[0]] > r.now, 'daily quota rests the model');
  assert(r.bench[r.chain[1]] > r.now && r.bench[r.chain[1]] - r.now <= 45000); assert(!r.raw.includes('secret-key'));
});

test('a rejected key stops at once, and exhausted models queue a retry without replacing the story', async t => {
  const page = await game(t, { start: false, solo: '' }); let calls = 0, mode = 'key';
  await page.route('https://generativelanguage.googleapis.com/**', route => { calls++; return mode === 'key' ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }) }) : quota(route, false); });
  await page.fill('#apiKey', 'bad'); await page.click('#newBtn'); await page.waitForFunction(() => S.directorRetry.pending && !busy); assert.equal(calls, 1);
  mode = 'quota'; calls = 0; await page.evaluate(async () => { S.aiCooldown = 0; clearDirectorRetry(); await direct('chapter'); });
  const r = await page.evaluate(() => ({ pending: S.directorRetry.pending, wait: S.directorRetry.nextAt - Date.now(), chapter: S.chapter, n: CREW.story.models.length }));
  assert.equal(calls, r.n); assert(r.pending); assert.equal(r.chapter, 0); assert(r.wait > 10000 && r.wait < 70000, 'waits for the quota window: ' + r.wait);
});

test('the Maker draws a described machine in the background while its mission is already playable', async t => {
  const page = await game(t, { start: false, solo: '' }); let brief, release; const held = new Promise(r => release = r); t.after(() => release());
  const story = { ...originalStory('Clockwork'), creations: [{ id: 'moth_engine', name: 'Moth engine', look: 'A brass drum full of glowing paper moths.', role: 'machine', purpose: 'Powers a street that does not exist.', dx: 300, dy: 200, w: 60, h: 50, state: 'locked', actions: [{ id: 'open', label: 'Open the drum', verb: 'operate', state: 'open', fx: ['cash:50', 'say:Moth:Finally.'] }] }], mission: { title: 'Moths', contact: 'Clockwork Contact', brief: 'Open it.', steps: [{ type: 'use', creation: 'moth_engine', action: 'open', text: 'Open the drum.' }] } };
  await page.route('https://generativelanguage.googleapis.com/**', async route => {
    const role = roleOf(route); if (role === 'STORY') return jsonAI(route, story); if (role !== 'MAKER') return quota(route, false);
    brief = JSON.parse(route.request().postDataJSON().contents[0].parts[0].text); await held;
    return jsonAI(route, { drawings: [{ id: 'moth_engine', height: 30, parts: [{ shape: 'rect', x: 0, y: 0, w: 96, h: 96, fill: '#aa7733' }, { shape: 'circle', x: 0, y: 0, r: 30, fill: '#ffee99', motion: 'pulse' }, { shape: 'polygon', x: 0, y: 0, points: [[0, 0], [10, 0], [5, 9]], fill: '#112233', whenState: 'open' }, { shape: 'script', x: 0, y: 0, fill: '#000000' }] }, { id: 'not_asked', parts: [] }] });
  });
  await page.fill('#apiKey', 'k'); await page.click('#newBtn'); await page.click('#dialogueDone'); await page.waitForFunction(() => crewJobs.maker);
  const sketch = await page.evaluate(() => ({ art: creation('moth_engine').art, parts: creation('moth_engine').parts.length, step: activeStep().type })); assert.equal(sketch.art, 'sketch'); assert(sketch.parts > 2); assert.equal(sketch.step, 'use');
  release(); await page.waitForFunction(() => creation('moth_engine').art === 'ai');
  const r = await page.evaluate(() => ({ c: creation('moth_engine'), valid: validSave(JSON.parse(JSON.stringify(S))) }));
  assert.equal(r.c.parts.length, 3); assert.equal(r.c.height, 30); assert(r.valid); assert.match(brief.draw[0].look, /paper moths/); assert(brief.draw[0].states.includes('open'));
});

test('an unplayable chapter is salvaged by the engine when the Fixer AI also fails', async t => {
  const page = await game(t, { start: false, solo: '' }); let story = 0;
  const broken = { ...originalStory('Wreckage'), mission: { title: 'Wreckage', contact: 'Wreckage Contact', brief: 'Go.', steps: [{ type: 'talk', text: 'Meet them.', targetName: 'Wreckage Contact', dx: 300, dy: 100 }, { type: 'use', text: 'Use the machine nobody built.', creation: 'ghost_machine', action: 'run' }, { type: 'deliver', text: 'Deliver what you never collected.', item: 'Phantom case', dx: 500, dy: 0 }, { type: 'pursue', text: 'Run them down.', targetName: 'The rival' }] } };
  await page.route('https://generativelanguage.googleapis.com/**', route => roleOf(route) === 'STORY' ? (story++, jsonAI(route, broken)) : quota(route, false));
  await page.fill('#apiKey', 'k'); await page.click('#newBtn'); await page.click('#dialogueDone');
  const r = await page.evaluate(() => ({ types: S.mission.steps.map(s => s.type), title: S.mission.title, retry: S.directorRetry.pending, valid: validSave(JSON.parse(JSON.stringify(S))) }));
  assert.equal(story, 2); assert.equal(r.title, 'Wreckage'); assert.equal(r.types[0], 'interact'); assert.equal(r.types[3], 'chase'); assert(!r.types.includes('use')); assert(!r.retry); assert(r.valid);
});

test('one City AI request deals several events; the engine plays them with working hustles', async t => {
  const page = await game(t, { start: false, solo: '' }); let city = 0, brief;
  await page.route('https://generativelanguage.googleapis.com/**', route => {
    const role = roleOf(route); if (role === 'STORY') return jsonAI(route, originalStory('Carnival')); if (role !== 'CITY') return quota(route, false);
    city++; brief = JSON.parse(route.request().postDataJSON().contents[0].parts[0].text);
    return jsonAI(route, { news: 'Pigeons unionise.', events: [{ title: 'Honk Tax', who: 'Mayor', line: 'Every honk is now taxed. In your favour.', fx: ['mood:party:20', 'nonsense:1'], hustle: { text: 'Honk', track: 'horn', count: 2, limit: 40, reward: 300 }, rule: { name: 'Honk pays', on: 'horn', do: ['cash:10'], max: 9 } }, { title: 'Quiet', who: 'Nobody', line: 'Shh.', fx: ['lights:off:20'] }, { title: 'Broken event', who: 'x', line: 'y', fx: ['format:disk'] }] });
  });
  await page.fill('#apiKey', 'k'); await page.click('#newBtn'); await page.click('#dialogueDone'); await page.waitForFunction(() => S.deck.length > 0);
  const r = await page.evaluate(() => {
    playing = false; const deck = S.deck.map(e => e.title), news = S.worldNews; S.mission = null; S.player.cash = 0; eventClock = 0; hustleTick(.1); const h = { ...S.hustle }; S.elapsed += 4; emit('horn'); S.elapsed += 4; emit('horn'); hustleTick(.1);
    return { deck, news, h, cash: S.player.cash, done: S.hustle === null, rules: S.rules.length, left: S.deck.length };
  });
  assert.deepEqual(r.deck, ['Honk Tax', 'Quiet']); assert.equal(r.news, 'Pigeons unionise.'); assert.equal(r.h.count, 2); assert.equal(r.cash, 320); assert(r.done); assert.equal(r.rules, 1); assert.equal(r.left, 1); assert.equal(city, 1); assert(Array.isArray(brief.playerStyle));
});

test('AI effects are clamped, unknown ones are ignored, and scripted harm never kills', async t => {
  const page = await game(t); await sandbox(page);
  const r = await page.evaluate(() => {
    S.player.hp = 20; runFx(['hurt:9999', 'cash:999999', 'heat:99', '__proto__:x', 'flag:__proto__']); const a = { hp: S.player.hp, cash: S.player.cash, heat: S.player.heat };
    for (const fx of ['heal:100', 'ammo:9', 'item:Brass key', 'take:Brass key', 'item:Red wig', 'say:Bo:Hello', 'banner:HI:there', 'spawn:hostile:9:Rats', 'spawn:npc:2:Choir', 'car:hover:Skiff', 'boom:near', 'fire:Tyres:30', 'festival:Kites:30', 'weather:rain', 'time:23', 'city:power:-99', 'rep:Dockers:3', 'flag:met_bo', 'speed:9:20', 'armor:10', 'ghost:10', 'slow:5', 'traffic:0:20', 'mood:follow:10', 'cops:off:10', 'cops:hunt', 'tint:#aa3355:20', 'tint:url(x):5', 'lights:off:20', 'size:2:20', 'grip:10', 'launch', 'count:moths:2', 'score:50', 'grudge:1']) runFx([fx]);
    const valid = validSave(JSON.parse(JSON.stringify(S))); render(1000);
    return { a, valid, inv: S.inventory, rats: S.entities.filter(e => e.name === 'Rats').length, speed: modv('speed', 1), tint: modv('tint', ''), time: S.time, clean: ({}).x === undefined, kinds: FX_KINDS.length };
  });
  assert.deepEqual(r.a, { hp: 5, cash: 4800, heat: 4 }); assert(r.valid); assert(r.inv.includes('Red wig') && !r.inv.includes('Brass key')); assert.equal(r.rats, 5); assert.equal(r.speed, 1.8); assert.equal(r.tint, '#aa3355'); assert.equal(r.time, 23); assert(r.clean);
});

test('invented rules fire on real play, respect their limit and cannot loop forever', async t => {
  const page = await game(t); await sandbox(page);
  const r = await page.evaluate(() => {
    compileMission({ title: 'Bus', contact: 'Bomber', brief: 'b', rules: [{ name: 'Bomb', on: 'crash', do: ['cash:-10'], max: 2 }, { name: 'Loop', on: 'count:x', do: ['count:x:1', 'cash:1'], max: 30 }, { on: 'nonsense', do: ['cash:1'] }], steps: [{ type: 'custom', text: 'Horn', track: 'horn', count: 2 }, { type: 'go', text: 'End', dx: 400, dy: 0 }] }, S.player);
    S.mission.state.briefing = false; const start = S.player.cash; missionTick(.1);
    for (let i = 0; i < 5; i++) { emit('crash'); S.elapsed += 4; } const afterCrash = S.player.cash; emit('count', 'x'); const afterLoop = S.player.cash;
    emit('horn'); emit('horn'); const track = S.mission.state.progress; missionTick(.1);
    return { rules: S.mission.rules.length, crash: start - afterCrash, loop: afterLoop - afterCrash, track, index: S.mission.index, valid: validSave(JSON.parse(JSON.stringify(S))) };
  });
  assert.equal(r.rules, 2); assert.equal(r.crash, 20); assert.equal(r.loop, 1); assert.equal(r.track, 2); assert.equal(r.index, 1); assert(r.valid);
});

test('chase and tail use a car that really drives, and both have a win and a loss', async t => {
  const page = await game(t); await sandbox(page);
  const r = await page.evaluate(() => {
    const begin = type => { S.mission = null; S.vehicles = []; S.freeRoam = true; S.directorMode = 'local'; compileMission({ title: type, contact: 'c', brief: 'b', steps: [{ type, text: 'x', targetName: 'Rival', duration: 20 }, { type: 'go', text: 'End', dx: 900, dy: 0 }] }, S.player); S.mission.state.briefing = false; return vehicle(S.mission.state.vehicle); };
    const roll = v => { let far = 0; const at = { x: v.x, y: v.y }; for (let i = 0; i < 60 * 12; i++) { S.elapsed += 1 / 60; runnerTick(1 / 60); far = Math.max(far, dist(v, at)); if (hullBlocked(v)) return -1; } return far; };
    const out = {}; let v = begin('chase'); out.moved = roll(v); for (let i = 0; i < 80 && S.mission?.index === 0; i++) { S.player.x = v.x + 60; S.player.y = v.y; missionTick(.1); } out.chase = S.mission?.index;
    v = begin('chase'); v.hp = 0; destroyVehicle(v); if (S.mission?.index === 0) missionTick(.1); out.wreck = S.mission?.index;
    v = begin('tail'); out.tailMoved = roll(v); for (let i = 0; i < 230 && S.mission?.index === 0; i++) { S.player.x = v.x + 300; S.player.y = v.y; missionTick(.1); } out.tail = S.mission?.index;
    v = begin('tail'); for (let i = 0; i < 60 && S.mission; i++) { S.player.x = v.x + 40; S.player.y = v.y; missionTick(.1); } out.spotted = S.mission === null;
    return out;
  });
  assert(r.moved > 400, 'getaway moved ' + r.moved); assert(r.tailMoved > 300, 'tail moved ' + r.tailMoved); assert.equal(r.chase, 1); assert.equal(r.wreck, 1); assert.equal(r.tail, 1); assert(r.spotted);
});

test('street combos multiply, bank cash and raise the rank', async t => {
  const page = await game(t); await sandbox(page);
  const r = await page.evaluate(() => { S.player.cash = 0; for (let i = 0; i < 4; i++) award(60, 'X'); const chain = S.street.chain, pot = S.street.pot; S.elapsed += 6; bankCombo(); return { chain, pot, score: S.street.score, cash: S.player.cash, rank: rankIndex(), left: S.street.pot }; });
  assert.equal(r.chain, 4); assert.equal(r.pot, 240); assert.equal(r.score, 960); assert.equal(r.rank, 1); assert.equal(r.cash, 160 + 400); assert.equal(r.left, 0);
});

test('two stars bring a driving patrol cruiser that is cleaned up when the player escapes', async t => {
  const page = await game(t); await sandbox(page);
  const r = await page.evaluate(() => {
    S.player.heat = 3; S.player.invincible = 999; let made = false; for (let i = 0; i < 4000 && !made; i++) { cruiserTick(false); made = S.vehicles.some(v => v.cop); }
    const c = S.vehicles.find(v => v.cop), d = c && dist(c, S.player); for (let i = 0; i < 60 * 15; i++) { S.elapsed += 1 / 60; runnerTick(1 / 60); } const near = c && dist(c, S.player), stuck = c && hullBlocked(c);
    S.player.heat = 0; pursuit(.1); return { made, d, near, stuck, left: S.vehicles.filter(v => v.cop).length };
  });
  assert(r.made); assert(!r.stuck); assert(r.near < r.d, r.d + ' -> ' + r.near); assert.equal(r.left, 0);
});

test('strangers talk, and the Voices AI replaces the line only with safe effects', async t => {
  const page = await game(t, { start: false, solo: '' });
  await page.route('https://generativelanguage.googleapis.com/**', route => { const role = roleOf(route); return role === 'STORY' ? jsonAI(route, originalStory('Gossip')) : role === 'VOICE' ? jsonAI(route, { dialogue: 'I sell teeth. Only the good ones.', fx: ['cash:5000', 'item:A good tooth'] }) : jsonAI(route, { events: [], drawings: [] }); });
  await page.fill('#apiKey', 'k'); await page.click('#newBtn'); await page.click('#dialogueDone');
  await page.evaluate(() => { S.entities = []; S.vehicles = []; pedestrians = [{ id: 'p1', x: S.player.x + 30, y: S.player.y, hp: 40, a: 0, face: 0, axis: 'x', origin: { x: 0, y: 0 }, color: '#aaaaaa', panic: 0 }]; talkToPasserby(); });
  await page.waitForFunction(() => /good ones/.test(document.querySelector('#conversationText')?.textContent || ''));
  const r = await page.evaluate(() => ({ cash: S.player.cash, inv: S.inventory })); assert(r.inv.includes('A good tooth')); assert(r.cash < 5000);
});

test('older saves gain the new city systems and tampered ones are cleaned', async t => {
  const page = await game(t); await sandbox(page);
  const r = await page.evaluate(() => {
    const old = JSON.parse(JSON.stringify(S)); for (const k of ['mods', 'style', 'street', 'rules', 'hustle', 'deck', 'recentEvents', 'cityAskedAt']) delete old[k];
    const upgraded = validSave(old) && !!ensureLivingState(old).street && Array.isArray(old.deck);
    const bad = JSON.parse(JSON.stringify(S)); bad.mods = { tint: { v: 'url(javascript:1)', until: bad.elapsed + 50 }, evil: { v: 1, until: 9 } }; bad.street = { score: 'NaN' }; bad.rules = [{ on: 'x', do: ['y'] }]; bad.deck = ['<img src=x onerror=alert(1)>', { title: 'ok' }]; bad.hustle = { track: 'nope' };
    const ok = validSave(bad); ensureLivingState(bad); return { upgraded, ok, mods: Object.keys(bad.mods), score: bad.street.score, rules: bad.rules.length, deck: bad.deck.length, hustle: bad.hustle };
  });
  assert(r.upgraded); assert(r.ok); assert.deepEqual(r.mods, []); assert.equal(r.score, 0); assert.equal(r.rules, 0); assert.equal(r.deck, 0); assert.equal(r.hustle, null);
});

test('buildings stand up: walls lean away from the camera and people behind them stay in the world', async t => {
  const page = await game(t, { width: 1100, height: 750 }); await sandbox(page);
  const r = await page.evaluate(() => {
    const all = [getBlock(0, 0), getBlock(1, 0), getBlock(0, 1)].flatMap(b => b.buildings), v = all[0], k = buildingRise(v); cam.x = v.x + v.w + 200; cam.y = v.y + v.h / 2; cam.z = 1; S.time = 13; render(1000);
    const times = []; for (let i = 0; i < 40; i++) { const a = performance.now(); render(1000 + i * 16); times.push(performance.now() - a); } times.sort((a, b) => a - b);
    return { k, median: times[20], local: LOCAL_EVENTS.every(e => normalizeEvent(e)) };
  });
  assert(r.k > .05 && r.k < .5); assert(r.local); assert(r.median < 16, 'median frame ' + r.median);
});
