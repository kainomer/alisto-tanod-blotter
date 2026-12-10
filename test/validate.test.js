import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { assertValid, parseId, validate } from '../src/utils/validate.js';
import { ValidationError } from '../src/utils/errors.js';

const schema = {
  name: { type: 'string', required: true, min: 3, max: 10, label: 'Name' },
  age: { type: 'int', min: 1, max: 120, label: 'Age' },
  sex: { type: 'enum', values: ['M', 'F'], label: 'Sex' },
  phone: { type: 'phone', label: 'Phone' },
  email: { type: 'email', label: 'Email' },
};

describe('validate', () => {
  test('returns clean data and drops fields not in the schema', () => {
    const { data, errors } = validate(schema, { name: '  Ana  ', age: '30', role: 'captain' });
    assert.deepEqual(errors, []);
    assert.equal(data.name, 'Ana');
    assert.equal(data.age, 30);
    assert.equal('role' in data, false);
  });
  test('reports every problem with its field name', () => {
    const { errors } = validate(schema, { age: 0, sex: 'X', email: 'not-an-email' });
    assert.deepEqual(errors.map((e) => e.field), ['name', 'age', 'sex', 'email']);
  });
  test('boundary: exact min and max lengths pass, one more fails', () => {
    assert.equal(validate(schema, { name: 'abc' }).errors.length, 0);
    assert.equal(validate(schema, { name: 'abcdefghij' }).errors.length, 0);
    assert.equal(validate(schema, { name: 'abcdefghijk' }).errors.length, 1);
  });
  test('normalizes PH mobile numbers and lowercases emails', () => {
    const { data } = validate(schema, { name: 'Ana', phone: '0917-123 4567', email: 'Ana@Example.COM' });
    assert.equal(data.phone, '09171234567');
    assert.equal(data.email, 'ana@example.com');
  });
  test('rejects a landline or short number as mobile', () => {
    assert.equal(validate(schema, { name: 'Ana', phone: '075-123-4567' }).errors[0].field, 'phone');
  });
});

describe('assertValid and parseId', () => {
  test('assertValid throws a 400 ValidationError with details', () => {
    assert.throws(
      () => assertValid(schema, {}),
      (err) => err instanceof ValidationError && err.status === 400 && err.details[0].field === 'name',
    );
  });
  test('parseId accepts positive integers only', () => {
    assert.equal(parseId('12'), 12);
    assert.throws(() => parseId('0'), ValidationError);
    assert.throws(() => parseId('abc'), ValidationError);
  });
});
