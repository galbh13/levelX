-- Handstand job — CLASS 4: one main quest, OAHS (one-arm handstand).
--
-- Creates the handstand job's fourth class (order_index 3) and seeds its only
-- main quest. Shape (one split, one merge):
--
--                ┌──────────────────────────────┐
--                │ OAHS wall assisted 20 sec    │  +10
--                └──────────────┬───────────────┘
--                   ┌───────────┴────────────┐
--   ┌───────────────┴───────────┐ ┌──────────┴──────────────────────────────┐
--   │ 5 fingers long hold 15 sec│ │ Weight shifts 3 sec x 3 rounds          │ +20 each
--   └───────────────┬───────────┘ └──────────┬──────────────────────────────┘
--                   └───────────┬────────────┘
--                ┌──────────────┴───────────────┐
--                │ 3 fingers side support 15 sec│  +25 (convergence)
--                └──────────────┬───────────────┘
--                ┌──────────────┴───────────────┐
--                │ OAHS low support 10 sec      │  +25
--                └──────────────────────────────┘
--
-- Total 100 LVL. No PRESTIGE_REQUIREMENTS entry → Class IV gates on level only;
-- prestige_at = 100 means "clear the whole OAHS quest".
--
-- Idempotent: creates the class if missing, clears any prior copy of the chain
-- (completions included, since node ids are regenerated), then rebuilds.

DO $$
DECLARE
  tgt_class uuid;
  wall_id   uuid := gen_random_uuid();
  hold_id   uuid := gen_random_uuid();
  shifts_id uuid := gen_random_uuid();
  side_id   uuid := gen_random_uuid();
  low_id    uuid := gen_random_uuid();
BEGIN
  SELECT id INTO tgt_class
  FROM classes WHERE job = 'handstand' AND order_index = 3
  LIMIT 1;

  IF tgt_class IS NULL THEN
    INSERT INTO classes (id, name, order_index, description, prestige_at, job)
    VALUES (gen_random_uuid(), 'Handstand IV', 3,
            'OAHS — the one-arm handstand.', 100, 'handstand')
    RETURNING id INTO tgt_class;
  END IF;

  DELETE FROM student_quest_completions
  WHERE quest_id IN (
    SELECT id FROM class_quests
    WHERE class_id = tgt_class AND lower(chain) = 'oahs' AND quest_type = 'main'
  );
  DELETE FROM class_quests
  WHERE class_id = tgt_class AND lower(chain) = 'oahs' AND quest_type = 'main';

  INSERT INTO class_quests
    (id, class_id, quest_type, chain, branch, order_index, name,
     lvl_reward, is_convergence, prerequisites)
  VALUES
    (wall_id,   tgt_class, 'main', 'oahs', 'main',   0, 'OAHS wall assisted 20 sec',
     10, false, '{}'::uuid[]),
    -- The split: two sole children of the wall node.
    (hold_id,   tgt_class, 'main', 'oahs', 'hold',   0, '5 fingers long hold 15 sec',
     20, false, ARRAY[wall_id]),
    (shifts_id, tgt_class, 'main', 'oahs', 'shifts', 0, 'Weight shifts 3 sec x 3 rounds',
     20, false, ARRAY[wall_id]),
    -- They collide here.
    (side_id,   tgt_class, 'main', 'oahs', 'main',   1, '3 fingers side support 15 sec',
     25, true, ARRAY[hold_id, shifts_id]),
    (low_id,    tgt_class, 'main', 'oahs', 'main',   2, 'OAHS low support 10 sec',
     25, false, ARRAY[side_id]);

  RAISE NOTICE 'Handstand IV (class %) OAHS: 5 nodes', tgt_class;
END $$;

-- Verify:
-- SELECT c.name, q.branch, q.order_index, q.name, q.lvl_reward
-- FROM class_quests q JOIN classes c ON c.id = q.class_id
-- WHERE c.job = 'handstand' AND c.order_index = 3 ORDER BY q.order_index, q.branch;
--
-- If an earlier version of this file already ran, the class keeps its old
-- prestige_at — this line brings it to 100 either way.
UPDATE classes SET prestige_at = 100 WHERE job = 'handstand' AND order_index = 3;
