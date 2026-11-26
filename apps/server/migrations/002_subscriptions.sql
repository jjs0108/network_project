-- 005 서버·DB 연동: 구독 정보와 유지·해지·보류 선택을 저장한다.
-- 이미 적용한 001_records.sql은 고치지 않고 새 파일로 추가한다.

CREATE TABLE IF NOT EXISTS subscriptions (
  id                BIGSERIAL PRIMARY KEY,
  user_code         VARCHAR(20)  NOT NULL CHECK (user_code ~ '^[A-Za-z0-9]{4,20}$'),
  name              VARCHAR(30)  NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 30),
  amount            INTEGER      NOT NULL CHECK (amount BETWEEN 1 AND 10000000),
  billing_cycle     VARCHAR(10)  NOT NULL DEFAULT 'monthly'
                      CHECK (billing_cycle IN ('monthly', 'yearly')),
  next_billing_date DATE         NOT NULL,
  status            VARCHAR(10)  NOT NULL DEFAULT 'undecided'
                      CHECK (status IN ('undecided', 'keep', 'cancel', 'hold')),
  remind_on         DATE,
  remind_count      SMALLINT     NOT NULL DEFAULT 0 CHECK (remind_count BETWEEN 0 AND 1),
  notified_at       TIMESTAMPTZ,
  decided_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS subscriptions_user_date_idx
  ON subscriptions (user_code, next_billing_date);
