import assert from 'node:assert/strict';
import { buildPlan } from '../extension/lib/planner.js';
import { executePlan } from '../extension/lib/runner.js';
import { MemoryClient, makeItem } from './memory-client.mjs';

const results = [];
for (const pageSize of [20, 100]) for (const mixed of [false, true]) {
  const items = Array.from({length:11606}, (_,i) =>
    makeItem(i+1, 10 + (mixed ? i%13 : Math.floor(i*13/11606))));
  const client = new MemoryClient(items, {pageSize});
  const plan = buildPlan(items, {group:false, keep:false});
  const result = await executePlan(client, plan, { previewAt: Date.now() });
  for (const [i, target] of result.created.entries()) {
    assert.deepEqual(client.data.get(target.id).items.map(x=>x.id),plan.chunks[i].items.map(x=>x.id));
  }
  assert.equal(result.verified,items.length);
  for (const source of plan.sources) assert.equal(client.data.get(source.id).items.length,0);
  if (result.buffer) assert.equal(client.data.get(result.buffer.id).items.length,0);
  results.push({pageSize,mixed,requests:client.requests,moves:result.moveRequests});
}
console.log(JSON.stringify(results,null,2));
