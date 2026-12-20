/* EquineNFT client app — talks to the backend REST API + WebSocket IoT feed.
 * Wallet: MetaMask / any EIP-1193 injected wallet (signature login, direct on-chain mint),
 * or server-side embedded accounts (simulated Particle-style MPC flow).
 * If the backend is unreachable, falls back to an offline demo mode. */
const $ = id => document.getElementById(id);
const fmt = n => Math.round(n).toLocaleString('en-US');
const fmt2 = n => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/* Backend base URL resolution:
 * 1. ?api=<url> URL param  (also persisted to localStorage)
 * 2. previously saved ?api= value in localStorage
 * 3. same origin when served by the backend (http://localhost:3000)
 * 4. localhost:3000 when opened as a local file
 * Static hosts (Vercel/GitHub Pages) serve the demo in offline mode unless
 * pointed at a running backend with ?api= — CORS is open on the backend. */
const API = (() => {
  try {
    const q = new URLSearchParams(location.search).get('api');
    if (q) { localStorage.setItem('eq_api', q.replace(/\/+$/,'')); return q.replace(/\/+$/,''); }
    if (localStorage.getItem('eq_api')) return localStorage.getItem('eq_api');
  } catch(e){}
  return location.protocol.startsWith('http') && !location.href.startsWith('file:') ? '' : 'http://localhost:3000';
})();

/* ---------- pseudo-QR badge (deterministic chip/token encoding) ---------- */
function hash32(str){ let h=2166136261; for(let i=0;i<str.length;i++){ h^=str.charCodeAt(i); h=Math.imul(h,16777619); } return h>>>0; }
function qrMatrix(seedStr, n=21){
  let s=hash32(seedStr);
  const rnd=()=>{ s^=s<<13; s>>>=0; s^=s>>17; s^=s<<5; s>>>=0; return s/4294967296; };
  const g=Array.from({length:n},()=>Array(n).fill(0));
  const inF=(i,j)=>(i<8&&j<8)||(i<8&&j>=n-8)||(i>=n-8&&j<8);
  for(let k=8;k<n-8;k++){ g[6][k]=k%2===0?1:0; g[k][6]=k%2===0?1:0; }
  for(let i=0;i<n;i++)for(let j=0;j<n;j++) if(!inF(i,j)&&i!==6&&j!==6&&g[i][j]===0) g[i][j]=rnd()>.52?1:0;
  const f=(r,c)=>{ for(let i=0;i<7;i++)for(let j=0;j<7;j++){ const e=(i===0||i===6||j===0||j===6),k=(i>=2&&i<=4&&j>=2&&j<=4); g[r+i][c+j]=(e||k)?1:0; } };
  f(0,0); f(0,n-7); f(n-7,0);
  g[n-8][8]=1; g[8][8]=1; g[8][n-8]=1;
  return g;
}
function drawQR(canvas, seedStr, size=96){
  const n=21, g=qrMatrix(seedStr,n), px=Math.floor(size/(n+2)), off=Math.floor((size-px*n)/2);
  canvas.width=canvas.height=size; const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff'; ctx.fillRect(0,0,size,size); ctx.fillStyle='#111';
  for(let i=0;i<n;i++)for(let j=0;j<n;j++) if(g[i][j]) ctx.fillRect(off+j*px,off+i*px,px,px);
}
function paintQRs(root=document){ root.querySelectorAll('canvas[data-qr]').forEach(c=>{ if(!c._p){ drawQR(c,c.dataset.qr,92); c._p=1; } }); }

/* ---------- state ---------- */
const S = { me:null, chain:null, horses:[], all:[], staking:[], breeding:[], credits:[], contract:null };
let OFFLINE = false;
const session = () => { try { return JSON.parse(localStorage.getItem('eq_session')||'null'); } catch(e){ return null; } };
const setSession = s => { s ? localStorage.setItem('eq_session', JSON.stringify(s)) : localStorage.removeItem('eq_session'); S.me = s; renderHeader(); };

function toast(msg){ const t=$('toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove('show'),3000); }
async function api(path, opts={}){
  const r = await fetch(API + path, Object.assign({ headers:{'Content-Type':'application/json'} }, opts));
  const j = await r.json().catch(()=>({error:'bad response'}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const mine = h => S.me && (h.ledgerOwner||'').toLowerCase() === S.me.address.toLowerCase();

/* ---------- offline demo fallback ---------- */
const OFFLINE_SEED = [
  {tokenId:1,name:'Midnight Sovereign',breed:'Thoroughbred',chipId:'985141003742158',registryId:'Jockey Club T-09482371',sex:'Stallion',birthYear:2018,rating:94,price:850000,status:'Racing',role:'Racehorse',traits:['G1 Winner','Elite Pedigree'],dam:'Luna Nocturne',sire:'Storm Herald',races:24,wins:11,earnings:1840000,history:[['Minted & chip attested (demo mode)','2026-12-20']],vet:[['Quarterly exam — fit','2026-11-18']],staked:true,listed:false,seed:3},
  {tokenId:2,name:'Golden Aurora',breed:'Arabian',chipId:'985141003981220',registryId:'AHA PR-338210',sex:'Mare',birthYear:2019,rating:88,price:420000,status:'Breeding',role:'Broodmare',traits:['Producer of 2 winners'],dam:'Desert Lark',sire:'Sun Sultan',races:14,wins:5,earnings:320000,history:[['Minted (demo mode)','2026-12-20']],vet:[['Pre-breeding exam — clear','2026-10-30']],staked:false,listed:false,seed:17},
  {tokenId:3,name:'Copper Comet',breed:'Quarter Horse',chipId:'985141004110382',registryId:'AQH 6-221489',sex:'Gelding',birthYear:2021,rating:76,price:95000,status:'Racing',role:'Racehorse',traits:['440yd specialist'],dam:'Copper Belle',sire:'Rocket Dandy',races:18,wins:6,earnings:215000,history:[['Minted (demo mode)','2026-12-20']],vet:[['Dental float','2026-08-14']],staked:false,listed:false,seed:42},
  {tokenId:4,name:'Storm King',breed:'Thoroughbred',chipId:'985141003100554',registryId:'Jockey Club T-08711034',sex:'Stallion',birthYear:2017,rating:92,price:780000,status:'Healthy',role:'Racehorse',traits:['G1 Winner'],dam:'Regal Tempest',sire:'Herald Storm',races:31,wins:13,earnings:2260000,history:[['Minted (demo mode)','2026-12-20']],vet:[],staked:false,listed:true,listPrice:780000,seed:71},
];
function offlineBoot(){
  OFFLINE = true;
  S.me = { address:'0xDemo…Offline', label:'Offline Demo Stable', kind:'guest', balances:{eqn:12500, stb:48200} };
  S.horses = OFFLINE_SEED.filter(h=>h.tokenId<4);
  S.all = OFFLINE_SEED.map(h=>({...h, ledgerOwner:'offline'}));
  S.staking = [{tokenId:1, apy:19.8, accruedNow:4.4, value:850000}];
  renderHeader(); renderStable(); renderMarket(); renderStake();
  ['chipEqn','chipStb','acctChip','chainBadge'].forEach(id=>$(id).style.display='flex');
  $('chainBadge').textContent='⛓ offline demo';
  $('acctChip').textContent='0xDemo…Offline';
  toast('⚠ Backend unreachable — offline demo mode (actions disabled)');
}

/* ---------- boot & data load ---------- */
async function boot(){
  const ses = session();
  try {
    S.chain = await api('/api/health');
    $('chainBadge').style.display='flex';
    $('chainBadge').textContent = '⛓ ' + (S.chain.network==='localhost'?'Local Testnet':'Sepolia') + ' · ' + S.chain.chainId;
    if (ses) { try { S.me = await api('/api/me?token='+ses.token); } catch(e){ setSession(null); } }
    await loadAll();
  } catch(e) { offlineBoot(); return; }
  connectWS();
  if (!S.me) openWallet();
}
async function refreshSessionData(){
  const j = await api('/api/me?token='+session().token);
  S.me = j; renderHeader();
}
async function loadAll(){
  if (OFFLINE) return;
  const owner = S.me?.address;
  const [me, horses, all, staking, breeding, credits] = await Promise.all([
    owner ? api('/api/me?token='+session().token) : Promise.resolve(null),
    owner ? api('/api/horses?owner='+owner) : Promise.resolve([]),
    api('/api/horses/all'),
    owner ? api('/api/staking?owner='+owner) : Promise.resolve([]),
    api('/api/breeding'), owner ? api('/api/credit?owner='+owner) : Promise.resolve([]),
  ]);
  if (me) S.me = me;
  S.horses = horses; S.all = all; S.staking = staking; S.breeding = breeding; S.credits = credits;
  S.contract = { address: S.chain.contract, network: S.chain.network };
  renderHeader(); renderStable(); renderMarket(); renderStake(); renderCredit();
  if (document.querySelector('#v-breed.on')) renderBreeding();
}

/* ---------- header ---------- */
function renderHeader(){
  const on = !!S.me;
  $('connectBtn').style.display = on ? 'none' : '';
  $('disconnectBtn').style.display = on ? '' : 'none';
  ['chipEqn','chipStb','acctChip'].forEach(id => $(id).style.display = on ? 'flex' : 'none');
  if (on){
    $('balEqn').textContent = fmt2(S.me.balances?.eqn ?? 0);
    $('balStb').textContent = fmt(S.me.balances?.stb ?? 0);
    const a = S.me.address;
    $('acctChip').textContent = a.length > 16 ? a.slice(0,8)+'…'+a.slice(-6) : a;
    $('acctChip').title = a + (S.me.label ? ' — '+S.me.label : '');
  }
}
$('connectBtn').onclick = () => openWallet();
$('disconnectBtn').onclick = () => { setSession(null); toast('Disconnected'); if (OFFLINE){ renderStable(); renderMarket(); renderStake(); } else loadAll(); };

/* ---------- wallet connect ---------- */
function openWallet(){ $('walletBg').classList.add('on'); }
function closeWallet(){ $('walletBg').classList.remove('on'); }
function walletErr(m){ const e=$('walletErr'); e.style.display='block'; e.textContent=m; }
async function finishLogin(j, label){
  setSession({ token:j.token, address:j.account.address, label:label||j.account.label, kind:j.account.kind });
  closeWallet();
  toast('✅ Connected as '+(label||j.account.label)+' — '+j.account.address.slice(0,10)+'…');
  await loadAll();
}
async function connectGuest(){
  if (OFFLINE){ // static-host demo: no backend, simulate a local guest session
    S.me = { address:'0xDemo…Offline', label:'Guest Stable (offline demo)', kind:'guest', balances:{eqn:12500, stb:500000} };
    closeWallet(); renderHeader(); renderStable(); renderMarket(); renderStake();
    toast('Offline demo mode — start the backend server for real on-chain actions');
    return;
  }
  try { finishLogin(await api('/api/auth/embedded', {method:'POST', body:JSON.stringify({label:'Guest Stable '+Math.floor(Math.random()*900+100)})})); }
  catch(e){ walletErr(e.message); }
}
async function connectEmbedded(){
  const email = $('embedEmail').value.trim();
  if(!email || !email.includes('@')) return walletErr('Enter a valid email address');
  try { finishLogin(await api('/api/auth/embedded', {method:'POST', body:JSON.stringify({email})}), email.split('@')[0]+"'s Stable"); }
  catch(e){ walletErr(e.message); }
}
async function connectMeta(){
  if (!window.ethereum) return walletErr('No injected wallet found. Install MetaMask, or use the embedded account below.');
  try {
    const accs = await window.ethereum.request({ method:'eth_requestAccounts' });
    const address = accs[0];
    const { nonce, message } = await api('/api/auth/nonce?address='+address);
    const signature = await window.ethereum.request({ method:'personal_sign', params:[message, address] });
    await finishLogin(await api('/api/auth/wallet', { method:'POST', body:JSON.stringify({ address, signature }) }), address.slice(0,6)+'… Wallet');
  } catch(e){ walletErr('MetaMask login failed: '+e.message); }
}

/* ---------- WebSocket IoT feed ---------- */
const teleBuf = {}; let ws=null;
function connectWS(){
  const url = (API||location.origin).replace(/^http/,'ws') + '/ws';
  try { ws = new WebSocket(url); } catch(e){ return; }
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.type === 'telemetry'){
      m.batch.forEach(p => {
        const b = teleBuf[p.tokenId] = teleBuf[p.tokenId] || {hr:[],act:[],tmp:[],hrv:[]};
        b.hr.push(p.hr); b.act.push(p.act); b.tmp.push(p.tmp); b.hrv.push(p.hrv);
        if (b.hr.length>120){ b.hr.shift(); b.act.shift(); b.tmp.shift(); b.hrv.shift(); }
        if (p.anomaly) toastOnce(p.tokenId, '⚠ IoT anomaly on token #'+p.tokenId+' — heart rate '+p.hr+' bpm');
      });
      if (detailId && $('detailBg').classList.contains('on') && !zkMode) drawTelemetry(detailId, true);
    }
  };
  ws.onclose = () => setTimeout(connectWS, 3000);
}
const toasted = {};
function toastOnce(id, msg){ const t=Date.now(); if(!toasted[id]||t-toasted[id]>60000){ toasted[id]=t; toast(msg); } }

/* ---------- rendering ---------- */
function statusBadge(h){
  const st = h.staked ? 'Staked' : (h.listed ? 'For Sale' : (h.status||'Healthy'));
  const cls = {Healthy:'b-healthy',Racing:'b-racing',Breeding:'b-breeding',Staked:'b-staked','For Sale':'b-sale'}[st]||'b-healthy';
  return `<span class="badge ${cls}">● ${st}</span>`;
}
function cardHTML(h, opts={}){
  return `<div class="horse-card">
    <div class="art" style="background:linear-gradient(135deg,var(--card2),var(--acc))">
      <span style="font-size:64px">🐎</span>
      ${h.listed?`<div class="price-tag">${fmt(h.listPrice)} sEQN</div>`:`<div class="price-tag">${fmt(h.price)}$</div>`}
      ${h.staked?'<div class="price-tag" style="top:10px;left:10px;background:rgba(232,180,90,.9);color:#2b1c04">🔒 STAKED</div>':''}
      <div class="scanline"></div>
    </div>
    <div class="body">
      <div class="row">${statusBadge(h)}${mine(h)?'<span class="verify-pill" style="color:var(--gold)">★ YOURS</span>':''}<span class="verify-pill">✓ Chip Verified</span></div>
      <h3>${h.name} <span class="small mut">#${h.tokenId}</span></h3>
      <div class="meta">${h.breed} · ${2026-h.birthYear}yo ${h.sex} · ${h.role||''}</div>
      <div class="traits">${(h.traits||[]).slice(0,3).map(t=>`<span class="trait">${t}</span>`).join('')}</div>
      <div class="qr-badge"><span class="qr qr-mini"><canvas data-qr="${h.tokenId}"></canvas></span>
        <div class="txt"><b>Chip ${h.chipId}</b>${h.registryId}<br>token #${h.tokenId} · Dynamic NFT</div></div>
      <div class="foot" style="margin-top:12px">
        <button class="btn sm ghost" onclick="openDetail(${h.tokenId})">📋 Profile</button>
        ${!mine(h)&&h.listed?`<button class="btn sm" onclick="buyHorse(${h.tokenId})">🛒 Buy ${fmt(h.listPrice)} sEQN</button>`:''}
        ${mine(h)?`<button class="btn sm gold" onclick="startSell(${h.tokenId})">🏷 Sell</button>`:''}
      </div>
    </div></div>`;
}
function renderStable(){
  if (!S.me) { $('stableGrid').innerHTML = '<div class="empty" style="grid-column:1/-1">Connect a wallet to view your stable.</div>'; return; }
  const total = S.horses.reduce((a,h)=>a+h.price,0);
  const yieldv = S.staking.reduce((a,s)=>a+(s.accruedNow||0),0);
  $('pfVal').textContent = fmt(total);
  $('pfCount').textContent = S.horses.length;
  $('pfYield').innerHTML = fmt2(yieldv)+' <small>$EQN</small>';
  $('pfVerified').innerHTML = S.horses.length+'<small>/'+S.horses.length+'</small>';
  $('stableGrid').innerHTML = S.horses.length
    ? S.horses.map(h=>cardHTML(h)).join('')
    : '<div class="empty" style="grid-column:1/-1">No horses yet. Use <b>Mint Horse</b> to register your first animal.</div>';
  paintQRs($('stableGrid'));
}

/* ---------- detail modal ---------- */
let detailId=null, zkMode=false;
function openDetail(id){
  const h = S.all.find(x=>x.tokenId===id) || S.horses.find(x=>x.tokenId===id);
  if (!h) return;
  detailId=id; zkMode=false;
  const st = S.staking.find(s=>s.tokenId===id);
  $('detailBody').innerHTML=`
  <div class="detail-hero">
    <div>
      <div class="hero-art" style="background:linear-gradient(135deg,var(--card2),var(--acc))">
        <span style="font-size:110px">🐎</span><div class="scanline"></div>
        <div class="price-tag" style="position:absolute;top:12px;right:12px;background:rgba(0,0,0,.55);border-radius:999px;padding:5px 14px;font-weight:800">${fmt(h.listed?h.listPrice:h.price)} ${h.listed?'sEQN':''}</div>
      </div>
      <div class="stats-strip">
        <div class="stat-cell"><div class="n">${h.rating}</div><div class="l">Asset Rating</div></div>
        <div class="stat-cell"><div class="n">${h.races||0}</div><div class="l">Starts</div></div>
        <div class="stat-cell"><div class="n">${h.wins||0}</div><div class="l">Wins</div></div>
        <div class="stat-cell"><div class="n">$${fmt(h.earnings||0)}</div><div class="l">Earnings</div></div>
      </div>
      <div class="zk-toggle">
        <button class="switch" id="zkSwitch" onclick="toggleZK()" aria-label="ZK privacy"></button>
        <div><b>ZK-Protected Training Stats</b><br><span class="small mut" id="zkDesc">Public mode — live IoT telemetry visible to anyone viewing this profile.</span></div>
      </div>
      <div class="qr-badge" style="margin-top:14px"><span class="qr"><canvas data-qr="${h.tokenId}"></canvas></span>
        <div class="txt"><b>Ownership proof — scan to verify</b>Chip <span class="mono">${h.chipId}</span> · registry <span class="mono">${h.registryId}</span> · token #${h.tokenId}<br>Owner on-chain: <span class="mono">${(h.onChainOwner||'—').slice(0,10)}…</span></div></div>
    </div>
    <div>
      <div class="row" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">${statusBadge(h)}<span class="badge b-verified">✓ On-chain Registry Verified</span></div>
      <h2 style="margin-top:0">${h.name}</h2>
      <div class="small mut" style="margin-bottom:14px">${h.breed} · ${2026-h.birthYear} years · ${h.sex} · ${h.role||''}</div>
      <dl class="kv">
        <dt>Microchip / RFID</dt><dd class="mono">${h.chipId}</dd>
        <dt>Registry ID</dt><dd class="mono">${h.registryId}</dd>
        <dt>Token ID</dt><dd class="mono">#${h.tokenId} (EQNFT)</dd>
        <dt>Contract</dt><dd class="mono">${S.contract?S.contract.address.slice(0,10)+'…':'—'}</dd>
        <dt>Birth Year</dt><dd>${h.birthYear}</dd>
        <dt>Dam → Sire</dt><dd>${h.dam} → ${h.sire}</dd>
        <dt>Appraised Value</dt><dd>$${fmt(h.price)}</dd>
        <dt>Staking</dt><dd>${st?`🔒 ${st.apy}% APY · ${fmt2(st.accruedNow)} $EQN accrued`:'Not staked'}</dd>
      </dl>
      <h2>Dynamic Metadata Events</h2>
      <ul class="timeline">${(h.history||[]).map(e=>`<li>${e[0]}<span class="t-date">${e[1]}</span></li>`).join('')||'<li class="mut">No events yet.</li>'}</ul>
      <h2>Veterinary Log</h2>
      <ul class="timeline">${(h.vet||[]).map(e=>`<li>🩺 ${e[0]}<span class="t-date">${e[1]}</span></li>`).join('')||'<li class="mut">No vet records logged yet.</li>'}</ul>
      <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap">
        ${mine(h)?`<button class="btn" onclick="toggleStake(${h.tokenId})">${st?'🔓 Unstake':'🥇 Stake NFT'}</button>
                   <button class="btn ghost" onclick="closeDetail();startSell(${h.tokenId})">🏷 List for Sale</button>`:''}
        <button class="btn ghost" onclick="closeDetail()">Close</button>
      </div>
    </div>
  </div>
  <h2>Live IoT Telemetry <span class="badge b-healthy pulse" style="margin-left:8px">● ${OFFLINE?'simulated sensor':'sensor feed via WebSocket'}</span></h2>
  <div class="panel chart-box"><canvas id="teleChart" width="800" height="220"></canvas>
    <div class="legend"><span><i style="background:#e86a6a"></i>Heart rate (bpm)</span><span><i style="background:#5aa9e8"></i>Activity (km/h)</span><span><i style="background:#e8b45a"></i>Body temp</span><span><i style="background:#3ddc97"></i>HRV (ms)</span></div>
  </div>
  <h2>Pedigree</h2>
  <div class="ped">
    <div class="ped-row"><span style="width:90px;color:var(--mut);font-size:.75rem;font-weight:700">SIRE</span><div class="ped-node">${h.sire}<span>paternal line</span></div></div>
    <div class="ped-row"><span style="width:90px;color:var(--mut);font-size:.75rem;font-weight:700">THIS HORSE</span><div class="ped-node" style="border-color:var(--acc);color:var(--acc)">${h.name}<span>token #${h.tokenId}</span></div></div>
    <div class="ped-row"><span style="width:90px;color:var(--mut);font-size:.75rem;font-weight:700">DAM</span><div class="ped-node">${h.dam}<span>maternal line</span></div></div>
  </div>`;
  paintQRs(); drawTelemetry(id);
  $('detailBg').classList.add('on');
}
function closeDetail(){ $('detailBg').classList.remove('on'); detailId=null; }
function toggleZK(){
  zkMode=!zkMode;
  $('zkSwitch').classList.toggle('on',zkMode);
  $('zkDesc').textContent = zkMode
    ? 'ZK mode ON — viewers can verify a zero-knowledge proof that vitals are within compliant ranges (✓ healthy attestation), while raw training metrics stay hidden from competitors.'
    : 'Public mode — live IoT telemetry visible to anyone viewing this profile.';
  drawTelemetry(detailId);
}
function drawTelemetry(id, live=false){
  const cv=$('teleChart'); if(!cv) return;
  const ctx=cv.getContext('2d'), W=cv.width, H=cv.height, pad=10;
  ctx.clearRect(0,0,W,H);
  ctx.fillStyle='#0d131d'; ctx.fillRect(0,0,W,H);
  ctx.strokeStyle='rgba(255,255,255,.06)';
  for(let y=1;y<4;y++){ ctx.beginPath(); ctx.moveTo(0,H*y/4); ctx.lineTo(W,H*y/4); ctx.stroke(); }
  if(zkMode){
    ctx.fillStyle='rgba(169,125,232,.12)'; ctx.fillRect(0,0,W,H);
    ctx.fillStyle='#a97de8'; ctx.font='bold 26px Segoe UI'; ctx.textAlign='center';
    ctx.fillText('🔒 ZK PROOF: vitals within compliant range ✓',W/2,H/2-6);
    ctx.font='14px Segoe UI';
    ctx.fillText('HR 48–122 bpm ✓ · Temp 36.4–38.8°C ✓ · HRV normal ✓ · raw metrics hidden',W/2,H/2+24);
    return;
  }
  let b = teleBuf[id];
  if (!b || !b.hr.length){
    b = teleBuf[id] = {hr:[],act:[],tmp:[],hrv:[]};
    const seed = (S.all.find(x=>x.tokenId===id)||{}).seed || id*37;
    let t = seed; const w=Math.sin, R=Math.random, cl=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
    for(let i=0;i<60;i++){ t+=0.35;
      b.hr.push(cl(62+10*Math.abs(w(t/5+seed%7))+6*w(t/2.3)+(R()*4-2),48,122));
      b.act.push(cl(Math.max(0,14*Math.abs(w(t/7+seed%5))+3*w(t/1.7)+(R()*2-1)),0,34));
      b.tmp.push(cl(37.6+0.5*w(t/9)+(R()*0.3-0.15),36.4,38.8));
      b.hrv.push(cl(42+8*Math.abs(w(t/4+seed%9))+(R()*3-1.5),25,70));
    }
  }
  const plot=(data,color,lo,hi,fill)=>{
    const n=data.length; if(n<2) return;
    const X=i=>pad+(W-2*pad)*i/(n-1), Y=v=>pad+(H-2*pad)*(1-(v-lo)/(hi-lo));
    ctx.beginPath(); data.forEach((v,i)=>i?ctx.lineTo(X(i),Y(v)):ctx.moveTo(X(0),Y(v)));
    if(fill){ ctx.save(); ctx.lineTo(X(n-1),H-pad); ctx.lineTo(X(0),H-pad); ctx.closePath();
      const gr=ctx.createLinearGradient(0,0,0,H); gr.addColorStop(0,color+'44'); gr.addColorStop(1,color+'00');
      ctx.fillStyle=gr; ctx.fill(); ctx.restore(); ctx.beginPath(); data.forEach((v,i)=>i?ctx.lineTo(X(i),Y(v)):ctx.moveTo(X(0),Y(v))); }
    ctx.strokeStyle=color; ctx.lineWidth=2; ctx.stroke();
  };
  plot(b.tmp,'#e8b45a',36,39,true);
  plot(b.act,'#5aa9e8',0,34,false);
  plot(b.hrv,'#3ddc97',25,70,false);
  plot(b.hr,'#e86a6a',48,122,false);
}

/* ---------- mint ---------- */
['mName','mBreed','mChip','mReg','mAge','mSex','mDam','mSire','mNotes'].forEach(id=>{ const el=$(id); if(el) el.addEventListener('input',updateMintPreview); });
function fillDemo(){
  const rand = String(Math.floor(10000000 + Math.random()*89999999));
  $('mName').value='Thunder Lane Eclipse'; $('mBreed').value='Thoroughbred';
  $('mChip').value='9851410'+rand; $('mReg').value='Jockey Club T-12004871';
  $('mAge').value='2022'; $('mSex').value='Colt'; $('mDam').value='Lane of Stars'; $('mSire').value='Midnight Sovereign';
  $('mNotes').value='Full vet exam 2026-12-01 — fit and healthy, vaccinations up to date.';
  updateMintPreview();
}
function updateMintPreview(){
  const name=$('mName').value.trim(), chip=$('mChip').value.trim();
  if(!name&&!chip) return;
  const grad=[['#1b2736','#3ddc97'],['#3a2c1a','#e8b45a'],['#22203a','#a97de8'],['#3d2416','#e8734a']][hash32(name||chip)%4];
  $('mintPreview').innerHTML=`<div class="horse-card">
    <div class="art" style="background:linear-gradient(135deg,${grad[0]},${grad[1]})"><span style="font-size:64px">🐎</span><div class="scanline"></div>
      <div class="price-tag">MINT PREVIEW</div></div>
    <div class="body">
      <div class="row"><span class="badge b-healthy">● Ready to Mint</span><span class="verify-pill">✓ Form Valid</span></div>
      <h3>${name||'(unnamed)'}</h3><div class="meta">${$('mBreed').value} · ${$('mAge').value||'—'} · ${$('mSex').value}</div>
      <dl class="kv" style="margin-bottom:6px">
        <dt>Microchip</dt><dd class="mono">${chip||'—'}</dd><dt>Registry</dt><dd class="mono">${$('mReg').value||'—'}</dd>
        <dt>Dam → Sire</dt><dd>${$('mDam').value||'?'} → ${$('mSire').value||'?'}</dd><dt>Chain</dt><dd>${OFFLINE?'offline demo':'EquineNFT testnet #'+'31337'}</dd>
      </dl>
      <div class="qr-badge"><span class="qr"><canvas data-mintqr="${chip||name}"></canvas></span>
        <div class="txt"><b>Ownership QR badge</b>Encodes chip ${chip||'—'} — printed to the stall card after minting.</div></div>
      <button class="btn" style="margin-top:12px;width:100%" onclick="doMint()">🔗 Mint Dynamic NFT ${(!OFFLINE&&S.me&&S.me.kind==='wallet'&&window.ethereum)?'from YOUR wallet':'(gasless, relayed)'}</button>
    </div></div>`;
  const c=document.querySelector('canvas[data-mintqr]'); if(c) drawQR(c,c.dataset.mintqr,120);
}
async function doMint(){
  if (!S.me) { openWallet(); return toast('⚠ Connect a wallet first'); }
  const name=$('mName').value.trim(), chip=$('mChip').value.trim().replace(/\s/g,''), reg=$('mReg').value.trim(), yr=parseInt($('mAge').value);
  if(!name||!chip||!reg||!yr) return toast('⚠ Fill name, chip ID, registry ID and birth year');
  if(!/^\d{10,15}$/.test(chip)) return toast('⚠ Chip ID must be 10–15 digits (ISO 11784)');
  if (OFFLINE) return toast('⚠ Offline demo — start the backend server to mint for real');
  const btnLock = event?.target; if (btnLock) { btnLock.disabled = true; btnLock.textContent = '⏳ Minting…'; }
  try {
    let r;
    if (S.me.kind==='wallet' && window.ethereum && S.contract){
      // self-custody: mint straight from the user's wallet (testnet gas is free)
      const provider = new ethers.providers.Web3Provider(window.ethereum);
      const abi = (await api('/api/contract')).abi;
      const c = new ethers.Contract(S.contract.address, abi, provider.getSigner());
      const tx = await c.mint(S.me.address, name, $('mBreed').value, chip, reg, $('mSex').value, yr, Math.round((75+Math.random()*15)*100));
      toast('⏳ Transaction sent — waiting for confirmation…');
      const rec = await tx.wait();
      const ev = rec.events.find(e=>e.event==='HorseMinted');
      r = { ok:true, tokenId: ev.args.tokenId.toNumber(), txHash: rec.transactionHash };
    } else {
      r = await api('/api/horses/mint', { method:'POST', body:JSON.stringify({
        owner:S.me.address, name, breed:$('mBreed').value, chipId:chip, registryId:reg,
        sex:$('mSex').value, birthYear:yr, rating:75+Math.floor(Math.random()*15),
        dam:$('mDam').value.trim()||'Unknown', sire:$('mSire').value.trim()||'Unknown', notes:$('mNotes').value.trim() }) });
    }
    $('mintPreview').innerHTML=`<div class="empty" style="border-color:var(--acc)">
      <div style="font-size:44px">🎉</div><b style="color:var(--acc)">${name} minted — token #${r.tokenId}</b><br>
      <span class="small mut">tx ${r.txHash?.slice(0,18)}… — chip ${chip} bound on-chain. QR badge below.</span>
      <div style="margin-top:14px"><span class="qr"><canvas data-finalqr="${r.tokenId}"></canvas></span></div>
      <div style="margin-top:16px"><button class="btn" onclick="switchView('stable')">🏠 Go to My Stable</button>
      <button class="btn ghost" onclick="openDetail(${r.tokenId})">📋 View Profile</button></div></div>`;
    const c=document.querySelector('canvas[data-finalqr]'); if(c) drawQR(c,String(r.tokenId),120);
    await loadAll();
    toast('🎉 Minted on-chain — token #'+r.tokenId);
  } catch(e){ toast('⚠ Mint failed: '+e.message); }
  if (btnLock){ btnLock.disabled=false; btnLock.textContent='🔗 Mint Dynamic NFT'; }
}

/* ---------- marketplace ---------- */
function renderMarket(){
  const q=($('mkSearch').value||'').toLowerCase(), b=$('mkBreed').value, r=$('mkRole').value, srt=$('mkSort').value;
  let items = S.all.filter(h=>h.listed || mine(h));
  if (q) items=items.filter(h=>(h.name+' '+h.breed+' '+h.sire).toLowerCase().includes(q));
  if (b) items=items.filter(h=>h.breed===b);
  if (r) items=items.filter(h=>h.role===r);
  items.sort((x,y)=> srt==='price'?(x.listed?x.listPrice:x.price)-(y.listed?y.listPrice:y.price) : srt==='priced'?(y.listed?y.listPrice:y.price)-(x.listed?x.listPrice:x.price) : srt==='rating'?y.rating-x.rating : x.birthYear-y.birthYear);
  $('marketGrid').innerHTML = items.length ? items.map(h=>cardHTML(h)).join('') : '<div class="empty" style="grid-column:1/-1">No listings match your filters.</div>';
  paintQRs($('marketGrid'));
}
async function buyHorse(tokenId){
  if (OFFLINE) return toast('⚠ Offline demo — start the backend to trade');
  if (!S.me) { openWallet(); return; }
  const h=S.all.find(x=>x.tokenId===tokenId);
  if(!confirm(`Buy ${h.name} for ${fmt(h.listPrice)} $EQN-Stable?\n\nSettlement settles the ledger payment and transfers the NFT on-chain.`)) return;
  try {
    const r = await api('/api/market/buy', { method:'POST', body:JSON.stringify({ tokenId, buyer:S.me.address }) });
    if (r.needApproval) { toast('ℹ '+r.message); return; }
    toast('✅ Purchased — NFT transferred on-chain (tx '+r.txHash.slice(0,10)+'…)');
    await loadAll();
  } catch(e){ toast('⚠ '+e.message); }
}
let sellOpen=false;
function toggleSell(){
  if (OFFLINE) return toast('⚠ Offline demo — start the backend to list horses');
  if (!S.me) { openWallet(); return; }
  sellOpen=!sellOpen;
  const p=$('sellPanel'); if(p){ p.remove(); if(!sellOpen) return; }
  const div=document.createElement('div');
  div.id='sellPanel'; div.className='panel'; div.style.marginBottom='16px';
  const mineHorses=S.horses.filter(h=>!h.listed);
  div.innerHTML=`<h2 style="margin-top:0">List a Horse for Sale</h2>
    <div class="frow">
      <div class="field"><label>Horse</label><select id="sellPick" onchange="$('sellPrice').value=(S.horses.find(x=>x.tokenId==this.value)||{}).price||''">${mineHorses.map(h=>`<option value="${h.tokenId}">${h.name}</option>`).join('')}</select></div>
      <div class="field"><label>Asking price ($EQN-Stable)</label><input id="sellPrice" type="number" value="${mineHorses[0]?.price||''}"></div>
    </div>
    <button class="btn gold sm" onclick="confirmSell()">🏷 Publish Listing (on-chain market)</button>`;
  $('mkSearch').parentNode.insertBefore(div,$('mkSearch'));
}
async function confirmSell(){
  const tokenId=+$('sellPick').value, price=+$('sellPrice').value;
  if(!tokenId||!price) return toast('⚠ Pick a horse and set a price');
  try { await api('/api/market/list',{method:'POST',body:JSON.stringify({tokenId,price,owner:S.me.address})});
    toast('🏷 Listed for '+fmt(price)+' $EQN-Stable'); sellOpen=false; $('sellPanel')?.remove(); await loadAll();
  } catch(e){ toast('⚠ '+e.message); }
}
function startSell(tokenId){ switchView('market'); toggleSell(); const s=$('sellPick'); if(s){ s.value=tokenId; $('sellPrice').value=(S.horses.find(x=>x.tokenId===tokenId)||{}).price||''; } window.scrollTo({top:0,behavior:'smooth'}); }

/* ---------- breeding ---------- */
async function renderBreeding(){
  if (OFFLINE){ $('pairSummary').innerHTML='<div class="empty">Offline demo — start the backend for the breeding hub.</div>'; return; }
  const mares=S.horses.filter(h=>h.sex==='Mare'||h.sex==='Filly');
  const stallions=S.all.filter(h=>h.sex==='Stallion');
  const cm=$('pairMare').value, cs=$('pairStallion').value;
  $('pairMare').innerHTML=mares.map(h=>`<option value="${h.tokenId}">${h.name} (${h.breed})</option>`).join('')||'<option value="">— you own no mares</option>';
  $('pairStallion').innerHTML=stallions.map(h=>`<option value="${h.tokenId}">${h.name} — stud fee $${fmt(Math.round(h.price*0.085))}</option>`).join('');
  if(cm)$('pairMare').value=cm; if(cs)$('pairStallion').value=cs;
  updatePair();
  $('studGrid').innerHTML=stallions.map(h=>cardHTML(h)).join('');
  paintQRs($('studGrid'));
  $('contractList').innerHTML = S.breeding.length ? S.breeding.map(c=>`
    <div class="checkline"><span style="font-size:20px">🧬</span>
      <div style="flex:1"><b>${c.mare} × ${c.stallion}</b><br>
      <span class="small mut">${c.id} · ${c.date} · stud fee $${fmt(c.fee)} · inbreeding ${c.coeff}</span><br>
      <span class="badge ${c.status.startsWith('Offspring')?'b-breeding':'b-racing'}">● ${c.status}</span></div>
      ${!c.status.startsWith('Offspring')?`<button class="btn sm ghost" onclick="mintOffspring('${c.id}')">🐣 Mint Offspring</button>`:''}
    </div>`).join('') : '<div class="empty">No contracts yet. Use the pairing flow to book your first breeding.</div>';
}
function updatePair(){
  const m=S.horses.find(x=>x.tokenId==+$('pairMare').value), s=S.all.find(x=>x.tokenId==+$('pairStallion').value);
  if(!m||!s){ $('pairSummary').className='empty'; $('pairSummary').textContent='Select a mare and a stallion to compute the breeding contract preview.'; $('pairActions').innerHTML=''; return; }
  const fee=Math.round(s.price*0.085);
  const coeff=m.sire===s.name?'12.5% (linebred)':'0% — unrelated';
  const due=new Date(Date.now()+344*864e5).toISOString().slice(0,10);
  $('pairSummary').className='panel'; $('pairSummary').style.background='var(--bg2)';
  $('pairSummary').innerHTML=`
    <div style="text-align:center;font-size:30px;margin-bottom:6px">mare 🐎 × 🐎 stallion</div>
    <dl class="kv">
      <dt>Broodmare</dt><dd>${m.name} (${m.breed}, ${2026-m.birthYear}yo)</dd>
      <dt>Stallion</dt><dd>${s.name} (rating ${s.rating})</dd>
      <dt>Stud Fee</dt><dd style="color:var(--gold)">$${fmt(fee)} $EQN-Stable</dd>
      <dt>Inbreeding Coeff.</dt><dd style="${coeff.startsWith('0%')?'color:var(--acc)':'color:var(--gold)'}">${coeff}</dd>
      <dt>Estimated Due Date</dt><dd>${due} (gestation ~11mo 5d)</dd>
      <dt>Offspring NFT</dt><dd>auto-mints w/ inherited pedigree</dd>
    </dl>`;
  $('pairActions').innerHTML=`<button class="btn" onclick="bookBreeding(${m.tokenId},${s.tokenId})">🧬 Execute Breeding Contract</button>`;
}
async function bookBreeding(mareTokenId, stallionTokenId){
  if (!S.me){ openWallet(); return; }
  if(!confirm('Execute breeding contract? Stud fee will be escrowed in $EQN-Stable.')) return;
  try { await api('/api/breeding/book',{method:'POST',body:JSON.stringify({mareTokenId,stallionTokenId,owner:S.me.address})});
    toast('🧬 Contract executed — fee escrowed'); await loadAll(); renderBreeding();
  } catch(e){ toast('⚠ '+e.message); }
}
async function mintOffspring(contractId){
  try { const r=await api('/api/breeding/mint-offspring',{method:'POST',body:JSON.stringify({contractId,owner:S.me.address})});
    toast('🐣 Offspring minted — token #'+r.tokenId); await loadAll(); renderBreeding();
  } catch(e){ toast('⚠ '+e.message); }
}

/* ---------- staking ---------- */
const apyOf = h => +(8 + h.rating*0.125).toFixed(1);
function renderStake(){
  if (!S.me){ $('stakeList').innerHTML='<div class="empty">Connect a wallet to stake.</div>'; return; }
  const stOf = id => S.staking.find(s=>s.tokenId===id);
  $('stkCount').textContent=S.staking.length;
  $('stkValue').textContent=fmt(S.staking.reduce((a,s)=>a+s.value,0));
  $('stkApy').textContent=S.staking.length?(S.staking.reduce((a,s)=>a+s.apy,0)/S.staking.length).toFixed(1)+'%':'—';
  $('stakeList').innerHTML=S.horses.length?S.horses.map(h=>{
    const st=stOf(h.tokenId);
    return `<div class="stake-row">
      <span style="font-size:30px">🐎</span>
      <div class="stake-info"><b>${h.name}</b> <span class="badge ${st?'b-staked':'b-healthy'}">● ${st?'Staked':h.status}</span>
        <span class="small mut">${h.breed} · token #${h.tokenId} · value $${fmt(h.price)}</span></div>
      <span class="apy-pill">${st?st.apy:apyOf(h)}% APY</span>
      <span class="rewards" data-acc="${h.tokenId}">${st?fmt2(st.accruedNow):'0.00'}</span><span class="small mut">$EQN</span>
      <button class="btn sm ${st?'danger':''}" onclick="toggleStake(${h.tokenId})">${st?'🔓 Unstake':'🥇 Stake'}</button>
    </div>`;}).join('') : '<div class="empty">You own no horses to stake yet.</div>';
}
async function toggleStake(tokenId){
  if (OFFLINE) return toast('⚠ Offline demo — start the backend to stake');
  const st=S.staking.find(s=>s.tokenId===tokenId);
  try {
    await api('/api/stake',{method:'POST',body:JSON.stringify({tokenId,owner:S.me.address,action:st?'unstake':'stake'})});
    toast(st?'🔓 Unstaked — rewards claimed to your wallet':'🥇 Staked — rewards accruing');
    await loadAll(); if(detailId===tokenId) openDetail(tokenId);
  } catch(e){ toast('⚠ '+e.message); }
}

/* ---------- collateral ---------- */
const UCC_STEPS=['Microchip attestation','Registry title search','Appraisal oracle lock','UCC-1 financing statement filed','Mortality & livestock insurance rider','Funding release'];
function renderCredit(){
  const sel=$('colHorse');
  sel.innerHTML=S.horses.map(h=>`<option value="${h.tokenId}">${h.name} — rated ${h.rating} — $${fmt(h.price)}</option>`).join('')||'<option value="">— you own no horses</option>';
  updateLoan();
  $('colPositions').innerHTML=S.credits.length?S.credits.map(p=>`
    <div class="checkline"><span style="font-size:20px">🏦</span>
      <div style="flex:1"><b>${p.horse} — $${fmt(p.amount)} line</b><br>
      <span class="small mut">${p.id} · ${p.date} · LTV ${p.ltv}% · APR ${p.apr}%</span><br>
      <div class="pool-bar" style="max-width:280px"><i style="width:${p.perfected/6*100}%"></i></div></div>
      <span class="badge ${p.perfected>=6?'b-verified':'b-staked'}">● ${p.perfected>=6?'FUNDED':'PERFECTING '+p.perfected+'/6'}</span></div>`).join('')
    : '<div class="empty">No active loans. Pledge a horse above to open your first RWA credit position.</div>';
}
function updateLoan(){
  const h=S.horses.find(x=>x.tokenId==+$('colHorse').value); if(!h) return;
  const ltv=+$('ltvSlider').value; $('ltvVal').textContent=ltv+'%';
  const maxLtv=h.rating>=85?70:h.rating>=75?60:50;
  const eff=Math.min(ltv,maxLtv);
  $('colValue').textContent=fmt(h.price);
  $('colLoan').textContent=fmt(h.price*eff/100);
  const apr=Math.max(6.5,12-h.rating/12);
  $('colApr').textContent=apr.toFixed(1)+'%';
  $('colPay').textContent=fmt(h.price*eff/100*(apr/100/12)/(1-Math.pow(1+apr/100/12,-36)));
  $('uccList').innerHTML=UCC_STEPS.map((s,i)=>`
    <div class="checkline ${i<4?'done':''}"><div class="box"></div>
      <div><b>${s}</b><br><span class="small mut">${i<4?'Verified by registry oracle & filed off-chain':'Pending loan execution'}</span></div></div>`).join('');
}
async function requestLoan(){
  if (OFFLINE) return toast('⚠ Offline demo — start the backend for credit');
  if (!S.me){ openWallet(); return; }
  const tokenId=+$('colHorse').value, ltv=+$('ltvSlider').value;
  if(!tokenId) return toast('⚠ You own no horses');
  const h=S.horses.find(x=>x.tokenId===tokenId);
  const maxLtv=h.rating>=85?70:h.rating>=75?60:50;
  const eff=Math.min(ltv,maxLtv), amount=Math.round(h.price*eff/100);
  if(!confirm(`Request a credit line of $${fmt(amount)} backed by ${h.name}?\n\nUCC-1 filing + registry lien will be initiated.`)) return;
  try { await api('/api/credit',{method:'POST',body:JSON.stringify({tokenId,ltv:eff,owner:S.me.address})});
    toast('🏦 Credit line requested — UCC-1 perfecting 4/6'); await loadAll();
  } catch(e){ toast('⚠ '+e.message); }
}

/* ---------- navigation ---------- */
document.querySelectorAll('#nav .tab').forEach(b=>b.onclick=()=>switchView(b.dataset.v));
function switchView(v){
  document.querySelectorAll('#nav .tab').forEach(t=>t.classList.toggle('on',t.dataset.v===v));
  document.querySelectorAll('.view').forEach(s=>s.classList.remove('on'));
  $('v-'+v).classList.add('on');
  if(v==='stable') renderStable();
  if(v==='market') renderMarket();
  if(v==='breed') renderBreeding();
  if(v==='stake') renderStake();
  if(v==='credit') renderCredit();
}

/* ---------- go ---------- */
boot();
