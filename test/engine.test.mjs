import { test } from 'node:test'; import assert from 'node:assert';
import { evaluate, toNearPolicy } from '../src/engine.mjs';
const policy = { frozen:false, actions:['transfer','swap'], assets:['nep141:wrap.near'],
  destinations:[{address:'vendor.near',confidential:true}], perTxLimitUsd:50,
  dailyBudgetUsd:100, reviewAboveUsd:25, minEvidence:2 };
const ok = { action:'transfer', asset:'nep141:wrap.near', destination:'vendor.near', amountUsd:10, evidenceIds:['e1','e2'] };
test('allow within policy', () => assert.equal(evaluate(ok,policy).decision,'ALLOW'));
test('review above threshold', () => assert.equal(evaluate({...ok,amountUsd:30},policy).decision,'REVIEW'));
test('block unknown destination', () => assert.equal(evaluate({...ok,destination:'evil.near'},policy).decision,'BLOCK'));
test('block duplicate evidence', () => assert.equal(evaluate({...ok,evidenceIds:['e1','e1']},policy).decision,'BLOCK'));
test('block cumulative budget split', () => assert.equal(evaluate(ok,policy,95).decision,'BLOCK'));
test('block frozen', () => assert.equal(evaluate(ok,{...policy,frozen:true}).decision,'BLOCK'));
test('no budget leaked', () => assert.ok(!JSON.stringify(evaluate(ok,policy)).includes('100')));
test('near policy confidential', () => assert.equal(toNearPolicy(policy).confidential,true));
