function mountTerminal(){
 $('terminal').innerHTML='<header class="termhead"><button id="back" class="dots" aria-label="返回服务器">'+icon('back')+'</button><button id="switch" class="termname"></button><button id="assist" class="dots" aria-label="排障助手">'+icon('ai')+'</button><button id="termMenu" class="dots" aria-label="会话操作">'+icon('dots')+'</button></header><div id="screens" class="termarea"></div><div id="keys" class="keyrow" aria-label="终端快捷键"></div>';
 bind('back',()=>{active=null;$('terminal').hidden=true;$('home').hidden=false;renderHome()});
 bind('switch',()=>{const box=sheet('切换服务器','');model.hosts.forEach(h=>box.append(btn(h.name+' · '+status(sessions.get(h.id)?.state),()=>openTerm(h.id),'secondary')))});
 bind('assist',()=>assistant(active));bind('termMenu',()=>termMenu(active));
 const keys=[['Ctrl+C','\x03'],['Esc','\x1b'],['Tab','\t'],['↑','\x1b[A'],['↓','\x1b[B'],['←','\x1b[D'],['→','\x1b[C']];
 for(const [name,text] of keys){const b=btn(name,async()=>{if(sessions.get(active)?.state==='live')await rpc('input',{id:active,text})});b.onmousedown=e=>e.preventDefault();$('keys').append(b)}
 $('keys').append(btn('命令',()=>snippets(true)));
}
function heading(){if(!active)return;const h=host(active),s=sessions.get(active);if(!h||!s)return;
 $('switch').innerHTML='<b>'+escapeHTML(h.name)+(h.group?' <span class="tag">'+escapeHTML(h.group)+'</span>':'')+'</b><small>'+escapeHTML(h.user+'@'+h.host)+' · '+status(s.state)+'</small>'}
async function openTerm(id){closeSheet();active=id;$('home').hidden=true;$('terminal').hidden=false;
 for(const s of sessions.values())s.node.hidden=true;
 let s=sessions.get(id);if(!s){
 const node=document.createElement('div');node.className='viewport';$('screens').append(node);
 const term=new TerminalKit.Terminal({fontFamily:'Menlo,monospace',fontSize:13,cursorBlink:true,scrollback:2200,allowProposedApi:false,theme:{background:'#1b201b',foreground:'#eae9db',cursor:'#ef9a76',selectionBackground:'#525d4d'}});
 const fit=new TerminalKit.FitAddon();term.loadAddon(fit);term.open(node);
 s={term,fit,node,state:'new',fingerprint:null};sessions.set(id,s);
 term.onData(text=>{if(s.state==='live')rpc('input',{id,text}).catch(e=>toast(e.message))});
 term.onResize(({cols,rows})=>{if(s.state!=='new')rpc('resize',{id,cols,rows}).catch(()=>{})});
 term.onSelectionChange(()=>{if(active===id)$('assist').title=term.hasSelection()?'解释选中的输出':'排障助手'});
 }
 s.node.hidden=false;s.fit.fit();heading();if(s.state==='new')await connect(id);else if(s.state==='trust')trustSheet(id);
}
async function connect(id){const s=sessions.get(id);if(!s||['live','opening','trust'].includes(s.state))return;
 if(s.state==='closed')s.term.writeln('\r\n── 新的 Shell 会话 ──');
 s.state='opening';s.fingerprint=null;heading();s.term.writeln('正在连接 '+host(id).host+' …');
 try{await rpc('connect',{id,cols:s.term.cols,rows:s.term.rows})}catch(e){s.state='closed';heading();throw e}}
function trustSheet(id){const s=sessions.get(id);if(!s?.fingerprint)return;
 const box=sheet('核对主机指纹','<p class="sheetbody">首次连接 '+escapeHTML(host(id).host)+'。请与服务器控制台显示的 SHA-256 指纹核对。</p><pre class="pre">'+escapeHTML(s.fingerprint)+'</pre>');
 box.append(btn('指纹一致，继续连接',async()=>{await rpc('trust',{id,fingerprint:s.fingerprint});closeSheet()},'primary'),btn('取消连接',async()=>{await rpc('stop',{id});closeSheet()},'secondary'));
}
window.receive=(type,id,payload)=>{const s=sessions.get(id);if(!s)return;
 if(type==='output'){s.term.write(Uint8Array.from(atob(payload.bytes), c=>c.charCodeAt(0)));return}
 if(type==='trust'){s.state='trust';s.fingerprint=payload.fingerprint;if(active===id)trustSheet(id)}
 if(type==='state'){const wasTrust=s.state==='trust';s.state=payload.state;s.fingerprint=null;
 if(s.state==='closed')s.term.writeln('\r\n['+String(payload.message).replace(/[\x00-\x1f]/g,' ')+']');
 if(wasTrust&&active===id)closeSheet()}
 heading();if(!active)renderHome()
};
function termMenu(id){const box=sheet(host(id).name,'');const s=sessions.get(id);
 if(s.state==='trust')box.append(btn('核对指纹',()=>trustSheet(id),'primary'));
 if(s.state==='closed')box.append(btn('重新连接',async()=>{closeSheet();await connect(id)},'primary'));
 else box.append(btn('断开连接',async()=>{closeSheet();await rpc('stop',{id})},'danger'));
 box.append(btn('常用命令',()=>snippets(true),'secondary'),btn('排障助手',()=>assistant(id),'secondary'));
}
const checkNames=['磁盘使用情况','Nginx 服务状态','Nginx 错误日志'];
function redact(s){return String(s).replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/gi,'[私钥已隐藏]')
 .replace(/(Authorization\s*:\s*(?:Bearer|Basic)\s+)\S+/gi,'$1[已隐藏]')
 .replace(/(["']?(?:api[_-]?key|token|password|secret|sessionid)["']?\s*[:=]\s*["']?)[^\s"'&,;]+/gi,'$1[已隐藏]')
 .replace(/\bsk-[\w-]{12,}/g,'[密钥已隐藏]')}
function assistant(id){
 const s=sessions.get(id),selected=s?.term.getSelection()||'';
 const box=sheet('排障助手','<p class="muted">'+escapeHTML(host(id).name)+' · '+escapeHTML(host(id).host)+'</p><div class="fields"><label>问题<textarea id="question" placeholder="例如：这台服务器磁盘快满了吗？"></textarea></label><label>检查项目<select id="check"><option value="-1">仅分析输入或选中内容</option>'+checkNames.map((n,i)=>'<option value="'+i+'">'+n+'</option>').join('')+'</select></label><label>终端选区 / 日志<textarea id="evidence" placeholder="可粘贴日志，也可选择检查项目"></textarea></label></div>');
 $('evidence').value=redact(selected.slice(0,16000));
 if(s){
 const load=btn('取最近 40 行终端输出',()=>{
 const buffer=s.term.buffer.active, lines=[];
 for(let row=Math.max(0,buffer.length-40);row<buffer.length;row++)lines.push(buffer.getLine(row)?.translateToString(true)||'');
 $('evidence').value=redact(lines.join('\n').trim()).slice(0,16000);
 },'secondary');box.append(load)
 }
 let picked=false;$('check').onchange=()=>{picked=true};
 $('question').oninput=()=>{if(picked||selected)return;const q=val('question');$('check').value=/磁盘|空间|disk/i.test(q)?'0':/502|错误日志|error.log/i.test(q)?'2':/nginx/i.test(q)?'1':'-1'};
 const next=btn('检查并预览',async()=>{const q=val('question').trim(),i=Number(val('check')),log=val('evidence'),version=sheetVersion;
 if(!q&&!log&&i<0)throw Error('请输入问题、日志或选择检查项');
 next.disabled=true;
 try{const collected=i<0?'':await rpc('check',{id,index:i});if(version!==sheetVersion)return;
 const prompt=redact([q||'请根据以下内容解释现象。',log,i<0?'':checkNames[i]+'\n'+(collected||'（无输出）')].filter(Boolean).join('\n\n')).slice(0,24000);
 previewAI(id,prompt)}finally{next.disabled=false}},'primary');box.append(next);
}
function previewAI(id,prompt){
 const box=sheet('发送预览','<p class="muted">以下内容会发送到 '+escapeHTML(model.endpoint||'尚未配置的模型服务')+'。可移除敏感信息。</p><textarea id="prompt" rows="9" spellcheck="false"></textarea>');$('prompt').value=prompt;
 if(!model.hasKey){box.append(btn('配置 AI 模型',settings,'primary'));return}
 const send=btn('发送给模型',async()=>{const ver=sheetVersion,text=val('prompt').trim();if(!text)throw Error('内容为空');send.disabled=true;send.textContent='正在分析…';
 try{const answer=await rpc('ask',{id,text});if(ver!==sheetVersion)return;const body=sheet('排障结果','');const result=document.createElement('p');result.className='sheetbody';result.textContent=answer;body.append(result);
 const details=document.createElement('details');details.innerHTML='<summary>查看本次依据</summary><pre class="pre"></pre>';details.querySelector('pre').textContent=text;body.append(details)}
 finally{send.disabled=false;send.textContent='发送给模型'}},'primary');box.append(send);
}
function fitVisible(){const v=window.visualViewport;if(v)document.body.style.height=Math.round(v.height)+'px';
 if(active)requestAnimationFrame(()=>sessions.get(active)?.fit.fit())}
window.addEventListener('resize',fitVisible);window.visualViewport?.addEventListener('resize',fitVisible);
mountTerminal();renderHome();fitVisible();refresh().catch(e=>toast(e.message));

