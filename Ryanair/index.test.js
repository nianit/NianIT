// Run: node index.test.js
const assert = require('assert'), fs = require('fs'), vm = require('vm');
const code = fs.readFileSync(`${__dirname}/index.html`, 'utf8').match(/<script>([\s\S]*)<\/script>/)[1];
const element = () => ({ nextElementSibling: {} });
const elements = {};
const context = { document: { getElementById: id => elements[id] ??= element() } };
vm.runInNewContext(`${code}
fares = {
  out: new Map([['2027-03-27', { price: 100 }], ['2027-03-29', { price: 50 }]]),
  home: new Map([['2027-03-30', { price: 90 }], ['2027-04-01', { price: 200 }], ['2027-04-09', { price: 1 }]])
};
range = { min: 2, max: 4 };
sel = {};
const list = () => trips().map(t => [t.out, t.home, t.sum].join(' ')).join('|');
result = [list()];
sel = { out: '2027-03-29' };
result.push(list());`, context);
// Spans the switch to summer time; 9 April is cheapest but outside the trip length.
assert.deepStrictEqual([...context.result], [
  '2027-03-27 2027-03-30 190|2027-03-29 2027-04-01 250',
  '2027-03-29 2027-04-01 250'
]);
console.log('ok');
