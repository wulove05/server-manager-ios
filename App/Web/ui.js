'use strict';
const $ = id => document.getElementById(id);
const escapeHTML = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {plus:'M12 5v14M5 12h14', rack:'M3 4h18v6H3zM3 14h18v6H3zM6 7h1m-1 10h1m6-10h5m-5 10h5',
  back:'m15 5-7 7 7 7',next:'m9 5 7 7-7 7',dots:'M4 12h1m6 0h1m6 0h1',close:'m6 6 12 12M18 6 6 18',
  tune:'M3 6h7m5 0h6M3 12h12m5 0h1M3 18h3m5 0h10M10 3v6m5 0v6M7 15v6',
  terminal:'M3 4h18v16H3zM6 8l4 4-4 4m6 0h5',search:'M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  note:'M4 4h16v16H4zM8 8h8M8 12h8M8 16h4',ai:'M3 4h18v13H9l-5 4v-4H3zM7 9h10m-10 4h6'};
function icon(n){return '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[n]+'"/></svg>'}
function btn(label, fn, cls='', html=false){const b=document.createElement('button');b.className=cls;
 if(html)b.innerHTML=label;else b.textContent=label;b.onclick=wrap(fn);return b}
function wrap(fn){return async e=>{try{await fn(e)}catch(err){toast(err.message || String(err))}}}
async function rpc(op, data={}){const bridge=window.webkit?.messageHandlers?.app;
 if(!bridge)throw Error('原生连接服务未就绪');return bridge.postMessage({op,...data})}
let model={hosts:[],snippets:[]},tab='hosts',filter='全部',query='',showSearch=false,active=null;
const sessions=new Map();let toastTimer, sheetVersion=0;
function toast(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3600)}
function closeSheet(){sheetVersion++;$('overlay').hidden=true;$('sheet').textContent=''}
function sheet(title,body){closeSheet();$('overlay').hidden=false;$('sheet').innerHTML='<div class="sheethead"><h2>'+escapeHTML(title)+'</h2><button class="iconbtn" id="close" aria-label="关闭">'+icon('close')+'</button></div><div class="stack" id="body">'+body+'</div>';$('close').onclick=closeSheet;return $('body')}
$('overlay').onclick=e=>{if(e.target===$('overlay'))closeSheet()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('overlay').hidden)closeSheet()});
function bind(id,fn){$(id).onclick=wrap(fn)}
const field=(label,id,value='',type='text',extra='')=>'<label>'+label+'<input id="'+id+'" type="'+type+'" value="'+escapeHTML(value)+'" '+extra+'></label>';
const val=id=>$(id).value;
const host=id=>model.hosts.find(h=>h.id===id);
async function refresh(){model=await rpc('load');renderHome()}
function renderHome(){
 const home=$('home');home.innerHTML='<div class="heading"><div><span class="brand" aria-hidden="true"><i></i><i></i></span><h1>'+(tab==='hosts'?'服务器管理':'设置')+'</h1></div>'+(tab==='hosts'?'<button id="new" class="iconbtn" aria-label="添加服务器">'+icon('plus')+'</button>':'')+'</div>';
 if(tab==='hosts'){
 const live=model.hosts.filter(h=>sessions.get(h.id)?.state==='live').length;
 home.insertAdjacentHTML('beforeend','<section class="hero"><div class="hero-label"><i class="pilot '+(live?'on':'')+'"></i>已连接会话</div><div class="count">'+String(live).padStart(2,'0')+'</div><small>共 '+model.hosts.length+' 台服务器</small><div class="rack" aria-hidden="true"><i></i><i></i><i></i></div></section><div class="sectionhead"><h2>我的服务器</h2><button id="searchBtn" class="textbtn" aria-label="搜索服务器">'+icon('search')+'</button></div><div class="search" id="searchBox"></div><div id="filters" class="filters"></div><div id="hostList"></div>');
 bind('new',()=>editHost());bind('searchBtn',()=>{showSearch=!showSearch;query='';renderHome();if(showSearch)$('searchInput').focus()});
 if(showSearch){$('searchBox').innerHTML='<input id="searchInput" type="search" placeholder="搜索名称、地址或分组" aria-label="搜索">';$('searchInput').value=query;$('searchInput').oninput=e=>{query=e.target.value;listHosts()}}
 const groups=[...new Set(['全部','已连接',...model.hosts.map(h=>h.group).filter(Boolean)])];if(!groups.includes(filter))filter='全部';
 groups.forEach(g=>$('filters').append(btn(g,()=>{filter=g;renderHome()},'chip '+(filter===g?'active':''))));listHosts();
 }else{
 home.insertAdjacentHTML('beforeend','<div id="settingsList" class="hostlist"></div>');
 settingRow('ai','AI 模型',model.model||'配置模型地址和凭据',settings);
 settingRow('note','常用命令',model.snippets.length+' 条命令',()=>snippets(false));
 }
 home.insertAdjacentHTML('beforeend','<nav class="bar" aria-label="主导航"><button id="navHosts" class="tab '+(tab==='hosts'?'active':'')+'">'+icon('rack')+'服务器</button><button id="navSettings" class="tab '+(tab==='settings'?'active':'')+'">'+icon('tune')+'设置</button></nav>');
 bind('navHosts',()=>{tab='hosts';renderHome()});bind('navSettings',()=>{tab='settings';renderHome()});
}
function settingRow(i,title,subtitle,fn){$('settingsList').append(btn('<span class="hosticon">'+icon(i)+'</span><span><b>'+title+'</b><span class="muted">'+escapeHTML(subtitle)+'</span></span><span class="end">'+icon('next')+'</span>',fn,'settingrow',true))}
function listHosts(){
 const root=$('hostList');root.textContent='';const q=query.toLowerCase();
 const items=model.hosts.filter(h=>[h.name,h.host,h.group].join(' ').toLowerCase().includes(q)&&(filter==='全部'||(filter==='已连接'?sessions.get(h.id)?.state==='live':h.group===filter)));
 items.sort((a,b)=>Number(sessions.get(b.id)?.state==='live')-Number(sessions.get(a.id)?.state==='live'));
 if(!items.length){if(!model.hosts.length){root.append(btn('<span class="emptyicon">'+icon('plus')+'</span><span><b>添加第一台服务器</b><span class="muted">使用密码或 SSH 私钥连接</span></span>',()=>editHost(),'emptyrow',true))}
 else root.innerHTML='<p class="muted">没有符合条件的服务器</p>';return}
 root.className='hostlist';for(const h of items){const state=sessions.get(h.id)?.state, row=document.createElement('div');row.className='hostrow';
 row.append(btn('<span class="hosticon">'+icon('rack')+'</span><span class="hostdetail"><span class="hostname">'+escapeHTML(h.name)+'</span>'+(h.group?'<span class="tag">'+escapeHTML(h.group)+'</span>':'')+'<span class="meta" style="display:block">'+escapeHTML(h.user+'@'+h.host+':'+h.port)+'</span></span><span class="status '+(state==='live'?'live':'')+'">'+status(state)+'</span>',()=>openTerm(h.id),'hostmain',true));
 const options=btn(icon('dots'),()=>actions(h),'dots',true);options.setAttribute('aria-label',h.name+'的操作');row.append(options);row.oncontextmenu=e=>{e.preventDefault();actions(h)};root.append(row)}
}
function status(s){return ({live:'已连接',opening:'连接中',trust:'待核对',closed:'已断开'})[s]||'未连接'}
function actions(h){const box=sheet(h.name,'');box.append(btn('编辑服务器',()=>editHost(h),'secondary'),btn('复制配置',()=>editHost(h,true),'secondary'),btn('删除服务器',()=>{const box=sheet('删除「'+h.name+'」？','<p class="muted">将移除本机保存的这条连接配置。</p>');box.append(btn('确认删除',async()=>{await rpc('delete',{id:h.id});sessions.get(h.id)?.term?.dispose();sessions.delete(h.id);closeSheet();await refresh()},'danger'))},'danger'))}
function editHost(h={},copy=false){
 const form=sheet(copy?'复制配置':h.id?'编辑服务器':'添加服务器','<form id="hostForm" class="fields" autocomplete="off">'+field('名称','name',copy?h.name+' 副本':h.name,'text','required maxlength="60" placeholder="香港生产机"')+'<div class="twocol">'+field('主机地址','addr',h.host,'text','required autocapitalize="none" autocorrect="off" placeholder="服务器 IP 或域名"')+field('端口','port',h.port||22,'number','required min="1" max="65535"')+'</div><div class="twocol">'+field('用户名','user',h.user,'text','required autocapitalize="none" autocorrect="off"')+field('环境 / 分组','group',h.group,'text','placeholder="生产"')+'</div><label>认证方式<select id="kind"><option value="password">密码</option><option value="key">SSH 私钥</option></select></label><div id="credential" class="fields"></div><details><summary>高级设置</summary>'+field('Nginx 错误日志路径','logpath',h.logpath||'/var/log/nginx/error.log')+'</details><p id="formError" class="err"></p><button class="primary">保存服务器</button></form>');
 $('kind').value=h.kind||'password';
 function authFields(){const isKey=val('kind')==='key',keys=[...new Map(model.hosts.filter(x=>x.kind==='key').map(x=>[x.credential,x])).values()];
 $('credential').innerHTML=(isKey&&keys.length?'<label>凭据来源<select id="shared"><option value="">'+(h.id&&!copy&&h.kind==='key'?'当前私钥':'输入私钥')+'</option>'+keys.filter(k=>copy||k.credential!==h.credential).map(k=>'<option value="'+escapeHTML(k.credential)+'">复用 '+escapeHTML(k.name)+' 的私钥</option>').join('')+'</select></label>':'')+'<div class="fields" id="secretFields">'+(isKey?'<label>私钥<textarea id="secret" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="粘贴 OpenSSH 或 PEM 私钥"></textarea></label>'+field('私钥口令（可选）','passphrase','','password'):field('密码','secret','','password'))+(h.id&&!copy&&h.kind===val('kind')?'<p class="muted">留空保留已有凭据。</p>':'')+'</div>';
 if($('shared'))$('shared').onchange=()=>{$('secretFields').hidden=!!val('shared')}}
 authFields();$('kind').onchange=authFields;
 $('hostForm').onsubmit=async e=>{e.preventDefault();const submit=e.submitter||$('hostForm').querySelector('button.primary');submit.disabled=true;
 try{await rpc('save',{id:h.id&&!copy?h.id:uuid(),name:val('name'),host:val('addr'),port:Number(val('port')),user:val('user'),group:val('group'),kind:val('kind'),secret:val('secret'),shared:$('shared')?.value||'',passphrase:$('passphrase')?.value||'',logpath:val('logpath')});closeSheet();await refresh()}
 catch(err){$('formError').textContent=err.message||String(err);submit.disabled=false}};
}
function uuid(){if(crypto.randomUUID)return crypto.randomUUID();const a=crypto.getRandomValues(new Uint8Array(16));a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;const s=Array.from(a,b=>b.toString(16).padStart(2,'0')).join('');return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join('-')}
function settings(){const box=sheet('AI 模型','<div class="fields">'+field('API 基础地址','endpoint',model.endpoint,'url','placeholder="https://api.example.com/v1" autocapitalize="none"')+field('模型名称','model',model.model,'text','autocapitalize="none"')+field('API Key','apikey','','password','placeholder="'+(model.hasKey?'已保存，留空保留':'输入密钥')+'"')+'<p class="muted">使用兼容 Chat Completions 的接口。发送前可预览和编辑内容。</p></div>');
 box.append(btn('保存设置',async()=>{await rpc('settings',{endpoint:val('endpoint').trim(),model:val('model').trim(),key:val('apikey').trim()});closeSheet();await refresh()},'primary'));
 if(model.hasKey)box.append(btn('移除模型配置',async()=>{await rpc('clearAI');closeSheet();await refresh()},'danger'))}
function snippets(insert){const box=sheet('常用命令','');if(insert){
 model.snippets.forEach(s=>box.append(btn(s,async()=>{const id=active;if(!id||sessions.get(id)?.state!=='live')throw Error('会话已断开');await rpc('input',{id,text:s});closeSheet();sessions.get(id).term.focus()},'secondary mono')));
 box.append(btn('编辑命令',()=>snippets(false),'textbtn'));return}
 box.insertAdjacentHTML('beforeend','<label class="muted">每行一条，插入终端后按回车执行。<textarea id="commands" rows="7" spellcheck="false"></textarea></label>');$('commands').value=model.snippets.join('\n');
 box.append(btn('保存命令',async()=>{const items=val('commands').split('\n').map(s=>s.trim()).filter(Boolean);if(items.some(s=>/[\x00-\x1f\x7f]/.test(s)))throw Error('命令不能包含控制字符');await rpc('snippets',{items});closeSheet();await refresh()},'primary'))}

