import test from 'node:test';
import assert from 'node:assert/strict';
import { BiliClient } from '../extension/lib/client.js';
const folder = {id:'12', title:'旧夹', count:0};
const info = {id:12, attr:2, title:'旧夹', media_count:0, mid:123};
function fixture(change={}, fail=false) {
  const calls=[];
  const client=new BiliClient({}, async()=>({uid:'123'}));
  client.request=async(path, options)=>{
    calls.push([path,options]);
    if (path==='folder/del' && fail) throw Error('timeout');
    return ({'folder/created/list-all':{list:[info]},'folder/info':info,
      'resource/list':{info,medias:null,has_more:false},...change})[path];
  };
  return {client,calls};
}
test('only a live empty, matching folder receives one delete',async()=>{
  const {client,calls}=fixture();
  assert.equal(await client.deleteIfEmpty(folder,'123'),true);
  assert.deepEqual(calls.map(c=>c[0]),['folder/created/list-all','folder/info','resource/list','folder/del']);
  assert.deepEqual(calls.at(-1)[1].form,{media_ids:'12'});
});
test('never infer empty from missing fields, stale counts or invalid records',async()=>{
  const page={info,medias:[],has_more:false};
  for(const change of [
    {'folder/created/list-all':{list:[]}}, {'folder/created/list-all':{list:[info,info]}},
    ...[1,undefined,null,false,'',-1].flatMap(media_count=>[
      {'folder/created/list-all':{list:[{...info,media_count}]}},
      {'folder/info':{...info,media_count}},
      {'resource/list':{...page,info:{...info,media_count}}}]),
    ...[{attr:0},{attr:1},{attr:undefined},{id:13},{mid:124},{mid:null},{title:'变化'},{is_default:1}].map(p=>({'folder/info':{...info,...p}})),
    ...[{medias:[{attr:9}]},{medias:undefined},{has_more:true},{has_more:undefined},{info:{...info,id:13}}]
      .map(p=>({'resource/list':{...page,...p}}))
  ]){
    const {client,calls}=fixture(change);
    assert.equal(await client.deleteIfEmpty(folder,'123'),false);
    assert.ok(!calls.some(([p])=>p==='folder/del'));
  }
});
test('block nonempty, default, unsafe IDs and ambiguous deletes',async()=>{
  for(const data of [{count:1},{title:'默认收藏夹'},{id:'12,13'}]){
    const {client,calls}=fixture();
    assert.equal(await client.deleteIfEmpty({...folder,...data},'123'),false);
    assert.equal(calls.length,0);
  }
  const {client,calls}=fixture({},true);
  await assert.rejects(client.deleteIfEmpty(folder,'123'),/timeout/);
  assert.equal(calls.filter(([p])=>p==='folder/del').length,1);
});
test('suspended tab cannot send a delayed delete using an old empty result', async () => {
  let posted = false;
  const queue = {
    read: action => action(),
    async request(url, init) {
      if (url.endsWith('/folder/del')) {
        const now = Date.now;
        try {
          Date.now = () => now() + 60_000;
          await init();
          posted = true;
        } finally { Date.now = now; }
      }
      if (url.includes('list-all')) return {list:[info]};
      if (url.includes('folder/info')) return info;
      return {info,medias:[],has_more:false};
    }
  };
  const client = new BiliClient(queue, async()=>({uid:'123'}));
  await assert.rejects(client.deleteIfEmpty(folder,'123'), /超时/);
  assert.equal(posted,false);
});
test('partial directory never proves deletion or permits a delete', async()=>{
  for (const extra of [{count:2},{has_more:true}]) {
    const {client,calls}=fixture({'folder/created/list-all':{list:[info],...extra}});
    assert.equal(await client.deleteIfEmpty(folder,'123'),false);
    assert.equal(calls.length,1);
  }
  const {deleteEmptyBatch}=await import('../extension/lib/empty-folders.js');
  const client={deleteIfEmpty:async()=>true,folders:async()=>[{id:'15'}]};
  const results=[];
  await assert.rejects(deleteEmptyBatch(client,'123',[folder,{id:'13'},{id:'15'}],[folder],(_,state)=>results.push(state)),/不完整/);
  assert.ok(!results.includes('已删除'));
});
