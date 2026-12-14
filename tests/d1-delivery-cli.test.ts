import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
test('manual delivery refuses freeze and staging before loading remote configuration',()=>{
 for(const flag of ['A5_WRITE_FREEZE','A5_STAGING']){
  const result=spawnSync(process.execPath,['--experimental-strip-types','scripts/process-lead-notifications.mjs','--send'],{cwd:new URL('..',import.meta.url),env:{NODE_ENV:'test',PATH:process.env.PATH,[flag]:'true'},encoding:'utf8',timeout:10000});
  assert.equal(result.status,1);assert.match(result.stderr,/Delivery is paused for migration or staging/);assert.doesNotMatch(result.stderr,/Missing operations|Unexpected A5 database|Explicit delivery configuration/);
 }
});
