const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const requireBrowser = process.env.BROWSER_TOOLS_DIR ? createRequire(path.join(path.resolve(process.env.BROWSER_TOOLS_DIR), 'package.json')) : require;
const { chromium } = requireBrowser('playwright');
const root = path.resolve(__dirname, '..', 'extension'), origin = 'https://bfo.test';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
    const output = process.env.BROWSER_ARTIFACTS_DIR;
    if (output) fs.mkdirSync(output,{recursive:true});
    const shared = new Map(), errors = [], requests = [];

    let folders = Array.from({length:18},(_,i)=>({id:i+1,attr:i?2:1,title:i===0?"默认收藏夹":i===3?"动画 · 新番":"夏梦",media_count:i===5?0:i,mid:123}));
    await context.exposeBinding('testExtension', async (_source, action, value) => {
      if (action === 'get') return value === null ? Object.fromEntries(shared) : { [value]: shared.get(value) };
      if (action === 'set') { for (const [key, entry] of Object.entries(value)) { shared.set(key, entry); } return; }
      if (action === 'cookie') return { value: value.name === 'DedeUserID' ? '123' : 'mock-only' };
      if (action === 'message') return { ok: true };
    });
    await context.addInitScript(() => {
      window.chrome = { storage: { local: { get: key => window.testExtension('get', key), set: value => window.testExtension('set', value) } },
        cookies: { get: value => window.testExtension('cookie', value), onChanged: { addListener() {} } },
        runtime: { sendMessage: value => window.testExtension('message', value) }, tabs: { create: async () => ({ id: 1 }) } };
    });
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin) {
        const file = path.join(root, url.pathname.slice(1));
        assert(file.startsWith(root + path.sep));
        return route.fulfill({ contentType: file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html', body: fs.readFileSync(file) });
      }
      assert.equal(url.origin,'https://api.bilibili.com');
      if (request.method()==='POST') {
        assert.equal(url.pathname,'/x/v3/fav/folder/sort');
        const form=new URLSearchParams(request.postData());
        assert.equal(form.get('csrf'),'mock-only');
        requests.push(form.get('sort'));
        const byId=new Map(folders.map(f=>[String(f.id),f]));
        folders=form.get('sort').split(',').map(id=>byId.get(id));
        return route.fulfill({json:{code:0,data:null}});
      }
      assert.ok(url.pathname.endsWith('/list-all'));
      return route.fulfill({json:{code:0,data:{count:folders.length,list:folders}}});
    });
    const page=await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/manager.html');
    await page.click('#connect');
    await page.waitForSelector('#folders .folder-row');
    const row=(list,id)=>page.locator('#'+list+' [data-folder-id="'+id+'"]');
    const order=()=>page.locator('#order-list .folder-row').evaluateAll(rows=>rows.map(r=>Number(r.dataset.folderId)));
    const drag=async(a,b,escape=false)=>{
      const start=await a.boundingBox(), end=await b.boundingBox();
      await page.mouse.move(start.x+start.width/2,start.y+start.height/2);
      await page.mouse.down();
      await page.mouse.move(end.x+end.width/2,end.y+end.height-8,{steps:6});
      if(escape) await page.keyboard.press('Escape');
      await page.mouse.up();
    };
    await drag(row('folders',2),row('folders',3));
    assert.equal(await page.locator('#folders input:checked').count(),2);
    const grip=row('folders',2).locator('.order-grip');
    if (output) await page.locator("#directory-panel").screenshot({path:path.join(output,'home-order.png')});
    await drag(grip,row('folders',4),true);
    assert.equal(await page.isVisible('#order-dialog'),false);
    await drag(grip,row('folders',4));
    await page.waitForSelector('#order-dialog');
    assert.deepEqual((await order()).slice(0,4),[1,4,2,3]);
    if (output) await page.locator('#order-dialog').screenshot({path:path.join(output,'order-dialog.png')});
    await page.click('#order-close');
    assert.deepEqual(requests,[]);
    await page.locator('#search').fill('新番');
    assert.equal(await page.locator('#folders .order-grip').count(),0);
    await page.click('#order-open');
    assert.equal((await order()).length,18);
    await page.click('#order-clear');
    await drag(row('order-list',1),row('order-list',3));
    assert.equal(await page.locator('#order-list input:checked').count(),2);
    await drag(row('order-list',2).locator('.order-grip'),row('order-list',4));
    assert.deepEqual((await order()).slice(0,4),[1,4,2,3]);
    await page.click('#order-reset');
    await page.click('#order-last');
    assert.deepEqual((await order()).slice(-2),[2,3]);
    await page.click('#order-save');
    await page.waitForSelector('#order-dialog',{state:'hidden'});
    assert.deepEqual(requests,[[1,...Array.from({length:15},(_,i)=>i+4),2,3].join(',')]);
    assert.equal(await page.locator('#folders .folder-row').last().getAttribute('data-folder-id'),'3');
    assert.equal(await page.locator('#order-open').evaluate(el=>Math.abs(el.offsetTop-document.getElementById('empty-open').offsetTop)<3),true);
    await page.setViewportSize({width:390,height:844});
    await page.click('#folders-open');
    await page.click('#empty-open');
    if (output) await page.locator('#empty-dialog').screenshot({path:path.join(output,'empty-mobile.png')});
    await page.click('#empty-close');
    await page.click('#order-open');
    if (output) await page.locator('#order-dialog').screenshot({path:path.join(output,'order-mobile.png')});
    await page.click('#order-first');
    folders.reverse();
    await page.click('#order-save');
    await page.waitForFunction(()=>document.querySelector('#order-close').textContent==='关闭');
    assert.match(await page.innerText('#order-note'),/已变化/);
    assert.equal(requests.length,1);
    assert.deepEqual(errors,[]);
    console.log('PASS order: home marquee, cancel, batch drop, default pinned, filtered preview, reset, mobile, one POST, stale order blocked');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
