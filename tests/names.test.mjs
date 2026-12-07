import assert from 'node:assert/strict';
import { initials, fullName, shortName, avatarLetters } from '../app/names.js';

const ties = { id: 1, first_name: 'Ties', infix: null, last_name: 'Tester', nickname: 'carlo' };
const rob = { id: 2, first_name: 'Rob', infix: 'van', last_name: 'Stekel', nickname: 'Robnaldo' };
const tom = { id: 3, first_name: 'Tom', infix: 'van der', last_name: 'berg', nickname: null };

assert.equal(fullName(ties), 'Ties "carlo" T.');
assert.equal(fullName(rob), 'Rob "Robnaldo" vS.');
assert.equal(fullName(tom), 'Tom vdB.', 'meerdere tussenvoegselwoorden, achternaam-initiaal altijd hoofdletter');
assert.equal(fullName({ ...ties, nickname: '  ' }), 'Ties T.', 'lege bijnaam telt niet');
assert.equal(fullName({ first_name: 'Gast 1', role: 'gast' }), 'Gast 1', 'gast zonder achternaam');
assert.equal(initials(' ', ''), '');

assert.equal(shortName(ties, [ties, rob]), 'Ties', 'krappe plek: bijnaam valt weg');
assert.equal(shortName(tom, [tom]), 'Tom', 'zonder bijnaam: voornaam');
const tom2 = { id: 4, first_name: 'Tom', infix: null, last_name: 'Klaver', nickname: null };
assert.equal(shortName(tom, [tom, tom2]), 'Tom vdB.', 'dubbele korte naam: initialen erachter');
assert.equal(shortName(tom2, [tom, tom2]), 'Tom K.');
assert.equal(shortName({ ...tom2, nickname: 'Klavertje' }, [tom, { ...tom2, nickname: 'Klavertje' }]), 'Tom K.', 'bijnaam voorkomt dubbele voornaam niet');

assert.equal(avatarLetters(rob), 'RS');
assert.equal(avatarLetters({ first_name: 'Gast 1' }), 'G1');
console.log('names.test: alles goed');
