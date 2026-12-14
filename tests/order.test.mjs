import test from 'node:test';
import assert from 'node:assert/strict';
import { moveGroup, saveOrder } from '../extension/lib/folder-order.js';
import { BiliClient } from '../extension/lib/client.js';
const list = ['1','2','3','4','5','6'].map(id=>({id,title:'同名',count:0,...(id==='1'?{fixed:true}:{})}));
const group = new Set(['4','2']);
const ids = rows=>rows.map(f=>f.id).join('');
const next = moveGroup(list,group,5);
test('disjoint group keeps source order, pins default and handles both ends',()=>{
  assert.equal(ids(next),'135246');
  assert.equal(ids(moveGroup(list,group,0)),'124356');
  assert.equal(ids(moveGroup(list,group,6)),'135624');
  assert.equal(ids(moveGroup(list,new Set(['1','3']),6)),'124563');
  assert.equal(ids(list),'123456');
});
test('all subsets and gaps preserve order within and outside selection',()=>{
  for(let i=0;i<64;i++) for(let j=0;j<=6;j++){
    const chosen = new Set(list.filter((_,k)=>k && (i & (1<<k))).map(f=>f.id));
    const result = moveGroup(list,chosen,j);
    assert.equal(result[0],list[0]);
    for(const member of [true,false]){
      const filter=f=>chosen.has(f.id)===member;
      assert.deepEqual(result.filter(filter), list.filter(filter));
    }
    assert.ok(ids(result).includes(ids(list.filter(f=>chosen.has(f.id)))));
  }
});
test('changed directory, invalid permutation and moving default never write',async()=>{
  let writes=0;
  for (const [actual,wanted] of [[next,next],[list.slice(1),next],[list,list.slice(1)],[list,[list[1],...list.slice(1)]],[list,list.slice().reverse()],[list.map(f=>({...f,title:'changed'})),next]]){
    await assert.rejects(saveOrder({folders:async()=>actual,sortFolders:async()=>writes++},'123',list,wanted));
  }
  assert.equal(writes,0);
});
test('lost response verifies by reading, never replaying',async()=>{
  for(const applied of [true,false]){
    let writes=0;
    const client={ folders:async()=>writes && applied?next:list,sortFolders:async()=>{writes++;throw Object.assign(Error('timeout'),{ambiguousWrite:true});} };
    if(applied) assert.deepEqual(await saveOrder(client,'123',list,next),next);
    else await assert.rejects(saveOrder(client,'123',list,next));
    assert.equal(writes,1);
  }
});
test('directory guards renamed defaults, incomplete and foreign lists',async()=>{
  const c=new BiliClient({},async()=>({uid:'123'}));
  const data=list.map(f=>({...f,attr:f.fixed?1:2,mid:123,media_count:0}));
  c.request=async()=>({list:data,count:data.length});
  const result=await c.folders('123',true);
  assert.equal(result[0].fixed,true);
  assert.equal(result[0].deletionBlocked,true);
  for(const change of [{count:7},{has_more:true},{list:[data[0],data[0]]},{list:[{...data[1],mid:124}]},{list:[{...data[1],attr:undefined}]}]){
    c.request=async()=>({list:data,...change});
    await assert.rejects(c.folders('123',true));
  }
});
