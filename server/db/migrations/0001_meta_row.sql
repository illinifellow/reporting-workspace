-- The single dataset-wide row every reader of `meta` expects.
INSERT INTO "meta" ("id", "dataset_epoch") VALUES (1, 1) ON CONFLICT ("id") DO NOTHING;
