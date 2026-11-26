-- 006 N빵: 구독료를 함께 나눠 내는 인원 수(나 포함). 1이면 혼자 낸다.
-- 기존 행은 기본값 1로 채워진다. 002_subscriptions.sql은 고치지 않는다.
ALTER TABLE subscriptions
  ADD COLUMN share_count SMALLINT NOT NULL DEFAULT 1 CHECK (share_count BETWEEN 1 AND 10);
