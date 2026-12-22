import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone, normalizeName, validClientIdentity } from './client-auth.mjs';

test('normaliza identidade da cliente',()=>{
  assert.equal(normalizePhone('(11) 99999-9999'),'11999999999');
  assert.equal(normalizeName('  Ana   Maria  '),'ana maria');
  assert.equal(validClientIdentity('Ana Maria','(11) 99999-9999'),true);
  assert.equal(validClientIdentity('A','11999999999'),false);
});
