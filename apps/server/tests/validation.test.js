import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RULES, validate } from '../rules.js'
test('입력 검증: 문자열·공백·경계·trim', () => {
  for (const x of [null,42,{},[], '   ']) assert.ok(validate(x).error)
  assert.equal(validate(' 가나 ').text,'가나')
  assert.ok(validate('a'.repeat(RULES.maxLength+1)).error)
  assert.equal(validate('a'.repeat(RULES.maxLength)).text.length,RULES.maxLength)
  assert.ok(validate('a'.repeat(RULES.minLength-1)).error)
})
import { validUserCode, validDate, validateSubscription } from '../rules.js'
test('구독 검증: 사용자 코드·날짜·이름·금액', () => {
  assert.ok(validUserCode('abcd1')); for (const x of ['abc','a'.repeat(21),'ab cd','한글코드',undefined]) assert.ok(!validUserCode(x))
  assert.ok(validDate('2028-02-29')); for (const x of ['2026-02-30','2026-13-01','2026-1-1',20260101]) assert.ok(!validDate(x))
  const ok = { name:' 넷플릭스 ', amount:17000, nextBillingDate:'2026-12-01' }
  assert.deepEqual(validateSubscription(ok).value, { name:'넷플릭스', amount:17000, billingCycle:'monthly', nextBillingDate:'2026-12-01', shareCount:1 })
  assert.equal(validateSubscription({ ...ok, shareCount:5 }).value.shareCount, 5)
  for (const shareCount of [0, 6, 11, 2.5, '3']) assert.ok(validateSubscription({ ...ok, shareCount }).error)
  assert.deepEqual(validateSubscription({ shareCount:3 }, true).value, { shareCount:3 })
  assert.equal(validateSubscription({ ...ok, shareCount:null }).value.shareCount, 1) // 빈 값은 혼자(1)
  for (const name of ['', '   ', 'a'.repeat(31)]) assert.ok(validateSubscription({ ...ok, name }).error)
  for (const amount of [0, -1, '1000', 1.5, 10000001]) assert.ok(validateSubscription({ ...ok, amount }).error)
  assert.ok(validateSubscription({ ...ok, billingCycle:'weekly' }).error)
  assert.ok(validateSubscription({}, true).error)
  assert.deepEqual(validateSubscription({ amount:5000 }, true).value, { amount:5000 })
})
