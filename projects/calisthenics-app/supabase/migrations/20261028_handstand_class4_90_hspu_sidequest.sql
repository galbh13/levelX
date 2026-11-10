-- Handstand job — CLASS 4 gets a SIDE quest: "90° HANDSTAND PUSHUP".
--
-- Shape (one merge, then a straight line):
--
--      ELBOW LEVER                    HSPU
--   ┌──────────────────────┐   ┌──────────────────────┐
--   │ Elbow lever 10 sec   │   │ 5 Handstand push-ups │      level 1
--   └──────────┬───────────┘   └──────────┬───────────┘
--              └─────────────┬────────────┘
--              ┌─────────────┴────────────┐
--              │ 1 90° Handstand push-up  │  (convergence)  level 2
--              └─────────────┬────────────┘
--              ┌─────────────┴────────────┐
--              │ 2 90° Handstand push-ups │                 level 3
--              └─────────────┬────────────┘
--              ┌─────────────┴────────────┐
--              │ 3 90° Handstand push-ups │                 level 4
--              └──────────────────────────┘
--
-- Rewards: level 1 nodes +5 each, levels 2–4 +10 each — 40 LVL total.
--
-- Idempotent: clears any prior copy of the chain (completions included, since
-- node ids are regenerated), then rebuilds.

DO $$
DECLARE
  tgt_class uuid;
  lever_id  uuid := gen_random_uuid();
  hspu_id   uuid := gen_random_uuid();
  one_id    uuid := gen_random_uuid();
  two_id    uuid := gen_random_uuid();
  three_id  uuid := gen_random_uuid();
BEGIN
  SELECT id INTO tgt_class
  FROM classes WHERE job = 'handstand' AND order_index = 3
  LIMIT 1;

  IF tgt_class IS NULL THEN
    RAISE EXCEPTION 'Handstand IV not found — run 20261027_handstand_class4_oahs.sql first';
  END IF;

  DELETE FROM student_quest_completions
  WHERE quest_id IN (
    SELECT id FROM class_quests
    WHERE class_id = tgt_class AND quest_type = 'side'
      AND lower(regexp_replace(chain, '[-_ ]+', ' ', 'g')) = '90° handstand pushup'
  );
  DELETE FROM class_quests
  WHERE class_id = tgt_class AND quest_type = 'side'
    AND lower(regexp_replace(chain, '[-_ ]+', ' ', 'g')) = '90° handstand pushup';

  INSERT INTO class_quests
    (id, class_id, quest_type, chain, branch, order_index, name,
     lvl_reward, is_convergence, prerequisites)
  VALUES
    -- Level 1: two independent starts.
    (lever_id, tgt_class, 'side', '90° handstand pushup', 'elbow_lever', 0, 'Elbow lever 10 sec',
     5,  false, '{}'::uuid[]),
    (hspu_id,  tgt_class, 'side', '90° handstand pushup', 'hspu',        0, '5 Handstand push-ups',
     5,  false, '{}'::uuid[]),
    -- Level 2: they collide here.
    (one_id,   tgt_class, 'side', '90° handstand pushup', 'main',        0, '1 90° Handstand push-up',
     10, true,  ARRAY[lever_id, hspu_id]),
    -- Levels 3 and 4.
    (two_id,   tgt_class, 'side', '90° handstand pushup', 'main',        1, '2 90° Handstand push-ups',
     10, false, ARRAY[one_id]),
    (three_id, tgt_class, 'side', '90° handstand pushup', 'main',        2, '3 90° Handstand push-ups',
     10, false, ARRAY[two_id]);

  RAISE NOTICE 'Handstand IV (class %) SIDE quest "90° HANDSTAND PUSHUP": 5 nodes', tgt_class;
END $$;

-- Verify:
-- SELECT q.branch, q.order_index, q.name, q.is_convergence
-- FROM class_quests q JOIN classes c ON c.id = q.class_id
-- WHERE c.job = 'handstand' AND c.order_index = 3 AND q.quest_type = 'side'
-- ORDER BY q.branch, q.order_index;
