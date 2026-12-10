'use strict';
const $ = id => document.getElementById(id);
const api = 'https://api.tvmaze.com';
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function action(label, run, style) {
  const button = el('button', label, style);
  button.type = 'button';
  button.onclick = run;
  return button;
}
function plain(value) {
  const template = document.createElement('template');
  template.innerHTML = value || '';
  return template.content.textContent.trim() || 'Summary unavailable.';
}
function url(value) {
  try { const parsed = new URL(value); return parsed.protocol === 'https:' ? parsed.href : ''; }
  catch { return ''; }
}
function picture(src, alt, style) {
  const missing = el('span', 'No image', 'missing');
  if (!src) return missing;
  const img = el('img', null, style);
  img.alt = alt;
  img.onerror = () => img.replaceWith(missing);
  img.src = src;
  return img;
}
function stored(key) {
  try { const list = JSON.parse(localStorage.getItem(key)); return Array.isArray(list) ? list : []; }
  catch { return []; }
}
function persist(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); return true; }
  catch { alert('Your browser could not save this change. Check available storage.'); return false; }
}
let board = stored('frame-board'), projects = stored('frame-projects'), studies = [];
let searchVersion = 0, panelVersion = 0;
async function json(path) {
  const response = await fetch(path, {signal: AbortSignal.timeout(18000)});
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
function openPanel(title) {
  panelVersion++;
  $('pt').textContent = title;
  $('body').replaceChildren();
  if (!$('panel').open) $('panel').showModal();
  $('pt').focus();
}
$('close').onclick = () => $('panel').close();
$('panel').addEventListener('close', () => panelVersion++);
function drawBoard() {
  const timed = board.filter(e => Number.isFinite(e.runtime));
  const minutes = timed.reduce((total,e) => total + e.runtime,0);
  $('count').textContent = board.length + ' saved · ' + minutes + ' min known runtime' +
    (timed.length < board.length ? ' · ' + (board.length-timed.length) + ' unreported' : '');
  const c = $('chart'), ctx = c.getContext('2d');
  ctx.fillStyle = '#c9d0c4'; ctx.fillRect(0,0,c.width,c.height);
  let x = 0;
  timed.forEach((episode,i) => {
    const width = minutes ? c.width * episode.runtime / minutes : 0;
    ctx.fillStyle = i % 2 ? '#ac492f' : '#344e38';
    ctx.fillRect(x,0,Math.max(0,width-1),c.height); x += width;
  });
  $('saved').replaceChildren(...board.map(e => {
    const li = el('li',e.show + ' / ' + e.name + ' · ' + (e.runtime ?? '?') + ' min');
    li.append(action('Remove',() => {
      const next = board.filter(item => item.id !== e.id);
      if (persist('frame-board',next)) {board=next; drawBoard();}
    })); return li;
  }));
}
function episodeForm(show,episode) {
  const box = el('details'), form = el('form');
  box.append(el('summary','Create a project from this episode'),form);
  function field(id,label,tag) {
    const l = el('label',label), input=el(tag);
    l.htmlFor=id; input.id=id; input.required=true; form.append(l,input); return input;
  }
  const title=field('project-title','Project title','input');
  title.maxLength=80;
  const still=field('project-still','Your project still (HTTPS image URL)','input');
  still.type='url';
  const note=field('project-note','What did this episode inspire you to try?','textarea');
  note.maxLength=700;
  form.append(el('button','Add to gallery'));
  form.onsubmit=event=>{
    event.preventDefault();
    if (!url(still.value) || !title.value.trim() || !note.value.trim()) {alert('Enter a title, a note and an HTTPS image link.');return;}
    const p={key:crypto.randomUUID(),title:title.value.trim(),still:url(still.value),note:note.value.trim(),show:show.name,showId:show.id,episode:episode.name,episodeId:episode.id,comments:[]};
    const next=[p,...projects];
    if(persist('frame-projects',next)){projects=next;gallery();project(p);}
  };
  return box;
}
async function details(id,preferred) {
  openPanel('Episode guide'); const version=panelVersion;
  const body=$('body'); body.append(el('p','Loading episodes…'));
  try {
    const show=await json(api+'/shows/'+id+'?embed=episodes');
    if(version!==panelVersion)return;
    if(show.id!==id)throw Error('Show mismatch');
    $('pt').textContent=show.name;
    body.replaceChildren(el('p',plain(show.summary)));
    const episodes=show._embedded?.episodes || [];
    if(!episodes.length){body.append(el('p','No episodes listed yet.'));return;}
    const label=el('label','Choose an episode'), select=el('select'), info=el('section');
    label.htmlFor='episode'; select.id='episode';
    episodes.forEach(e=>{const option=el('option','S'+(e.season??'?')+' · E'+(e.number??'?')+' — '+e.name);option.value=e.id;select.append(option);});
    if(episodes.some(e=>e.id===preferred))select.value=preferred;
    body.append(label,select,info);
    function update(){
      const e=episodes.find(item=>item.id===Number(select.value));
      const save=action('Save to study board',()=>{
        const next=[...board,{id:e.id,name:e.name,show:show.name,runtime:e.runtime}];
        if(persist('frame-board',next)){board=next;drawBoard();update();save.focus();}
      },'primary');
      if(board.some(item=>item.id===e.id)){save.disabled=true;save.textContent='Saved to study board';}
      info.replaceChildren(el('h3',e.name),el('p',plain(e.summary)),el('p',(e.runtime??'Unknown')+' min · '+(e.airdate||'Air date unavailable')),save,episodeForm(show,e));
    }
    select.onchange=update; update();
  } catch {if(version===panelVersion)body.replaceChildren(el('p','Could not load this show.'),action('Retry',()=>details(id,preferred)));}
}
async function search(q){
  const version=++searchVersion;
  $('lookup').hidden=false; $('results').replaceChildren(); $('status').textContent='Searching TVmaze…';
  try{
    const data=await json(api+'/search/shows?q='+encodeURIComponent(q));
    if(version!==searchVersion)return;
    $('status').textContent=data.length ? data.length+' matches for “'+q+'”' : 'No matches. Try a shorter title or another spelling.';
    for(const {show} of data){
      const card=action('',()=>details(show.id),'result'), copy=el('span');
      copy.append(el('strong',show.name),el('small',(show.premiered?.slice(0,4)||'Year unknown')+' · '+(show.network?.name||show.webChannel?.name||'Channel unknown')));
      for(const genre of show.genres||[])copy.append(el('span',genre,'tag'));
      card.append(picture(url(show.image?.medium||show.image?.original),show.name+' poster'),copy);$('results').append(card);
    }
  }catch{if(version===searchVersion){$('status').textContent='Search could not reach TVmaze.';$('results').append(action('Retry search',()=>search(q)));}}
}
$('search').onsubmit=e=>{e.preventDefault();const q=$('query').value.trim();if(q)search(q);else $('query').focus();};
function project(p){
  openPanel(p.title);
  const body=$('body');
  body.append(picture(p.still,p.title+' still','still'),el('p',p.note),el('h3','Episode reference'),action(p.show+' / '+p.episode,()=>details(p.showId,p.episodeId)));
  const thread=el('section'), form=el('form'), label=el('label','Add a discussion note'), input=el('textarea');
  label.htmlFor='reply';input.id='reply';input.required=true;input.maxLength=400;
  const key=p.key||'study-'+p.showId;
  const local=stored('frame-thread-'+key);
  const replies=[...new Set([...(p.comments||[]),...local])];
  thread.append(el('h3','Discussion'),el('p','Notes stay on this device. Share a snapshot to pass the project and its notes to another filmmaker.'));
  replies.forEach(note=>thread.append(el('p',note,'comment')));
  form.append(label,input,el('button','Add note'));thread.append(form);
  form.onsubmit=e=>{e.preventDefault();const note=input.value.trim();if(note&&persist('frame-thread-'+key,[...local,note]))project(p);};
  thread.append(action('Share project snapshot',()=>{
    const still=new URL(p.still,location.href).href;
    const link=new URL(location.href);link.hash='project='+encodeURIComponent(JSON.stringify({...p,key,still,comments:replies}));
    const field=el('textarea');field.readOnly=true;field.setAttribute('aria-label','Copy project link');field.value=link.href;thread.append(field);field.select();
  }));body.append(thread);
}
function gallery(){
  $('projects').replaceChildren(...[...projects,...studies].map(p=>{
    const card=action('',()=>project(p),'project');
    card.append(picture(p.still,p.title+' still'),el('small',p.key?'Filmmaker project':'Editorial study · '+p.show),el('strong',p.title));return card;
  }));
}
async function start(){
  drawBoard();
  try{studies=await json('studies.json');gallery();}
  catch{gallery();$('projects').append(action('Retry editorial studies',start));}
  if(location.hash.startsWith('#project=')){
    try{const p=JSON.parse(decodeURIComponent(location.hash.slice(9)));
      if([p.title,p.note,p.show,p.episode].every(v=>typeof v==='string')&&Number.isInteger(p.showId)&&url(p.still)&&Array.isArray(p.comments)&&p.comments.every(n=>typeof n==='string'))project(p);
    }catch{/* An invalid shared link leaves the gallery available. */}
  }
}
start();
