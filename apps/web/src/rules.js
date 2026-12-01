// 서버 rules.js와 같은 스펙을 반영하세요. 보안 검증의 최종 책임은 서버에 있습니다.
// 005: 구독 입력 검증은 서버가 하고, 화면은 서버의 400 메시지를 보여 준다.
export const RELEASE = 'subcheck-007'
export const USER_CODE_RE = /^[A-Za-z0-9]{4,20}$/
export const CYCLE_LABEL = Object.freeze({ monthly: '월간', yearly: '연간' })
export const STATUS_LABEL = Object.freeze({ undecided: '미선택', keep: '유지', cancel: '해지', hold: '보류' })
// 006 N빵: 나눠 내는 인원(나 포함) 범위 — 서버 SUB_RULES.shareMin/shareMax와 같게
export const SHARE_MIN = 1
export const SHARE_MAX = 5
