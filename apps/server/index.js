import express from 'express'
import { makePool, dbInfo, dbError } from './db.js'
import { RULES, RELEASE, validate, SUB_RULES, validUserCode, validateSubscription } from './rules.js'
const app = express()
const pool = makePool()
const info = dbInfo()
const PORT = Number(process.env.PORT || 3000)
const origins = (process.env.ALLOWED_ORIGIN || 'http://localhost:5173').split(',').map(x => x.trim().replace(/\/+$/, ''))
const startedAt = new Date().toISOString()
app.disable('x-powered-by')
app.use((req,res,next) => {
  res.set('Cache-Control','no-store')
  if (['/health','/db-check'].includes(req.path)) res.set('Access-Control-Allow-Origin','*')
  else if (origins.includes(req.get('Origin'))) {
    res.set('Access-Control-Allow-Origin',req.get('Origin'))
    res.set('Vary','Origin')
    res.set('Access-Control-Allow-Methods','GET, POST, PATCH, DELETE, OPTIONS')
    res.set('Access-Control-Allow-Headers','Content-Type, X-User-Code')
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})
app.use(express.json({ limit: '8kb' }))
app.get('/health',(req,res) => res.json({ ok:true, release:RELEASE, commit:process.env.RENDER_GIT_COMMIT || process.env.LAB_COMMIT || null, rules:RULES, startedAt }))
app.get('/db-check',async(req,res) => {
  try {
    if (!pool) throw Error('설정 없음')
    await pool.query('SELECT 1')
    // 005~006 구조까지 적용됐는지: records 표 + subscriptions 표(share_count 열 포함)
    const schema = await pool.query(`SELECT to_regclass('public.records') IS NOT NULL
      AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='subscriptions' AND column_name='share_count') AS ready`)
    res.json({ ok:true, location:info.location, host:info.host, schemaReady:schema.rows[0].ready })
  } catch(e) { res.status(503).json({ ok:false, location:info.location, reason:dbError(e) }) }
})
app.get('/api/records',async(req,res) => {
  try {
    if (!pool) throw Error()
    const r = await pool.query('SELECT id::text,body,created_at AS "createdAt" FROM records ORDER BY id DESC LIMIT 100')
    res.json({ records:r.rows })
  } catch(e) { res.status(503).json({ error:dbError(e) }) }
})
app.post('/api/records',async(req,res) => {
  const v = validate(req.body?.body)
  if (v.error) return res.status(400).json({ error:v.error })
  try {
    if (!pool) throw Error()
    const r = await pool.query('INSERT INTO records(body) VALUES($1) RETURNING id::text,body,created_at AS "createdAt"',[v.text])
    res.status(201).json({ record:r.rows[0] })
  } catch(e) { res.status(503).json({ error:dbError(e) }) }
})
// ── 005 구독 API (spec.md 4절) ──
// 날짜는 한국 기준 "오늘"로 계산한다(DB 컨테이너 시간대와 무관하게).
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: process.env.APP_TZ || 'Asia/Seoul' }).format(new Date())
const SUB_COLS = `id::text, name, amount, billing_cycle AS "billingCycle", share_count AS "shareCount", next_billing_date::text AS "nextBillingDate",
  status, remind_on::text AS "remindOn", remind_count AS "remindCount", notified_at AS "notifiedAt",
  decided_at AS "decidedAt", created_at AS "createdAt", updated_at AS "updatedAt"`
const validId = id => /^\d{1,18}$/.test(id)
const notFound = res => res.status(404).json({ error: '구독을 찾을 수 없습니다' })
app.use('/api/subscriptions', (req, res, next) => {
  const code = req.get('X-User-Code')
  if (!validUserCode(code)) return res.status(400).json({ error: '사용자 코드(X-User-Code)는 영문·숫자 4~20자여야 합니다' })
  if (!pool) return res.status(503).json({ error: dbError(Error()) })
  req.userCode = code
  next()
})
app.get('/api/subscriptions', async (req, res) => {
  try {
    const r = await pool.query(`SELECT ${SUB_COLS} FROM subscriptions WHERE user_code=$1 ORDER BY next_billing_date, id`, [req.userCode])
    res.json({ subscriptions: r.rows })
  } catch (e) { res.status(503).json({ error: dbError(e) }) }
})
app.get('/api/subscriptions/due', async (req, res) => {
  try {
    const r = await pool.query(`SELECT ${SUB_COLS} FROM subscriptions WHERE user_code=$1 AND (
        (status='undecided' AND next_billing_date BETWEEN $2::date AND $2::date + $3::int)
        OR (status='hold' AND remind_on <= $2::date AND next_billing_date >= $2::date)
      ) ORDER BY next_billing_date, id`, [req.userCode, today(), SUB_RULES.dueDays])
    res.json({ today: today(), subscriptions: r.rows })
  } catch (e) { res.status(503).json({ error: dbError(e) }) }
})
app.post('/api/subscriptions', async (req, res) => {
  const v = validateSubscription(req.body)
  if (v.error) return res.status(400).json({ error: v.error })
  const s = v.value
  try {
    const r = await pool.query(`INSERT INTO subscriptions(user_code,name,amount,billing_cycle,next_billing_date,share_count)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING ${SUB_COLS}`, [req.userCode, s.name, s.amount, s.billingCycle, s.nextBillingDate, s.shareCount])
    res.status(201).json({ subscription: r.rows[0] })
  } catch (e) { res.status(503).json({ error: dbError(e) }) }
})
app.patch('/api/subscriptions/:id', async (req, res) => {
  if (!validId(req.params.id)) return notFound(res)
  const v = validateSubscription(req.body, true)
  if (v.error) return res.status(400).json({ error: v.error })
  const s = v.value
  try {
    // 결제일이 바뀌면 선택 상태·재알림을 처음으로 되돌린다 (SET 안의 열 이름은 수정 전 값)
    const r = await pool.query(`UPDATE subscriptions SET
        name=COALESCE($3,name), amount=COALESCE($4,amount), billing_cycle=COALESCE($5,billing_cycle),
        next_billing_date=COALESCE($6::date,next_billing_date),
        status=CASE WHEN $6::date IS DISTINCT FROM NULL AND $6::date <> next_billing_date THEN 'undecided' ELSE status END,
        remind_on=CASE WHEN $6::date IS DISTINCT FROM NULL AND $6::date <> next_billing_date THEN NULL ELSE remind_on END,
        remind_count=CASE WHEN $6::date IS DISTINCT FROM NULL AND $6::date <> next_billing_date THEN 0 ELSE remind_count END,
        share_count=COALESCE($7,share_count),
        updated_at=now()
      WHERE id=$1 AND user_code=$2 RETURNING ${SUB_COLS}`,
      [req.params.id, req.userCode, s.name ?? null, s.amount ?? null, s.billingCycle ?? null, s.nextBillingDate ?? null, s.shareCount ?? null])
    if (!r.rowCount) return notFound(res)
    res.json({ subscription: r.rows[0] })
  } catch (e) { res.status(503).json({ error: dbError(e) }) }
})
app.delete('/api/subscriptions/:id', async (req, res) => {
  if (!validId(req.params.id)) return notFound(res)
  try {
    const r = await pool.query('DELETE FROM subscriptions WHERE id=$1 AND user_code=$2', [req.params.id, req.userCode])
    if (!r.rowCount) return notFound(res)
    res.sendStatus(204)
  } catch (e) { res.status(503).json({ error: dbError(e) }) }
})
app.patch('/api/subscriptions/:id/status', async (req, res) => {
  if (!validId(req.params.id)) return notFound(res)
  const status = req.body?.status
  if (!SUB_RULES.statuses.includes(status)) return res.status(400).json({ error: 'status는 keep, cancel, hold 중 하나여야 합니다' })
  try {
    // hold: 결제일 1일 전에 한 번만 재알림(remind_count 0→1). 이미 1이면 409.
    const r = await pool.query(`UPDATE subscriptions SET status=$3,
        remind_on=CASE WHEN $3='hold' THEN next_billing_date - 1 ELSE NULL END,
        remind_count=CASE WHEN $3='hold' THEN remind_count + 1 ELSE remind_count END,
        decided_at=now(), updated_at=now()
      WHERE id=$1 AND user_code=$2 AND NOT ($3='hold' AND remind_count >= 1) RETURNING ${SUB_COLS}`,
      [req.params.id, req.userCode, status])
    if (r.rowCount) return res.json({ subscription: r.rows[0] })
    const exists = await pool.query('SELECT 1 FROM subscriptions WHERE id=$1 AND user_code=$2', [req.params.id, req.userCode])
    if (!exists.rowCount) return notFound(res)
    res.status(409).json({ error: '재알림은 한 번뿐입니다. 유지 또는 해지 중 하나를 골라 주세요' })
  } catch (e) { res.status(503).json({ error: dbError(e) }) }
})
// 007: 지난 결제일을 오늘 이후 첫 결제일로 넘긴다 (월간 1개월·연간 1년 단위, 시작일 기준으로 더해 말일 보존)
app.post('/api/subscriptions/:id/rollover', async (req, res) => {
  if (!validId(req.params.id)) return notFound(res)
  try {
    const r = await pool.query(`UPDATE subscriptions s SET
        next_billing_date = (
          SELECT (s.next_billing_date + n * CASE WHEN s.billing_cycle='yearly' THEN interval '1 year' ELSE interval '1 month' END)::date
          FROM generate_series(1, 1200) AS n
          WHERE s.next_billing_date + n * CASE WHEN s.billing_cycle='yearly' THEN interval '1 year' ELSE interval '1 month' END >= $3::date
          ORDER BY n LIMIT 1),
        status='undecided', remind_on=NULL, remind_count=0, updated_at=now()
      WHERE id=$1 AND user_code=$2 AND next_billing_date < $3::date RETURNING ${SUB_COLS}`,
      [req.params.id, req.userCode, today()])
    if (r.rowCount) return res.json({ subscription: r.rows[0] })
    const exists = await pool.query('SELECT 1 FROM subscriptions WHERE id=$1 AND user_code=$2', [req.params.id, req.userCode])
    if (!exists.rowCount) return notFound(res)
    res.status(409).json({ error: '아직 결제일이 지나지 않았습니다' })
  } catch (e) { res.status(503).json({ error: dbError(e) }) }
})
app.post('/api/subscriptions/:id/seen', async (req, res) => {
  if (!validId(req.params.id)) return notFound(res)
  try {
    const r = await pool.query(`UPDATE subscriptions SET notified_at=COALESCE(notified_at, now()), updated_at=now()
      WHERE id=$1 AND user_code=$2 RETURNING ${SUB_COLS}`, [req.params.id, req.userCode])
    if (!r.rowCount) return notFound(res)
    res.json({ subscription: r.rows[0] })
  } catch (e) { res.status(503).json({ error: dbError(e) }) }
})
app.use((req,res) => res.status(404).json({ error:'없는 경로', available:['/health','/db-check','/api/records','/api/subscriptions'] }))
app.use((e,req,res,next) => res.status(e.status===413?413:400).json({ error:'JSON 형식 또는 요청 크기를 확인하세요' }))
const server=app.listen(PORT,'0.0.0.0',() => console.log(`[서버] ${PORT} / DB: ${info.location} / 스키마는 db:migrate로 적용`))
for (const sig of ['SIGINT','SIGTERM']) process.on(sig,() => { server.close(async() => { await pool?.end(); process.exit(0) }) })
