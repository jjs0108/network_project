-- 006 N빵: 나눠 내는 인원 최대를 10명 → 5명으로 줄인다.
-- 이미 적용한 003_subscription_share.sql은 고치지 않고 제약만 바꾼다.
-- 5명을 넘게 저장된 행이 있으면 5로 맞춘 뒤 제약을 건다.
UPDATE subscriptions SET share_count = 5 WHERE share_count > 5;
ALTER TABLE subscriptions DROP CONSTRAINT subscriptions_share_count_check;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_share_count_check CHECK (share_count BETWEEN 1 AND 5);
