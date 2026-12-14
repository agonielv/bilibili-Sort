const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const requireBrowser = process.env.BROWSER_TOOLS_DIR ? createRequire(path.join(path.resolve(process.env.BROWSER_TOOLS_DIR), 'package.json')) : require;
const { chromium } = requireBrowser('playwright');

const origin = 'https://bfo.test';
const root = path.resolve(__dirname, '../extension');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
  try {
    for (const mode of ['empty', 'success', 'unknown', 'rejected', 'limited', 'refresh-failed', 'account-changed']) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const saved = new Map(), writes = [], errors = [];
      const folders = [
        { id: 10, title: '电影', items: [{ id: 1 }, { id: 2, attr: 9 }] },
        { id: 11, title: '纪录片', items: [{ id: 3, attr: 9 }] },
        { id: 12, title: '动画', items: [] },
        { id: 13, title: '电影', items: [{ id: 4, attr: 9 }] }
      ];
      if (mode === 'empty') folders.push({id:14,title:'默认收藏夹',items:[]},{id:15,title:'动画',items:[]},{id:16,title:'电影',items:[]},...Array.from({length:10},(_,i)=>({id:20+i,title:'旧夹'+i,items:[]})));
      let uid = '123', resourceReads = 0, releaseWrite;
      const writeGate = new Promise(resolve => { releaseWrite = resolve; });
      await context.exposeBinding('mockExtension', (_source, action, value) => {
        if (action === 'get') return { [value]: saved.get(value) };
        if (action === 'set') for (const [key, item] of Object.entries(value)) saved.set(key, item);
        if (action === 'cookie') return { value: value.name === 'DedeUserID' ? uid : 'mock-only' };
        if (action === 'message') return { ok: true };
      });
      await context.addInitScript(() => {
        let now = Date.now();
        Date.now = () => now;
        window.advanceClock = () => { now += 1500; };
        window.chrome = {
          storage: { local: { get: key => mockExtension('get', key), set: value => mockExtension('set', value) } },
          cookies: { get: value => mockExtension('cookie', value), onChanged: { addListener() {} } },
          runtime: { sendMessage: value => mockExtension('message', value) }
        };
      });
      await context.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin === origin) {
          const file = path.join(root, url.pathname.slice(1));
          assert(file.startsWith(root + path.sep));
          return route.fulfill({ contentType: file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html', body: fs.readFileSync(file) });
        }
        assert.equal(url.origin, 'https://api.bilibili.com');
        await req.frame().evaluate(() => window.advanceClock());
        const reply = (data, code = 0) => route.fulfill({ json: { code, data } });
        if (url.pathname.endsWith('/list-all')) {
          if (mode === 'refresh-failed' && writes.length) return reply(null, -403);
          return reply({ list: folders.map(({ items, ...folder }) => ({ ...folder, attr:2, media_count: items.length })) });
        }
        if (mode === 'empty') {
          const id = Number(url.searchParams.get('media_id'));
          const info = { id, attr:2, mid:123, title:'动画', media_count:0 };
          if (url.pathname.endsWith('/folder/info')) return reply(info);
          if (url.pathname.endsWith('/resource/list')) return reply({info,has_more:false,medias:id===15?[{attr:9}]:null});
          assert.equal(url.pathname,'/x/v3/fav/folder/del');
          assert.equal(req.method(),'POST');
          assert.deepEqual(Object.fromEntries(new URLSearchParams(req.postData())),{media_ids:'12',csrf:'mock-only'});
          writes.push(12);
          folders.splice(folders.findIndex(f=>f.id===12),1);
          return reply(null);
        }
        if (url.pathname.endsWith('/resource/list')) {
          resourceReads++;
          const folder = folders.find(folder => folder.id === Number(url.searchParams.get('media_id')));
          return reply({ info: { media_count: folder.items.length }, has_more: false, medias: folder.items.map(item => ({ type: 2, title: '视频', ...item })) });
        }
        assert.equal(url.pathname, '/x/v3/fav/resource/clean');
        assert.equal(req.method(), 'POST');
        const form = new URLSearchParams(req.postData());
        const id = Number(form.get('media_id'));
        assert.deepEqual(Object.fromEntries(form), { media_id: String(id), csrf: 'mock-only' });
        writes.push(id);
        if (mode === 'success' && id === 10) await writeGate;
        if (id === 11 && mode === 'rejected') return reply(null, -403);
        if (id === 11 && mode === 'limited') return reply(null, -352);
        const folder = folders.find(folder => folder.id === id);
        folder.items = folder.items.filter(item => item.attr !== 9);
        if (id === 11 && mode === 'unknown') return route.abort('failed');
        return reply(null);
      });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/manager.html');
      assert.equal(await page.locator('#clean-invalid').isDisabled({ timeout: 5000 }), true);
      await page.locator('#connect').click();
      await page.locator('#folders-open').click();
      if (mode === 'empty') {
        await page.click('#empty-open');
        assert.equal(await page.locator('#empty-list input').count(),13);
        const all = page.locator('#empty-all');
        assert.equal(await all.count(),1);
        await all.click();
        assert.equal(await page.locator('#empty-list input:checked').count(),13);
        assert.equal(await page.innerText('#empty-confirm'),'确认删除 13 个');
        await page.uncheck('#empty-list input[value="29"]');
        assert.equal(await all.evaluate(el=>el.indeterminate),true);
        await all.click();
        assert.equal(await page.locator('#empty-list input:checked').count(),13);
        await all.click();
        assert.equal(await page.locator('#empty-list input:checked').count(),0);
        assert.deepEqual(writes,[]);
        assert.equal(await page.locator('#empty-confirm').isDisabled(),true);
        await page.check('#empty-list input[value="12"]');
        await page.click('#empty-close');
        assert.deepEqual(writes,[]);
        // A different tab saved a task after the directory was loaded.
        saved.set('resume:123',{id:'pending'});
        await page.click('#empty-open');
        await page.check('#empty-list input[value="12"]');
        await page.click('#empty-confirm');
        await page.waitForFunction(()=>document.querySelector('#empty-close').textContent==='关闭');
        assert.match(await page.innerText('#empty-summary'),/未完成的整理/);
        assert.deepEqual(writes,[]);
        await page.click('#empty-close');
        saved.delete('resume:123');
        await page.click('#empty-open');
        assert.equal(await page.locator('#empty-list input:checked').count(),0);
        assert.equal(await all.isChecked(),false);
        await page.check('#empty-list input[value="12"]');
        await page.check('#empty-list input[value="15"]');
        await page.click('#empty-confirm');
        await page.waitForFunction(()=>document.querySelector('#empty-close').textContent==='关闭');
        assert.equal(await all.isDisabled(),true);
        assert.match(await page.innerText('#empty-summary'),/确认删除 1 \/ 2/);
        assert.match(await page.innerText('#empty-list'),/跳过/);
        await page.click('#empty-close');
        assert.equal(await page.locator('[data-folder-id="12"]').count(),0);
        assert.deepEqual(writes,[12]);
        assert.deepEqual(errors,[]);
        await context.close();
        console.log('PASS empty folder: independent selection, cancel, defaults, CSRF, stale empty with invalid video, refresh');
        continue;
      }
      if (mode === 'success') {
        assert.match(await page.locator('[data-folder-id="10"] .folder-state').innerText(), /ID 10/);
        await page.locator('#sort-folders').selectOption('asc');
        assert.equal(await page.locator('.folder-row').first().getAttribute('data-folder-id'), '12');
        await page.locator('#sort-folders').selectOption('desc');
        assert.equal(await page.locator('.folder-row').first().getAttribute('data-folder-id'), '10');
        await page.locator('#nonempty').click();
        assert.equal(await page.locator('.folder-row input:checked').count(),3);
        assert.equal(await page.locator('[data-folder-id="12"] input').isChecked(),false);
        await page.locator('[data-folder-id="13"] input').uncheck();
        await page.locator('#sort-folders').selectOption('default');
      }
      for (const id of [10, 11, 12]) await page.locator(`[data-folder-id="${id}"] input`).check();
      await page.locator('#search').fill('电影');
      await page.locator('[data-close="directory-dialog"]').click();
      await page.locator('#generate').click();
      await page.locator('#review').waitFor({ state: 'visible' });

      const previewReads = resourceReads;
      if (mode === 'success') {
        await page.locator('#folders-open').click();
        assert.match(await page.locator('[data-folder-id="10"] .folder-state').innerText(), /失效 1/);
        await page.locator('[data-close="directory-dialog"]').click();
      }
      await page.locator('#clean-invalid').click();
      const dialog = page.locator('#cleanup-dialog');
      await dialog.waitFor();
      if (!writes.length) assert.match(await dialog.locator('li small').first().innerText(), /ID 10.*2 条.*失效 1/);
      if (mode === 'success' && process.env.BROWSER_ARTIFACTS_DIR) await dialog.screenshot({ path:path.join(process.env.BROWSER_ARTIFACTS_DIR,'clean-mobile.png') });
      assert.deepEqual(await dialog.locator('li span:first-child').allTextContents(), ['电影', '纪录片', '动画']);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#review').isEnabled(), true);
      assert.deepEqual(writes, []);

      await page.locator('#clean-invalid').click();
      if (mode === 'account-changed') uid = '456';
      await page.locator('#cleanup-confirm').click();
      if (mode === 'success') {
        try {
          await page.waitForFunction(() => document.querySelector('#cleanup-summary').textContent.includes('正在清理“电影”'));
          await page.keyboard.press('Escape');
          assert.equal(await dialog.isVisible(), true);
          assert.equal(await page.locator('#cleanup-close').isDisabled(), true);
          assert.equal(await page.locator('#generate').isDisabled(), true);
        } finally { releaseWrite(); }
      }
      await page.waitForFunction(() => document.querySelector('#cleanup-close').textContent === '关闭');
      assert.equal(await page.locator('#cleanup-confirm').isVisible(), false);
      const message = await page.locator('#cleanup-summary').innerText();
      const states = await dialog.locator('li span:last-child').allTextContents();
      if (mode === 'account-changed') {
        assert.deepEqual(writes, []);
        assert.match(message, /账号/);
      } else if (['success', 'refresh-failed'].includes(mode)) {
        assert.deepEqual(writes, [10, 11, 12]);
        assert.deepEqual(states, ['清理成功', '清理成功', '清理成功']);
        assert.match(message, mode === 'success' ? /已清理 3 个/ : /目录刷新失败/);
      } else {
        assert.deepEqual(writes, [10, 11]);
        assert.deepEqual(states, ['清理成功', mode === 'unknown' ? '结果待核对' : '清理失败', '未执行']);
      }
      if (mode === 'unknown') {
        assert.match(await dialog.locator('li small').first().innerText(), /2 → 1/);
        await page.locator('#recheck').click();
        await page.waitForFunction(() => document.querySelector('#cleanup-summary').textContent.includes('重新核对'));
        assert.deepEqual(writes,[10,11]);
      }
      await page.locator('#cleanup-close').click();
      if (mode !== 'account-changed') {
        assert.equal(await page.locator('#review').isVisible(), false);
        assert.deepEqual(folders[0].items.map(item => item.id), [1]);
        assert.deepEqual(folders[3].items.map(item => item.id), [4]);
      }
      if (mode === 'limited') assert.equal(await page.locator('#clean-invalid').isDisabled(), true);
      assert.equal(resourceReads, previewReads, 'Cleanup should not scan video pages');
      if (mode === 'success') {
        await page.locator('#folders-open').click();
        assert.equal(await page.locator('[data-folder-id="10"] .folder-count').innerText(), '1');
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('PASS selected-folder cleanup: scope across filters, cancellation, stale preview, official endpoint and CSRF, valid and unselected videos, partial stop, rate limit, refresh failure, account mismatch, and mobile layout.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
