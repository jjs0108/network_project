import { useEffect, useRef, useState } from 'react'
import { API_URL } from './api.js'
import { RELEASE, USER_CODE_RE, CYCLE_LABEL, STATUS_LABEL, SHARE_MIN, SHARE_MAX } from './rules.js'
import StatusBar from './StatusBar.jsx'

// 사용자 코드만 브라우저에 기억한다(다시 입력하지 않게). 구독 데이터는 모두 서버·DB에 저장한다.
const CODE_KEY = 'subcheck.userCode'
const readCode = () => { try { return localStorage.getItem(CODE_KEY) || '' } catch { return '' } }
const writeCode = (c) => { try { c ? localStorage.setItem(CODE_KEY, c) : localStorage.removeItem(CODE_KEY) } catch { /* 저장 못 해도 동작 */ } }

const EMPTY = { name: '', amount: '', billingCycle: 'monthly', nextBillingDate: '', shareCount: 1 }

// 오늘(이 기기 날짜) 기준 결제일까지 남은 날
function daysLeft(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const now = new Date()
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000)
}
const dLabel = (n) => (n === 0 ? 'D-DAY' : n > 0 ? `D-${n}` : `${-n}일 지남`)
const urgency = (n) => (n < 0 ? 'past' : n <= 3 ? 'hot' : n <= 7 ? 'warm' : 'calm')
const won = (n) => `${Number(n).toLocaleString('ko-KR')}원`
// 006 N빵: 1인당 금액 = 전체 ÷ 인원, 원 단위 올림
const perPerson = (s) => Math.ceil(s.amount / (s.shareCount || 1))
const shareText = (s) => (s.shareCount > 1 ? `👥 ${s.shareCount}명이서 · 1인당 ${won(perPerson(s))}` : '')
const prettyDate = (s) => { const [, m, d] = s.split('-').map(Number); const w = '일월화수목금토'[new Date(s + 'T00:00:00').getDay()]; return `${m}월 ${d}일 (${w})` }
// 서비스 이름으로 아이콘 색을 고정한다
const HUES = [212, 262, 330, 18, 152, 190, 42, 286]
const hueOf = (name) => HUES[[...name].reduce((a, c) => a + c.codePointAt(0), 0) % HUES.length]

export default function App() {
  const [code, setCode] = useState(readCode)
  return (
    <>
      {code ? (
        <Subscriptions code={code} onLogout={() => { writeCode(''); setCode('') }} />
      ) : (
        <>
          <TopBar />
          <main className="app"><CodeGate onEnter={(c) => { writeCode(c); setCode(c) }} /><Release /></main>
        </>
      )}
      <StatusBar />
    </>
  )
}

const Release = () => <p className="release">NETWORK SERVICE LAB / {RELEASE}</p>

function TopBar({ children }) {
  return (
    <header className="topbar">
      <div className="brand"><span className="logo">✓</span> 구독 체크</div>
      {children && <div className="who">{children}</div>}
    </header>
  )
}

function CodeGate({ onEnter }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  function submit(e) {
    e.preventDefault()
    const c = value.trim()
    if (!USER_CODE_RE.test(c)) return setError('사용자 코드는 영문·숫자 4~20자로 입력하세요')
    onEnter(c)
  }
  return (
    <section className="hero">
      <h1>결제되기 전에,<br />계속 쓸지 정하세요</h1>
      <p className="lead">잘 안 쓰는 구독이 조용히 결제되고 있지 않나요? 결제일과 금액을 등록하면 결제 3일 전에 알려 드려요.</p>
      <ol className="steps">
        <li><span>1</span><div><strong>구독 등록</strong><p>결제 내역을 보고 결제일·금액 입력</p></div></li>
        <li><span>2</span><div><strong>결제 전 알림</strong><p>결제 3일 전부터 화면에 알림</p></div></li>
        <li><span>3</span><div><strong>유지 · 해지 · 보류</strong><p>보류하면 결제 하루 전에 한 번 더</p></div></li>
      </ol>
      <form onSubmit={submit} className="gate">
        <input aria-label="사용자 코드" value={value} onChange={(e) => { setValue(e.target.value); setError('') }} placeholder="사용자 코드 (영문·숫자 4~20자)" autoFocus />
        <button className="primary">시작하기</button>
      </form>
      {error && <p role="alert" className="error">{error}</p>}
      <p className="fine">로그인 대신 <strong>사용자 코드</strong>로 목록을 구분해요. 같은 코드를 입력하면 다른 브라우저·기기에서도 같은 목록이 보여요. 비밀번호가 없으니 개인정보·결제수단은 넣지 마세요.</p>
    </section>
  )
}

function Subscriptions({ code, onLogout }) {
  const [subs, setSubs] = useState([])
  const [due, setDue] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [editId, setEditId] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [bellOpen, setBellOpen] = useState(false)
  const bellRef = useRef()
  const seen = useRef(new Set())
  const autoOpened = useRef(false)
  const toastTimer = useRef()

  async function request(path, options = {}) {
    if (!API_URL) throw Error('서버 주소가 없습니다. VITE_API_URL을 설정하고 다시 배포하세요')
    const headers = { 'X-User-Code': code, ...(options.body ? { 'Content-Type': 'application/json' } : {}) }
    const r = await fetch(API_URL + path, { ...options, headers, signal: AbortSignal.timeout(90000) })
    if (r.status === 204) return null
    const b = await r.json().catch(() => null)
    if (!r.ok || !b) throw Error(b?.error || `응답 오류 ${r.status}`)
    return b
  }

  async function load() {
    try {
      const [list, d] = await Promise.all([request('/api/subscriptions'), request('/api/subscriptions/due')])
      setSubs(list.subscriptions)
      setDue(d.subscriptions)
      setLoaded(true)
      // 접속 직후 첫 조회에서 알림이 있으면 창을 한 번만 자동으로 연다
      if (!autoOpened.current) {
        autoOpened.current = true
        if (d.subscriptions.length) setBellOpen(true)
      }
    } catch (e) { setError(e.message); setLoaded(true) }
  }
  useEffect(() => { load() }, [code]) // eslint-disable-line react-hooks/exhaustive-deps

  // 종을 눌러 알림 창을 연 순간을 "알림 확인 시각"으로 서버에 기록한다 (서버는 처음 한 번만 저장)
  useEffect(() => {
    if (!bellOpen) return
    for (const s of due) {
      if (seen.current.has(s.id)) continue
      seen.current.add(s.id)
      request(`/api/subscriptions/${s.id}/seen`, { method: 'POST' }).catch(() => seen.current.delete(s.id))
    }
  }, [bellOpen, due]) // eslint-disable-line react-hooks/exhaustive-deps

  // 알림 창 바깥을 누르거나 Esc를 누르면 닫는다
  useEffect(() => {
    if (!bellOpen) return
    const onDown = (e) => { if (!bellRef.current?.contains(e.target)) setBellOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') setBellOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [bellOpen])

  function showToast(text) {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 2800)
  }

  async function run(fn, okText) {
    setBusy(true); setError('')
    try { await fn(); if (okText) showToast(okText); await load(); return true }
    catch (e) { setError(e.message); return false }
    finally { setBusy(false) }
  }

  function closeForm() { setForm(EMPTY); setEditId(null); setFormOpen(false); setError('') }

  function save(e) {
    e.preventDefault()
    // 검증은 서버가 한다. 서버의 400 메시지를 그대로 보여 준다.
    const amount = form.amount.trim() === '' ? null : Number(form.amount)
    const body = JSON.stringify({ name: form.name, amount, billingCycle: form.billingCycle, nextBillingDate: form.nextBillingDate, shareCount: form.shareCount })
    run(async () => {
      if (editId) await request(`/api/subscriptions/${editId}`, { method: 'PATCH', body })
      else await request('/api/subscriptions', { method: 'POST', body })
      closeForm()
    }, editId ? '수정했어요' : '구독을 등록했어요')
  }

  function startEdit(s) {
    setEditId(s.id)
    setForm({ name: s.name, amount: String(s.amount), billingCycle: s.billingCycle, nextBillingDate: s.nextBillingDate, shareCount: s.shareCount || 1 })
    setFormOpen(true); setError('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function remove(s) {
    if (!confirm(`'${s.name}' 구독을 삭제할까요?`)) return
    run(() => request(`/api/subscriptions/${s.id}`, { method: 'DELETE' }), '삭제했어요')
  }

  function rollover(s) {
    run(async () => {
      const r = await request(`/api/subscriptions/${s.id}/rollover`, { method: 'POST' })
      showToast(`다음 결제일을 ${prettyDate(r.subscription.nextBillingDate)}로 넘겼어요`)
    })
  }

  function decide(s, status) {
    if (s.status === status) return
    const msg = { keep: '유지로 정했어요', cancel: '해지로 정했어요. 실제 서비스에서도 해지를 완료하세요', hold: '보류했어요. 결제 하루 전에 다시 알려 드릴게요' }[status]
    run(() => request(`/api/subscriptions/${s.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }), msg)
  }

  return (
    <>
      <TopBar>
        <div className="bell-wrap" ref={bellRef}>
          <button type="button" className={`bell ${bellOpen ? 'on' : ''}`} aria-label={`알림 ${due.length}개`} aria-expanded={bellOpen} onClick={() => setBellOpen((o) => !o)}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
            {due.length > 0 && <span className="bell-count">{due.length}</span>}
          </button>
          {bellOpen && (
            <section className="bell-panel" aria-label="결제 임박 알림">
              <div className="bell-head"><h2>결제 전 알림</h2><span className="muted">{due.length}개</span></div>
              {due.length ? (
                <div className="bell-list">
                  {due.map((s) => {
                    const remind = s.status === 'hold'
                    const n = daysLeft(s.nextBillingDate)
                    return (
                      <article key={s.id} className="alert">
                        <div className="alert-top">
                          <span className="avatar sm" style={{ '--h': hueOf(s.name) }}>{[...s.name][0]}</span>
                          <p className="alert-title">{s.name}<span className="meta"> {won(s.amount)} / {CYCLE_LABEL[s.billingCycle]}</span>{s.shareCount > 1 && <span className="share">{shareText(s)}</span>}</p>
                          <span className={`dday ${urgency(n)}`}>{dLabel(n)}</span>
                        </div>
                        <p className="hint">{remind ? '⏰ 보류했던 구독의 재알림이에요. 이번엔 유지 또는 해지를 골라 주세요.' : `${prettyDate(s.nextBillingDate)} 결제 예정이에요. 최근에 얼마나 썼는지 떠올려 보고 골라 주세요.`}</p>
                        <div className="actions">
                          <button disabled={busy} className="keep" onClick={() => decide(s, 'keep')}>유지</button>
                          <button disabled={busy} className="cancel" onClick={() => decide(s, 'cancel')}>해지</button>
                          {!remind && s.remindCount < 1 && <button disabled={busy} className="hold" onClick={() => decide(s, 'hold')}>보류</button>}
                        </div>
                      </article>
                    )
                  })}
                </div>
              ) : (
                <p className="bell-empty">지금 확인할 알림이 없어요.<br /><span className="muted">결제 3일 전부터 여기에 알려 드려요.</span></p>
              )}
            </section>
          )}
        </div>
        <span className="chip">👤 {code}</span>
        <button type="button" className="link" onClick={onLogout}>코드 바꾸기</button>
      </TopBar>
      <main className="app">
      {error && <p role="alert" className="error banner">⚠️ {error}</p>}

      {formOpen ? (
        <section className="card form-card">
          <div className="card-head">
            <h2>{editId ? '구독 수정' : '새 구독 등록'}</h2>
            <button type="button" className="icon" aria-label="닫기" onClick={closeForm}>✕</button>
          </div>
          <form onSubmit={save} className="subform">
            <label className="full">서비스 이름<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="예: 넷플릭스" autoFocus /></label>
            <label>결제 금액(원)<input type="number" inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="17000" /></label>
            <label>결제 주기
              <div className="seg">
                {['monthly', 'yearly'].map((c) => (
                  <button type="button" key={c} className={form.billingCycle === c ? 'on' : ''} onClick={() => setForm({ ...form, billingCycle: c })}>{CYCLE_LABEL[c]}</button>
                ))}
              </div>
            </label>
            <label>다음 결제일<input type="date" value={form.nextBillingDate} onChange={(e) => setForm({ ...form, nextBillingDate: e.target.value })} /></label>
            <label>나눠 내는 인원 (나 포함)
              <div className="stepper">
                <button type="button" aria-label="인원 줄이기" disabled={form.shareCount <= SHARE_MIN} onClick={() => setForm({ ...form, shareCount: form.shareCount - 1 })}>−</button>
                <span>{form.shareCount === 1 ? '혼자' : `${form.shareCount}명`}</span>
                <button type="button" aria-label="인원 늘리기" disabled={form.shareCount >= SHARE_MAX} onClick={() => setForm({ ...form, shareCount: form.shareCount + 1 })}>＋</button>
              </div>
            </label>
            {form.shareCount > 1 && Number(form.amount) > 0 && <p className="share-preview full">N빵하면 1인당 <strong>{won(Math.ceil(Number(form.amount) / form.shareCount))}</strong> 이에요 (전체 금액 ÷ {form.shareCount}명, 원 단위 올림)</p>}
            {editId && <p className="hint full">결제일을 바꾸면 유지·해지·보류 선택이 처음 상태로 돌아가요.</p>}
            <div className="actions full">
              <button disabled={busy} className="primary">{busy ? '저장 중…' : editId ? '수정 저장' : '등록하기'}</button>
              <button type="button" className="ghost" onClick={closeForm}>취소</button>
            </div>
          </form>
        </section>
      ) : (
        <button type="button" className="add-btn" onClick={() => { setFormOpen(true); setError('') }}>＋ 구독 추가</button>
      )}

      <div className="list-head">
        <h2>내 구독</h2>
        <button type="button" className="link" onClick={load}>↻ 새로고침</button>
      </div>
      {subs.length ? (
        <ul className="subs">
          {subs.map((s) => {
            const n = daysLeft(s.nextBillingDate)
            return (
              <li key={s.id} className={`sub ${s.status}`}>
                <span className="avatar" style={{ '--h': hueOf(s.name) }}>{[...s.name][0]}</span>
                <div className="sub-main">
                  <p className="sub-title">{s.name} <span className={`badge ${s.status}`}>{STATUS_LABEL[s.status]}</span></p>
                  <p className="meta">{won(s.amount)} · {CYCLE_LABEL[s.billingCycle]} · {prettyDate(s.nextBillingDate)}{s.status === 'hold' && s.remindOn ? ` · 재알림 ${prettyDate(s.remindOn)}` : ''}</p>
                  {s.shareCount > 1 && <p className="share">{shareText(s)}</p>}
                </div>
                <span className={`dday ${urgency(n)}`}>{dLabel(n)}</span>
                {n < 0 && s.status !== 'cancel' && (
                  <div className="past">
                    <span>결제일이 지났어요. 결제됐다면 다음 결제일로 넘겨야 다음 알림을 받을 수 있어요.</span>
                    <button disabled={busy} onClick={() => rollover(s)}>다음 결제일로 넘기기</button>
                  </div>
                )}
                <div className="choice" role="group" aria-label="유지·해지·보류 선택">
                  {['keep', 'cancel', 'hold'].map((st) => {
                    const holdUsed = st === 'hold' && s.status !== 'hold' && s.remindCount >= 1
                    return (
                      <button key={st} type="button" className={`${st} ${s.status === st ? 'on' : ''}`} aria-pressed={s.status === st}
                        disabled={busy || holdUsed} title={holdUsed ? '재알림은 한 번뿐이라 다시 보류할 수 없어요' : undefined}
                        onClick={() => decide(s, st)}>{STATUS_LABEL[st]}</button>
                    )
                  })}
                </div>
                <div className="sub-actions">
                  <button className="ghost" disabled={busy} onClick={() => startEdit(s)}>수정</button>
                  <button className="ghost danger-text" disabled={busy} onClick={() => remove(s)}>삭제</button>
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="empty">
          {loaded ? <><p className="empty-icon">🗂️</p><p>아직 등록한 구독이 없어요.</p><p className="muted">결제 내역을 보고 첫 구독을 추가해 보세요.</p></> : <p>불러오는 중…</p>}
        </div>
      )}

      <Release />
      </main>
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  )
}
