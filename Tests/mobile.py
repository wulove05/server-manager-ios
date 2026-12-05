from playwright.sync_api import sync_playwright
from pathlib import Path
root=(Path(__file__).resolve().parents[1]/'App/Web/index.html').as_uri()
with sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,args=['--no-sandbox','--allow-file-access-from-files'])
 page=b.new_page(viewport={'width':393,'height':852},is_mobile=True,has_touch=True,device_scale_factor=1)
 errors=[];page.on('pageerror',lambda exc:errors.append(str(exc)))
 page.add_init_script("""window.__calls=[];const hosts=[];window.webkit={messageHandlers:{app:{postMessage:async p=>{
 window.__calls.push(p);switch(p.op){
 case 'load':return {hosts:[...hosts],snippets:['df -h'],hasKey:true,endpoint:'https://model.example/v1',model:'test'};
 case 'save':hosts.push({...p,credential:'test'});return true;
 case 'connect':setTimeout(()=>window.receive('trust',p.id,{fingerprint:'SHA256:test'}),25);return true;
 case 'trust':setTimeout(()=>window.receive('state',p.id,{state:'live',message:'已连接'}),25);return true;
 case 'check':return 'Filesystem  Size Used Avail Use% /dev/test 100G 50G 50G 50%';
 case 'ask':return '磁盘使用了 50%。';default:return true}}}}};""")
 page.goto(root);page.get_by_text('添加第一台服务器').wait_for()
 page.get_by_text('添加第一台服务器').click();page.locator('#name').fill('香港生产机');page.locator('#addr').fill('hk.example.net');page.locator('#user').fill('deploy');page.locator('#group').fill('生产');page.locator('#secret').fill('test-only');page.locator('#hostForm button.primary').click()
 page.get_by_role('button',name='添加服务器',exact=True).click();page.locator('#name').fill('开发环境');page.locator('#addr').fill('dev.example.net');page.locator('#user').fill('ops');page.locator('#group').fill('测试');page.locator('#secret').fill('test-only');page.locator('#hostForm button.primary').click()
 page.locator('.hostmain').first.click();page.get_by_text('指纹一致，继续连接').wait_for();page.get_by_text('指纹一致，继续连接').click();page.wait_for_function("document.querySelector('#switch').textContent.includes('已连接')")
 page.locator('#keys').get_by_text('Ctrl+C').click()
 page.evaluate("""()=>receive('output',active,{bytes:btoa('Linux test terminal\\r\\n$ ')})""")
 page.get_by_label('排障助手',exact=True).click();page.locator('#question').fill('磁盘还剩多少？');assert page.locator('#check').input_value()=='0';page.get_by_text('检查并预览').click();assert '50%' in page.locator('#prompt').input_value()
 page.get_by_text('发送给模型').click();page.get_by_text('磁盘使用了 50%。').wait_for();page.get_by_label('关闭',exact=True).click();page.get_by_label('返回服务器').click()
 assert page.locator('.count').inner_text()=='01'
 page.get_by_text('已连接',exact=True).first.click();assert page.locator('.hostmain').count()==1;page.get_by_text('全部',exact=True).click()
 page.get_by_label('搜索服务器').click();page.locator('#searchInput').fill('开发');assert page.locator('.hostmain').count()==1
 page.goto(root);page.get_by_text('设置',exact=True).click();page.get_by_text('常用命令',exact=True).click();page.locator('#commands').fill('uptime');page.get_by_text('保存命令').click()
 assert not errors,errors
 print('PASS mobile UI: add two hosts, fingerprint confirmation, terminal shortcut, AI disk check / preview / response, online filter, search, settings, commands; no JS errors.')
 b.close()
