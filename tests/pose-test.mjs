import assert from 'node:assert/strict';
import {poseAt,motions,expressions} from '../public/mascot.js';
assert.equal(Object.keys(motions).length,13);assert.equal(expressions.length,16);
for(const [name,[duration]] of Object.entries(motions)){
 const initial=poseAt(name,0),final=poseAt(name,duration);
 for(let i=0;i<=120;i++){const pose=poseAt(name,duration*i/120);for(const v of Object.values(pose))if(typeof v==='number')assert(Number.isFinite(v));}
 for(const key of Object.keys(initial))if(typeof initial[key]==='number')assert(Math.abs(initial[key]-final[key])<1e-8,`${name}: ${key} loop endpoint`);
}
assert.equal(poseAt('blink',.98).l,'closed');assert.equal(poseAt('blink',.98).r,'closed');assert.equal(poseAt('taunt',1.5).l,'smile');console.log('13 pose tracks and endpoint/eyelid checks passed');
