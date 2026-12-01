// M13: maxLength를 20으로. M17: minLength를 2로. 먼저 스펙을 읽으세요.
export const RULES = Object.freeze({ minLength: 1, maxLength: 200 })
export const RELEASE = 'subcheck-007'
export function validate(body) {
  if (typeof body !== 'string') return { error: 'body는 문자열이어야 합니다' }
  const text = body.trim()
  if (text.length < RULES.minLength || text.length > RULES.maxLength) return { error: `공백 제거 후 ${RULES.minLength}~${RULES.maxLength}자로 입력하세요` }
  return { text }
}

// 005 구독: 스펙 _docs/tasks/005-server-db/spec.md 3절 규칙
export const SUB_RULES = Object.freeze({ nameMax: 30, amountMin: 1, amountMax: 10000000, cycles: ['monthly', 'yearly'], statuses: ['keep', 'cancel', 'hold'], dueDays: 3, shareMin: 1, shareMax: 5 })
export function validUserCode(code) { return typeof code === 'string' && /^[A-Za-z0-9]{4,20}$/.test(code) }
export function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
}
// partial=true면 수정(PATCH): 보낸 칸만 검사하고 최소 1칸은 있어야 한다
export function validateSubscription(b, partial = false) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: '요청 본문이 필요합니다' }
  const out = {}
  if (!partial || b.name !== undefined) {
    if (typeof b.name !== 'string') return { error: '서비스 이름을 입력하세요' }
    const name = b.name.trim()
    if (name.length < 1 || name.length > SUB_RULES.nameMax) return { error: `서비스 이름은 공백 제거 후 1~${SUB_RULES.nameMax}자로 입력하세요` }
    out.name = name
  }
  if (!partial || b.amount !== undefined) {
    if (!Number.isInteger(b.amount) || b.amount < SUB_RULES.amountMin || b.amount > SUB_RULES.amountMax) return { error: `금액은 ${SUB_RULES.amountMin.toLocaleString()}~${SUB_RULES.amountMax.toLocaleString()}원 사이의 정수로 입력하세요` }
    out.amount = b.amount
  }
  if (b.billingCycle !== undefined || !partial) {
    const c = b.billingCycle ?? 'monthly'
    if (!SUB_RULES.cycles.includes(c)) return { error: '결제 주기는 monthly 또는 yearly여야 합니다' }
    out.billingCycle = c
  }
  if (!partial || b.nextBillingDate !== undefined) {
    if (!validDate(b.nextBillingDate)) return { error: '다음 결제일은 실제 있는 날짜(YYYY-MM-DD)로 입력하세요' }
    out.nextBillingDate = b.nextBillingDate
  }
  // 006 N빵: 나눠 내는 인원(나 포함). 등록할 때 없으면 1
  if (b.shareCount !== undefined || !partial) {
    const n = b.shareCount ?? 1
    if (!Number.isInteger(n) || n < SUB_RULES.shareMin || n > SUB_RULES.shareMax) return { error: `나눠 내는 인원은 ${SUB_RULES.shareMin}~${SUB_RULES.shareMax}명 사이의 정수로 입력하세요` }
    out.shareCount = n
  }
  if (partial && !Object.keys(out).length) return { error: '수정할 항목(name, amount, billingCycle, nextBillingDate, shareCount)을 보내세요' }
  return { value: out }
}
